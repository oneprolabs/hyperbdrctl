param(
    [Parameter(Mandatory = $true)][string]$ScanRoot,
    [Parameter(Mandatory = $true)][string]$Report
)
$ErrorActionPreference = 'Stop'
$result = [ordered]@{
    schema = 1
    status = 'BLOCKED'
    started_at = [DateTime]::UtcNow.ToString('o')
    completed_at = $null
    manifest = $null
    engine = $null
    scans = @()
    hashes_unchanged = $false
    failed_stage = 'manifest'
}
$encoding = [Text.UTF8Encoding]::new($false)

function Assert-InputHashes($Manifest) {
    $rootPrefix = [IO.Path]::GetFullPath($ScanRoot).TrimEnd('\', '/') + [IO.Path]::DirectorySeparatorChar
    foreach ($file in $Manifest.files) {
        $target = [IO.Path]::GetFullPath((Join-Path $ScanRoot $file.path))
        if (-not $target.StartsWith($rootPrefix, [StringComparison]::OrdinalIgnoreCase)) {
            throw 'Scan input escapes the isolated directory'
        }
        $item = Get-Item -LiteralPath $target
        if ($item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
            throw 'Nonregular scan input'
        }
        if ($item.Length -ne $file.size -or
            (Get-FileHash -LiteralPath $target -Algorithm SHA256).Hash.ToLowerInvariant() -ne $file.sha256) {
            throw 'Scan input changed'
        }
    }
}

try {
    $manifest = Get-Content -LiteralPath (Join-Path $ScanRoot 'manifest.json') -Raw | ConvertFrom-Json
    $result.manifest = $manifest
    Assert-InputHashes $manifest
    $result.failed_stage = 'defender-prerequisites'
    $status = Get-MpComputerStatus
    if (-not $status.AntivirusEnabled -or -not $status.AMServiceEnabled -or
        $status.AMRunningMode -ne 'Normal') {
        throw 'Defender is unavailable or inactive'
    }
    $programData = [Environment]::GetFolderPath('CommonApplicationData')
    $platform = Join-Path $programData 'Microsoft\Windows Defender\Platform'
    $candidates = @()
    if (Test-Path -LiteralPath $platform) {
        $candidates = @(Get-ChildItem -LiteralPath $platform -Directory |
            Sort-Object { [version](($_.Name -split '-')[0]) } -Descending |
            ForEach-Object { Join-Path $_.FullName 'MpCmdRun.exe' })
    }
    $candidates += Join-Path ([Environment]::GetFolderPath('ProgramFiles')) 'Windows Defender\MpCmdRun.exe'
    $scanner = $candidates | Where-Object { Test-Path -LiteralPath $_ -PathType Leaf } | Select-Object -First 1
    if (-not $scanner) { throw 'Defender scanner missing' }
    $signature = Get-AuthenticodeSignature -LiteralPath $scanner
    $microsoftSigned = $signature.Status -eq 'Valid' -and
        $signature.SignerCertificate.Subject -match 'O=Microsoft Corporation(?:,|$)'
    if (-not $microsoftSigned) { throw 'Defender scanner signature invalid' }
    $result.failed_stage = 'signature-update'
    Update-MpSignature
    $status = Get-MpComputerStatus
    $updated = $status.AntivirusSignatureLastUpdated.ToUniversalTime()
    $age = [DateTime]::UtcNow - $updated
    if ($age.TotalHours -gt 24 -or $age.TotalMinutes -lt -5) {
        throw 'Defender signatures are stale'
    }
    $result.engine = [ordered]@{
        name = 'Microsoft Defender Antivirus'
        authenticode_status = [string]$signature.Status
        microsoft_signed = [bool]$microsoftSigned
        scanner_sha256 = (Get-FileHash -LiteralPath $scanner -Algorithm SHA256).Hash.ToLowerInvariant()
        antivirus_enabled = [bool]$status.AntivirusEnabled
        service_enabled = [bool]$status.AMServiceEnabled
        running_mode = [string]$status.AMRunningMode
        platform_version = [string]$status.AMProductVersion
        engine_version = [string]$status.AMEngineVersion
        signature_version = [string]$status.AntivirusSignatureVersion
        signature_updated_at = $updated.ToString('o')
    }
    foreach ($target in @('archives', 'expanded')) {
        $result.failed_stage = "scan-$target"
        $targetPath = Join-Path $ScanRoot $target
        if ($targetPath.Contains('"')) { throw 'Invalid scan path' }
        $start = [Diagnostics.ProcessStartInfo]::new()
        $start.FileName = $scanner
        $start.Arguments = "-Scan -ScanType 3 -File `"$targetPath`" -DisableRemediation"
        $start.UseShellExecute = $false
        $start.CreateNoWindow = $true
        $start.RedirectStandardOutput = $true
        $start.RedirectStandardError = $true
        $process = [Diagnostics.Process]::new()
        $process.StartInfo = $start
        try {
            if (-not $process.Start()) { throw 'Defender scanner could not start' }
            $stdout = $process.StandardOutput.ReadToEndAsync()
            $stderr = $process.StandardError.ReadToEndAsync()
            $finished = $process.WaitForExit(600000)
            if (-not $finished) {
                $process.Kill()
                $process.WaitForExit()
            }
            [IO.File]::WriteAllText(
                (Join-Path (Split-Path -Parent $Report) "$target.log"),
                $stdout.GetAwaiter().GetResult() + $stderr.GetAwaiter().GetResult(), $encoding)
            $result.scans += [ordered]@{
                target = $target
                exit_code = $process.ExitCode
                timed_out = -not $finished
                remediation_disabled = $true
            }
            if (-not $finished -or $process.ExitCode -ne 0) {
                throw 'Defender detected a threat or could not complete the scan'
            }
        } finally {
            $process.Dispose()
        }
    }
    $result.failed_stage = 'post-scan-hashes'
    Assert-InputHashes $manifest
    $result.hashes_unchanged = $true
    $result.status = 'PASS'
    $result.failed_stage = $null
} catch {
    # Detailed scanner diagnostics stay in the evidence files, not console output.
    $result.status = 'BLOCKED'
} finally {
    $result.completed_at = [DateTime]::UtcNow.ToString('o')
    $parent = Split-Path -Parent $Report
    [IO.Directory]::CreateDirectory($parent) | Out-Null
    [IO.File]::WriteAllText($Report, ($result | ConvertTo-Json -Depth 20), $encoding)
}
if ($result.status -ne 'PASS') {
    Write-Error "Antivirus gate blocked at stage: $($result.failed_stage)"
    exit 1
}
