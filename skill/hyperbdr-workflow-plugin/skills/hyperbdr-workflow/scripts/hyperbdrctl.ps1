param(
    [Parameter(ValueFromRemainingArguments = $true)]
    [string[]]$Arguments
)

$ErrorActionPreference = "Stop"

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$originalConfigHome = $env:XDG_CONFIG_HOME
$originalCacheHome = $env:XDG_CACHE_HOME
$originalAppData = $env:APPDATA
$originalLocalAppData = $env:LOCALAPPDATA
$originalWorkflowConfigHome = $env:HYPERBDR_WORKFLOW_CONFIG_HOME
$configHome = if ($env:HYPERBDR_WORKFLOW_CONFIG_HOME) {
    $env:HYPERBDR_WORKFLOW_CONFIG_HOME
} elseif ($env:XDG_CONFIG_HOME) {
    Join-Path $env:XDG_CONFIG_HOME "hyperbdr-tool"
} else {
    Join-Path $HOME ".config/hyperbdr-tool"
}
if ($env:HYPERBDR_WORKFLOW_CLI) {
    $cli = $env:HYPERBDR_WORKFLOW_CLI
} else {
    $cli = & (Join-Path $scriptDir "ensure-hyperbdrctl.ps1")
}

if (-not (Test-Path $cli)) {
    throw "workflow CLI is not available: $cli"
}

try {
    $env:HYPERBDR_WORKFLOW_CONFIG_HOME = $configHome
    $env:XDG_CONFIG_HOME = $configHome
    $env:XDG_CACHE_HOME = Join-Path $configHome "cache"
    # Go's native Windows config/cache paths ignore XDG environment variables.
    $env:APPDATA = $configHome
    $env:LOCALAPPDATA = Join-Path $configHome "cache"
    if (Test-Path (Join-Path $configHome "installer-connection.json")) {
        & node (Join-Path $scriptDir "../../../scripts/connection-settings.js") $cli @Arguments
    } else {
        & $cli @Arguments
    }
    $code = $LASTEXITCODE
} finally {
    $env:HYPERBDR_WORKFLOW_CONFIG_HOME = $originalWorkflowConfigHome
    $env:XDG_CONFIG_HOME = $originalConfigHome
    $env:XDG_CACHE_HOME = $originalCacheHome
    $env:APPDATA = $originalAppData
    $env:LOCALAPPDATA = $originalLocalAppData
}
exit $code
