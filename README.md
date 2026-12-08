# ztv-dist

Distribución pública de ZTV. No contiene la app: guarda los datos y paquetes que los
clientes descargan por HTTP, más las herramientas que los generan y publican.

## Canales

| Cliente | Manifiesto | Paquete |
|---|---|---|
| Android TV / Fire TV | `android-update.json` (rama `main`) | `releases/Z-<version>.apk` |
| webOS | `version.json` (rama `main`) | `releases/com.zafiro.tv_<version>_all.ipk` |
| Semillas de sesión | `seeds.json` (rama `seeds`) | — |
| Live TV (snapshot saneado) | `xtream-snapshot.json` + `channel-health.json` (rama `main`) | — |

## URLs que consumen los clientes

```
https://raw.githubusercontent.com/marelizal/ztv-dist/main/android-update.json
https://raw.githubusercontent.com/marelizal/ztv-dist/main/version.json
https://raw.githubusercontent.com/marelizal/ztv-dist/seeds/seeds.json
```

La app Android lee `android-update.json`; el `seedsUrl` de `ztv-tv-api` y el de la app
apuntan al branch `seeds` (el `seeds.json` de `main` es solo un respaldo histórico y no se
consume).

## `android-update.json`

```json
{
  "versionCode": 39,
  "versionName": "1.4.31",
  "apk": "https://raw.githubusercontent.com/marelizal/ztv-dist/main/releases/Z-1.4.31.apk",
  "sha256": "…",
  "notes": "…"
}
```

`versionCode` debe subir en cada release; la app compara contra el instalado.

## `version.json` (webOS)

```json
{
  "version": "0.1.4",
  "name": "z-tvsm",
  "minWebos": "1.0.0",
  "ipkUrl": "https://github.com/marelizal/ztv-dist/releases/download/v0.1.4/com.zafiro.tv_0.1.4_all.ipk",
  "sha256": "…",
  "changelog": "…",
  "releaseDate": "2026-11-13"
}
```

## Pool de semillas

Son credenciales de sesión del portal Magis. **El pool publicado va en claro**
(JSON), no cifrado:

- Formato publicado: `{"at": <ms>, "seeds": [{"sn", "userId", "userToken", "mintedAt", "exp"}]}`.
- TTL declarado al acuñar: 8 h. `exp` es orientativo: lo que manda es la
  validación en vivo (sesión + catálogo) que hace la cosecha.
- Opcionalmente, un consumidor puede recibir un sobre cifrado
  `{"v":1,"alg":"aes-256-gcm","data":"<base64>"}` si tiene la clave AES-256
  (hex de 32 bytes) configurada (`ZTV_SEEDS_KEY` en `ztv-tv-api`); los
  publicadores de este repo escriben el pool en claro plano.
- Las semillas **no** activan dispositivos: solo alimentan la sesión del portal.
- Rama `seeds` = fuente de verdad para clientes. El `seeds.json` de `main` es
  respaldo histórico y **no** se consume; no publicar pools ahí.

### Quién genera el pool

Dos publicadores equivalentes, cada 20 minutos:

1. **GitHub Actions** — `.github/workflows/seeds.yml` (ubuntu, con WARP):
   cosecha, valida y, si el pool queda bajo, acuña semillas nuevas (ver abajo).
2. **Cron local del desarrollador** — `ztv-refresh-seeds.sh` (crontab local,
   egress residencial): mismo `harvest-seeds.js` + `mint-seeds.js`, publica a
   la misma rama `seeds`. Manual equivalente: `./actualizar-semillas.sh` en
   esta carpeta (con `MINT_COUNT=0` saltea el acuñado).

Secuencia por corrida:

1. `tools/harvest-seeds.js`: junta candidatas del pool local + fuentes externas
   (`germanjh/data-sync`, `rsanjuan87/xutv`, `cristianco7/XUPER-HYDRA-PORT-WEBOS`
   y este mismo repo), deduplica por `sn` y valida cada una contra el portal
   (sesión activa + catálogo no vacío). Publica **solo las activas** (máx 200,
   TTL 8 h de las viejas filtrado por vida restante). Si no hay ninguna activa,
   **conserva el pool anterior** (`--soft-fail`): nunca publica un pool vacío
   por un throttle transitorio.
2. `tools/mint-seeds.js` (fallback): si tras cosechar quedan <10 utilizables o
   la más próxima a vencer expira en <2 h, acuña hasta 30 semillas nuevas
   (activación anónima real + catálogo) y las **fusiona** con lo cosechado
   (dedupe por `sn`, quedan las de vida más larga). Si el portal bloquea la
   IP (p. ej. `portal200001`/`portal100024`) aborta sin tocar el pool.
3. Publicación: commit `seeds: pool <fecha>` directo a la rama `seeds`
   (`tools/push-seeds.js` para el camino manual).

Nota operativa: el portal aplica bloqueos/geo-restricciones por IP. Una racha
de corridas con 0 activas suele ser throttle del portal, no un bug: el
sistema conserva el último pool bueno y reintenta solo en la corrida siguiente.

## Workflows y herramientas

Este repo corre los workflows que mantienen los datos:

| Workflow | Qué hace |
|---|---|
| `.github/workflows/seeds.yml` | Cada 20 min: cosecha+validación (`harvest-seeds.js`) y acuñado de respaldo (`mint-seeds.js`, TTL 8 h); publica en claro en la rama `seeds`. |

`tools/` contiene esos scripts (`harvest-seeds.js`, `mint-seeds.js`,
`push-seeds.js`) y el vendor de Magis que usan.

El Live TV ya **no** depende de este workflow: un job local en la máquina del
desarrollador (systemd user `ztv-xtream-sync`, cada 6 h) sondea el panel
Xtream desde egress residencial y publica en `main` el snapshot saneado
`xtream-snapshot.json` + `channel-health.json` (canales excluidos). Las
secciones deportivas externas (LA18/PelotaLibre y su workflow horario) fueron
retiradas: los deportes llegan dentro del snapshot Xtream.

## Quién publica

- `seeds.json` (rama `seeds`): workflow `seeds.yml` y cron local del desarrollador.
- `xtream-snapshot.json` + `channel-health.json` (rama `main`): job local de saneamiento Xtream.
- `android-update.json` + `releases/*.apk`: release Android firmada.
- `version.json` + `releases/*.ipk`: release webOS.

Los manifiestos y paquetes se commitean desde el repo privado del proyecto; el workflow de
este repo solo mantiene las semillas.
