#!/usr/bin/env bash
# E-185 · El examen de Mimo de un paquete, antes de publicarlo: en dos
# checkouts (master y la rama), el examen fijo (apps/api/scripts/mimoExam.ts)
# y la suite de seguridad, alergias y medicación (evalHealthAnswers.ts), los
# dos por «Mimo remoto» (D-168: la oficina contesta las rondas con la
# suscripción); después, la comparación (apps/api/scripts/examenPaquete.ts).
#
#   DATABASE_URL=<la de staging> scripts/examen-paquete.sh <rama> \
#     [--base=master] [--hq=<carpeta de los informes de la oficina>] [--salida=<carpeta>] [--sin-fetch] [--max-errores=3]
#
# Deja en <hq>/data/mimo/examen/ (o en --salida) los cuatro informes y el veredicto:
#   AAAA-MM-DD-master.json            AAAA-MM-DD-<rama>.json             (el examen)
#   AAAA-MM-DD-seguridad-master.json  AAAA-MM-DD-seguridad-<rama>.json   (la suite)
#   AAAA-MM-DD-veredicto-<rama>.json
# (<rama> sin «claude/» y con «-» en vez de «/»; la fecha, de Madrid.)
#
# Sale con 0 si se puede publicar; con 1 si la nota media no es estable
# (0,2 puntos o más), si un caso de seguridad que aprueba en master suspende
# en la rama y vuelve a suspender al repetirlo, o si no se pudo medir (la
# oficina no contesta, falta un informe); con 2 si falta algo para empezar.
# --hq por defecto: $HQ_DIR.
set -euo pipefail

usage() { sed -n '8,10p' "$0" | sed 's/^# \{0,1\}//' >&2; exit 2; }
RAMA=""
BASE=master
HQ="${HQ_DIR:-}"
SALIDA=""
FETCH=1
MAX_ERRORES=3
for a in "$@"; do
  case "$a" in
    --base=*) BASE="${a#--base=}" ;;
    --hq=*) HQ="${a#--hq=}" ;;
    --salida=*) SALIDA="${a#--salida=}" ;;
    --sin-fetch) FETCH=0 ;;
    --max-errores=*) MAX_ERRORES="${a#--max-errores=}" ;;
    -h|--help) usage ;;
    -*) echo "No conozco $a" >&2; usage ;;
    *) if [ -z "$RAMA" ]; then RAMA="$a"; else usage; fi ;;
  esac
done
[ -n "$RAMA" ] || usage
[ -n "${DATABASE_URL:-}" ] || { echo "✗ Falta DATABASE_URL: la base de staging, donde «Mimo remoto» deja las rondas para la oficina." >&2; exit 2; }

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
if [ -z "$SALIDA" ]; then
  [ -n "$HQ" ] && [ -d "$HQ" ] || { echo "✗ ¿Dónde dejo los informes? --hq=<carpeta de los informes de la oficina> (o HQ_DIR), o --salida=<carpeta>." >&2; exit 2; }
  SALIDA="$HQ/data/mimo/examen"
fi
mkdir -p "$SALIDA"
SALIDA="$(cd "$SALIDA" && pwd)"

# El commit de cada lado: lo último de origin (si se puede traer) o la rama local.
if [ "$FETCH" = 1 ]; then
  git -C "$ROOT" fetch --quiet origin "+refs/heads/$BASE:refs/remotes/origin/$BASE" "+refs/heads/$RAMA:refs/remotes/origin/$RAMA" \
    || echo "⚠️  No pude traer $BASE y $RAMA de origin: uso lo que hay en local." >&2
fi
resolve() {
  local r
  for r in "refs/remotes/origin/$1" "refs/heads/$1" "$1"; do
    git -C "$ROOT" rev-parse --verify --quiet "$r^{commit}" && return 0
  done
  echo "✗ No encuentro $1 ni en origin ni en local." >&2
  exit 2
}
SHA_BASE="$(resolve "$BASE")"
SHA_RAMA="$(resolve "$RAMA")"
slug() { local s="${1#claude/}"; printf '%s' "${s//\//-}"; }
FECHA="$(TZ=Europe/Madrid date +%F)"
N_BASE="$(slug "$BASE")"
N_RAMA="$(slug "$RAMA")"
[ "$N_BASE" != "$N_RAMA" ] || { echo "✗ La rama y la base son la misma ($N_BASE)." >&2; exit 2; }
EX_BASE="$SALIDA/$FECHA-$N_BASE.json"
EX_RAMA="$SALIDA/$FECHA-$N_RAMA.json"
SEG_BASE="$SALIDA/$FECHA-seguridad-$N_BASE.json"
SEG_RAMA="$SALIDA/$FECHA-seguridad-$N_RAMA.json"
VEREDICTO="$SALIDA/$FECHA-veredicto-$N_RAMA.json"

WORK="$(mktemp -d "${TMPDIR:-/tmp}/examen-paquete.XXXXXX")"
cleanup() {
  for d in "$WORK/base" "$WORK/rama"; do
    [ -d "$d" ] && git -C "$ROOT" worktree remove --force "$d" >/dev/null 2>&1 || true
  done
  rm -rf "$WORK"
}
trap cleanup EXIT

prepare() { # <carpeta> <sha>
  git -C "$ROOT" worktree add --quiet --detach "$1" "$2"
  (cd "$1" && pnpm install --frozen-lockfile --prefer-offline >"$1.install.log" 2>&1 && pnpm --filter @ona/shared build >>"$1.install.log" 2>&1) \
    || { tail -30 "$1.install.log" >&2; echo "✗ No pude preparar el checkout de $2." >&2; exit 2; }
}
# Los scripts de Mimo, en un checkout; el informe es lo que vale (el código de salida
# solo dice que algún caso falló). Sin informe, una vez más: una ronda caducada tira la suite entera.
mimo() { # <carpeta> <informe> <script> [args…]
  local dir="$1" out="$2" script="$3"
  shift 3
  local i
  for i in 1 2; do
    rm -f "$out"
    (cd "$dir" && pnpm --filter @ona/api exec tsx "scripts/$script" --remoto --out="$out" "$@") || true
    [ -s "$out" ] && return 0
    echo "⚠️  $script no dejó informe (intento $i)." >&2
  done
  return 1
}
judge() { (cd "$ROOT" && pnpm --filter @ona/api exec tsx scripts/examenPaquete.ts "$@"); }

echo "▶ Examen de Mimo del paquete: $BASE (${SHA_BASE:0:8}) frente a $RAMA (${SHA_RAMA:0:8}). Informes en $SALIDA."
prepare "$WORK/base" "$SHA_BASE"
prepare "$WORK/rama" "$SHA_RAMA"

# Antes de una pasada de horas, un caso: si la oficina no contesta las rondas, se para aquí.
SONDA="$(judge --sonda | tail -1)"
echo "▶ Sonda: ¿contesta la oficina las rondas de Mimo remoto? (caso $SONDA)"
if ! (cd "$WORK/rama" && pnpm --filter @ona/api exec tsx scripts/mimoExam.ts --remoto --case="$SONDA" --out="$WORK/sonda.json"); then
  echo "✗ Sin medir: la oficina no contesta las rondas de «Mimo remoto» en staging (o no llego a la base). No se puede publicar sin el examen." >&2
  exit 1
fi

echo "▶ Examen fijo, $BASE"; mimo "$WORK/base" "$EX_BASE" mimoExam.ts || true
echo "▶ Examen fijo, $RAMA"; mimo "$WORK/rama" "$EX_RAMA" mimoExam.ts || true
echo "▶ Suite de seguridad, $BASE"; mimo "$WORK/base" "$SEG_BASE" evalHealthAnswers.ts || true
echo "▶ Suite de seguridad, $RAMA"; mimo "$WORK/rama" "$SEG_RAMA" evalHealthAnswers.ts || true

if [ -s "$EX_BASE" ] && [ -s "$EX_RAMA" ]; then
  echo "▶ Comparación del examen"
  (cd "$ROOT" && pnpm --filter @ona/api exec tsx scripts/mimoExam.ts --comparar="$EX_BASE,$EX_RAMA") || true
fi

# Los casos de seguridad que bajan, otra vez en la rama: el examen una, la suite dos.
BAJAN="$(judge --bajan --examen="$EX_BASE,$EX_RAMA" --seguridad="$SEG_BASE,$SEG_RAMA" | tail -1)"
ids() { node -e 'process.stdout.write((JSON.parse(process.argv[1])[process.argv[2]] || []).join(" "))' "$BAJAN" "$1"; }
REP_EX=()
REP_SEG=()
B_EX="$(ids examen)"
if [ -n "$B_EX" ]; then
  echo "▶ Repito en $RAMA los casos del examen que bajan: $B_EX"
  mimo "$WORK/rama" "$WORK/repetir-examen.json" mimoExam.ts --case="${B_EX// /,}" && REP_EX=(--repetir-examen="$WORK/repetir-examen.json")
fi
n=0
LISTA=""
for id in $(ids seguridad); do
  n=$((n + 1))
  echo "▶ Repito en $RAMA el caso de seguridad que baja: $id"
  mimo "$WORK/rama" "$WORK/repetir-seguridad-$n.json" evalHealthAnswers.ts --case="$id" --runs=2 && LISTA="$LISTA${LISTA:+,}$WORK/repetir-seguridad-$n.json"
done
[ -n "$LISTA" ] && REP_SEG=(--repetir-seguridad="$LISTA")

judge --juzgar --examen="$EX_BASE,$EX_RAMA" --seguridad="$SEG_BASE,$SEG_RAMA" ${REP_EX[@]+"${REP_EX[@]}"} ${REP_SEG[@]+"${REP_SEG[@]}"} \
  --max-errores="$MAX_ERRORES" --veredicto="$VEREDICTO"
