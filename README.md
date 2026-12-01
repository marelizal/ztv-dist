# ztv-dist

Distribución pública de ZTV. Este repo **no tiene código**: solo los datos y paquetes
que los clientes descargan por HTTP.

## Canales

| Cliente | Manifiesto | Paquete |
|---|---|---|
| Android TV / Fire TV | `android-update.json` (rama `main`) | `releases/Z-<version>.apk` |
| webOS | `version.json` (rama `main`) | `releases/com.zafiro.tv_<version>_all.ipk` |
| Semillas de sesión | `seeds.json` (rama `seeds`) | — |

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

## Pool de semillas cifrado

Son credenciales de sesión: viajan cifradas, nunca en claro.

- Formato: `{"v":1,"alg":"aes-256-gcm","data":"<base64>"}`.
- La clave (AES-256, hex de 32 bytes) la tienen el service webOS y `ztv-tv-api`
  (`ZTV_SEEDS_KEY`). Sin clave o si no descifra, se descarta el pool y se sigue con la
  sesión propia.
- Las semillas **no** activan dispositivos: solo alimentan la sesión del portal.

## Quién publica

El repo privado del proyecto genera y publica acá:

- `seeds.json` (rama `seeds`): workflow `seeds.yml` (acuña, cifra y sube).
- `android-update.json` + `releases/*.apk`: release Android firmada.
- `version.json` + `releases/*.ipk`: release webOS.

Este repo no tiene secrets ni workflows: es solo el destino de las publicaciones.
