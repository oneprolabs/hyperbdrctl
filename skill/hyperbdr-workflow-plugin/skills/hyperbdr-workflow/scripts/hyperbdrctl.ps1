param(
    [Parameter(ValueFromRemainingArguments = $true)]
    [string[]]$Arguments
)

$ErrorActionPreference = "Stop"

$workflowTimer = if ($env:HYPERBDR_WORKFLOW_TIMING -eq "1") {
    [Diagnostics.Stopwatch]::StartNew()
} else { $null }
function Write-WorkflowTiming([string]$stage, [string]$status, [long]$started) {
    if ($null -ne $workflowTimer) {
        $elapsed = [Math]::Max(0, $workflowTimer.ElapsedMilliseconds - $started)
        [Console]::Error.WriteLine("WORKFLOW_TIMING stage=$stage status=$status elapsed_ms=$elapsed resolution_ms=1")
    }
}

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
Write-WorkflowTiming "shell-prepare" "success" 0
if ($env:HYPERBDR_WORKFLOW_CLI) {
    $cli = $env:HYPERBDR_WORKFLOW_CLI
} else {
    $ensureStarted = if ($null -ne $workflowTimer) { $workflowTimer.ElapsedMilliseconds } else { 0 }
    try {
        $cli = & (Join-Path $scriptDir "ensure-hyperbdrctl.ps1")
        Write-WorkflowTiming "shell-cli-ensure" "success" $ensureStarted
    } catch {
        Write-WorkflowTiming "shell-cli-ensure" "failed" $ensureStarted
        throw
    }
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
    Write-WorkflowTiming "shell-handoff" "success" 0
    & node (Join-Path $scriptDir "../../../scripts/connection-settings.js") $cli @Arguments
    $code = $LASTEXITCODE
} finally {
    $env:HYPERBDR_WORKFLOW_CONFIG_HOME = $originalWorkflowConfigHome
    $env:XDG_CONFIG_HOME = $originalConfigHome
    $env:XDG_CACHE_HOME = $originalCacheHome
    $env:APPDATA = $originalAppData
    $env:LOCALAPPDATA = $originalLocalAppData
}
exit $code
