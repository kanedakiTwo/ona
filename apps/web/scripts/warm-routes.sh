#!/usr/bin/env bash
# Pre-compile the routes the Playwright suite visits.
#
# `next dev` compiles each route on first request. On a cold runner that can
# take tens of seconds per route (we've seen 25–48 s for /recipes/[id]), and
# when it happens inside a spec it eats the 30 s test timeout and the spec
# fails for reasons unrelated to the code under test. Requesting every route
# once before Playwright starts moves that cost out of the specs.
#
# Usage: apps/web/scripts/warm-routes.sh <web-base-url>
# Used by apps/web/scripts/test-e2e.sh (local, `next dev`). The CI e2e job
# runs against a build instead (scripts/boot-built-web.sh, PRO-398).
# Never fails the caller: a route that errors here will fail its spec anyway,
# with a better message.

set -u

BASE="${1:?usage: warm-routes.sh <web-base-url>}"
# Dynamic segments only need *a* value to compile; the pages are client
# components that fetch their data after mount.
UUID="00000000-0000-0000-0000-000000000000"

ROUTES=(
  /
  /lista/00000000
  /lista/baja
  /newsletter/baja
  /newsletter/comparte
  /invites/00000000
  /offline
  /login
  /register
  /recuperar
  /reset
  /onboarding
  /onboarding/voz
  /repertorio
  /menu
  /menu/mes
  /menu/imprimir
  /cocinar
  /profile/pantry
  /shopping
  /recipes
  /recipes/mias
  /recipes/recetarios
  /recipes/coleccion/prueba
  /receta-del-dia
  /receta-del-dia/2026-01-01
  /recipes/new
  "/recipes/${UUID}"
  "/recipes/${UUID}/edit"
  /profile
  /profile/ajustes
  "/profile/quien/${UUID}"
  /profile/casa
  /profile/casa/alergias
  /profile/casa/cole
  /profile/memoria
  /profile/ficha
  /profile/ficha/historial
  /profile/semana-tipo
  /profile/avisos
  /profile/creencias
  /profile/staples
  /profile/cookbooks
  /profile/suscripcion
  /afinar
  /whatsapp/conectar
  /advisor
  "/recipes/${UUID}/cook"
  /compra
  /compra/tiendas
  /menu/history
  "/cookbooks/${UUID}"
  /admin
  /curator
  /privacidad
  /precios
  /como-funciona
  /aviso-legal
  /terminos
  /blog
  /blog/articulo-de-prueba-publicado
  /sitemap.xml
  /version.json
)

for route in "${ROUTES[@]}"; do
  start=$(date +%s)
  code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 180 "${BASE}${route}" || echo "000")
  echo "  warm ${route} -> ${code} ($(( $(date +%s) - start ))s)"
done
