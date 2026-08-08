#!/usr/bin/env sh
# Carga .env en el entorno del proceso y ejecuta el comando que se le pase.
#
# Existe porque ningun runtime de agente carga .env por su cuenta: tanto
# .mcp.json (${VAR}) como opencode.json ({env:VAR}) expanden contra el entorno
# del proceso. Sin esto, el servidor MCP recibe el literal "${APTS_API_KEY}".
#
# Uso:
#   ./scripts/with-env.sh claude
#   ./scripts/with-env.sh opencode
#   ./scripts/with-env.sh node scripts/algo.mjs

set -eu

root=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)

if [ ! -f "$root/.env" ]; then
    echo "No existe $root/.env. Copia .env.example a .env y completa las credenciales." >&2
    exit 1
fi

# Los valores deben ir entrecomillados en .env: sin comillas, un valor con
# espacios se parsea como asignacion + comando.
set -a
. "$root/.env"
set +a

exec "$@"
