#!/usr/bin/env bash
set -euo pipefail
export TMPDIR="${TMPDIR:-$HOME/.local/tmp}"
mkdir -p "$TMPDIR"

cd "$(dirname "$0")"

echo "========================================================"
echo "  ZTV - Actualizador de Semillas (sesiones de respaldo)"
echo "========================================================"
echo
echo "Conectando con el portal Magis desde tu conexion local..."
echo "Cosechando y validando semillas activas (fuentes externas + pool actual)..."
echo

# 1) Cosecha + validación real (mantiene solo activas). Funciona incluso si no se puede acuñar.
node tools/harvest-seeds.js \
  --pool seeds.json \
  --out seeds.json \
  --concurrency 12 \
  --timeout-ms 15000 \
  --ttl-hours 8 \
  --max 200 \
  --soft-fail

# 2) Intento opcional de acuñar nuevas (puede fallar si el portal bloquea esta IP/región).
echo
echo "Intentando acuñar semillas nuevas (opcional)..."
node tools/mint-seeds.js --count "${COUNT:-30}" --ttl-hours 8 --refresh-before-hours 2 --min-pool 10 --pool seeds.json --out seeds.json --soft-fail || true

echo
echo "Publicando pool a GitHub (rama seeds)..."
node tools/push-seeds.js --pool seeds.json

echo
echo "========================================================"
echo "  ¡LISTO!"
echo "  El pool de semillas se validó/publicó en la rama seeds."
echo "  Los clientes lo descargan automáticamente."
echo "========================================================"
