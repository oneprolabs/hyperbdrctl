param(
    [Parameter(ValueFromRemainingArguments = $true)]
    [string[]]$Arguments
)

$ErrorActionPreference = "Stop"
$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$manager = Join-Path $scriptDir "../../../scripts/cli-manager.js"
& node $manager @Arguments
if ($LASTEXITCODE -ne 0) { throw "hyperbdrctl setup failed" }
