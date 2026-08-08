#!/usr/bin/env pwsh
# Carga .env en el entorno del proceso y ejecuta el comando que se le pase.
#
# Existe porque ningun runtime de agente carga .env por su cuenta: tanto
# .mcp.json (${VAR}) como opencode.json ({env:VAR}) expanden contra el entorno
# del proceso. Sin esto, el servidor MCP recibe el literal "${APTS_API_KEY}".
#
# Uso:
#   ./scripts/with-env.ps1 claude
#   ./scripts/with-env.ps1 claude --dangerously-skip-permissions
#   ./scripts/with-env.ps1 opencode
#
# Sin bloque param() a proposito: con parametros declarados, PowerShell intenta
# ligar los tokens que empiezan con "-" a parametros del script y aborta
# ("parameter name 'e' is ambiguous"). Con $args llegan verbatim al comando.

$ErrorActionPreference = 'Stop'

if ($args.Count -lt 1) {
    Write-Error 'Uso: ./scripts/with-env.ps1 <comando> [args...]'
    exit 1
}

$command = $args[0]
$rest = if ($args.Count -gt 1) { $args[1..($args.Count - 1)] } else { @() }

$envPath = Join-Path (Split-Path -Parent $PSScriptRoot) '.env'
if (-not (Test-Path $envPath)) {
    Write-Error "No existe $envPath. Copia .env.example a .env y completa las credenciales."
    exit 1
}

foreach ($line in Get-Content -LiteralPath $envPath) {
    $t = $line.Trim()
    if ($t -eq '' -or $t.StartsWith('#')) { continue }

    $i = $t.IndexOf('=')
    if ($i -lt 1) { continue }

    $key = $t.Substring(0, $i).Trim()
    $val = $t.Substring($i + 1).Trim()

    # Desenvolver comillas simples o dobles que envuelvan el valor completo
    if ($val.Length -ge 2 -and
        (($val[0] -eq '"' -and $val[-1] -eq '"') -or ($val[0] -eq "'" -and $val[-1] -eq "'"))) {
        $val = $val.Substring(1, $val.Length - 2)
    }

    Set-Item -Path "Env:$key" -Value $val
}

& $command @rest
exit $LASTEXITCODE
