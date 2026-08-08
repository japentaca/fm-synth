#!/usr/bin/env pwsh
# Arranque del proyecto en una sola orden:  ./st.ps1
#
# Es un atajo, no un segundo lanzador. La carga de .env sigue viviendo una sola
# vez, en scripts/with-env.ps1; aqui solo se fija el directorio y se ponen los
# parametros que uno no quiere teclear cada vez.
#
# Lo que se le pase se reenvia verbatim a claude, detras del flag de permisos:
#   ./st.ps1              arranque normal
#   ./st.ps1 --continue   retoma la ultima sesion de este proyecto
#   ./st.ps1 --version    comprueba el atajo sin abrir sesion

$ErrorActionPreference = 'Stop'

# Claude Code busca .mcp.json, CLAUDE.md y .claude/ en el directorio desde el que
# arranca, no en el del script. Sin este Push-Location, invocarlo desde otra
# carpeta levantaria un Claude sin nada del proyecto: sin servidor MCP, sin
# agentes y sin comandos, y sin ningun error que lo diga.
Push-Location $PSScriptRoot
try {
    & (Join-Path $PSScriptRoot 'scripts\with-env.ps1') claude --dangerously-skip-permissions @args
}
finally {
    Pop-Location
}

exit $LASTEXITCODE
