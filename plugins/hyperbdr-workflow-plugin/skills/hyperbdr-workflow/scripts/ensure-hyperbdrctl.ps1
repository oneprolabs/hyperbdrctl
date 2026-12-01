$ErrorActionPreference = "Stop"

$Version = if ($env:HYPERBDRCTL_VERSION) { $env:HYPERBDRCTL_VERSION } else { "v0.1.0" }
$Repo = if ($env:HYPERBDRCTL_RELEASE_REPO) { $env:HYPERBDRCTL_RELEASE_REPO } else { "oneprolabs/hyperbdrctl" }
$ConfigHome = if ($env:HYPERBDR_WORKFLOW_CONFIG_HOME) {
    $env:HYPERBDR_WORKFLOW_CONFIG_HOME
} elseif ($env:XDG_CONFIG_HOME) {
    Join-Path $env:XDG_CONFIG_HOME "hyperbdr-tool"
} else {
    Join-Path $HOME ".config/hyperbdr-tool"
}

if ([Environment]::Is64BitOperatingSystem -eq $false) {
    throw "A 64-bit Windows system is required."
}
$nativeArch = if ($env:PROCESSOR_ARCHITEW6432) {
    $env:PROCESSOR_ARCHITEW6432
} else {
    $env:PROCESSOR_ARCHITECTURE
}
$arch = switch ($nativeArch) {
    "ARM64" { "arm64" }
    "AMD64" { "amd64" }
    default { throw "Unsupported CPU architecture; use HYPERBDR_WORKFLOW_CLI." }
}
$asset = "hyperbdrctl_$($Version.TrimStart('v'))`_windows_$arch.zip"
$cache = if ($env:HYPERBDR_WORKFLOW_CLI_CACHE) {
    $env:HYPERBDR_WORKFLOW_CLI_CACHE
} else {
    Join-Path $ConfigHome "cli/$Version"
}
$binary = Join-Path $cache "hyperbdrctl.exe"
$binaryChecksum = Join-Path $cache "hyperbdrctl.exe.sha256"
$base = "https://github.com/$Repo/releases/download/$Version"

$cacheValid = $false
if ((Test-Path $binary) -and (Test-Path $binaryChecksum)) {
    $expectedBinaryHash = (Get-Content -LiteralPath $binaryChecksum -TotalCount 1).Trim()
    $actualBinaryHash = (Get-FileHash -LiteralPath $binary -Algorithm SHA256).Hash
    $cacheValid = $expectedBinaryHash -match '^[A-Fa-f0-9]{64}$' -and
        $actualBinaryHash -ieq $expectedBinaryHash
}

if (-not $cacheValid) {
    New-Item -ItemType Directory -Force -Path $cache | Out-Null
    $tmp = Join-Path ([IO.Path]::GetTempPath()) ("hyperbdrctl-" + [guid]::NewGuid())
    New-Item -ItemType Directory -Force -Path $tmp | Out-Null
    try {
        $archive = Join-Path $tmp $asset
        $sums = Join-Path $tmp "SHA256SUMS"
        Invoke-WebRequest "$base/$asset" -OutFile $archive
        Invoke-WebRequest "$base/SHA256SUMS" -OutFile $sums
        $matches = @(Get-Content -LiteralPath $sums | Where-Object {
            $_ -match ("^[A-Fa-f0-9]{64}\s+\*?" + [regex]::Escape($asset) + "$")
        })
        if ($matches.Count -ne 1) { throw "Expected exactly one SHA256SUMS entry for $asset" }
        $expected = ($matches[0] -split '\s+')[0]
        $actual = (Get-FileHash $archive -Algorithm SHA256).Hash
        if ($actual -ne $expected) { throw "checksum mismatch for $asset" }
        Expand-Archive -Path $archive -DestinationPath $tmp
        $found = Get-ChildItem $tmp -Filter "hyperbdrctl.exe" -Recurse | Select-Object -First 1
        if (-not $found) { throw "release archive does not contain hyperbdrctl.exe" }
        Copy-Item $found.FullName $binary
        (Get-FileHash -LiteralPath $binary -Algorithm SHA256).Hash |
            Set-Content -LiteralPath $binaryChecksum -NoNewline
    } finally {
        Remove-Item $tmp -Recurse -Force -ErrorAction SilentlyContinue
    }
}

Write-Output $binary
