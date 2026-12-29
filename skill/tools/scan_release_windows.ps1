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
    failure_code = 'input-validation-failed'
    signature_update = [ordered]@{
        max_attempts = 3
        attempts = @()
    }
    prerequisites = [ordered]@{
        status_command_available = $null
        antivirus_enabled = $null
        service_enabled = $null
        running_mode = $null
        readiness_samples = @()
        discovery_step = $null
        scanner_found = $null
        authenticode_valid = $null
        microsoft_signed = $null
    }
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

function Wait-DefenderReadiness {
    $consecutive = 0
    for ($attempt = 1; $attempt -le 12; $attempt++) {
        $status = Get-MpComputerStatus
        if ($null -eq $status -or $status.AntivirusEnabled -isnot [bool] -or
            $status.AMServiceEnabled -isnot [bool] -or $status.AMRunningMode -isnot [string]) {
            $result.failure_code = 'status-metadata-invalid'
            throw 'Defender status metadata unavailable'
        }
        $healthy = $status.AntivirusEnabled -and $status.AMServiceEnabled -and
            $status.AMRunningMode -ceq 'Normal'
        $result.prerequisites.readiness_samples += [ordered]@{
            attempt = $attempt
            antivirus_enabled = $status.AntivirusEnabled
            service_enabled = $status.AMServiceEnabled
            normal_mode = $status.AMRunningMode -ceq 'Normal'
        }
        if ($healthy) { $consecutive++ } else { $consecutive = 0 }
        if ($consecutive -ge 3) { return $status }
        if ($attempt -lt 12) { Start-Sleep -Seconds 5 }
    }
    if ($healthy) {
        $result.failure_code = 'readiness-timeout'
        throw 'Defender did not remain healthy'
    }
    return $status
}

function Find-DefenderScanner([string]$PlatformRoot, [string]$ProgramFilesRoot) {
    $result.prerequisites.discovery_step = 'enumerate-platform'
    $versions = @(
        if (Test-Path -LiteralPath $PlatformRoot -PathType Container) {
            foreach ($directory in (Get-ChildItem -LiteralPath $PlatformRoot -Directory)) {
                $version = $null
                if ([version]::TryParse(($directory.Name -split '-')[0], [ref]$version)) {
                    [pscustomobject]@{ Version = $version; Directory = $directory.FullName }
                }
            }
        }
    )
    $result.prerequisites.discovery_step = 'build-candidates'
    $candidates = @($versions | Sort-Object Version -Descending |
        ForEach-Object { Join-Path $_.Directory 'MpCmdRun.exe' })
    $candidates += Join-Path $ProgramFilesRoot 'Windows Defender\MpCmdRun.exe'
    $result.prerequisites.discovery_step = 'probe-candidates'
    foreach ($candidate in $candidates) {
        if (Test-Path -LiteralPath $candidate -PathType Leaf) {
            $result.prerequisites.discovery_step = 'complete'
            return $candidate
        }
    }
    $result.prerequisites.discovery_step = 'complete'
    return $null
}

function Invoke-DefenderSignatureUpdateNative([string]$Scanner) {
    $outcome = @{ exit_code = $null; timed_out = $false }
    $native = [Diagnostics.Process]::new()
    try {
        $native.StartInfo.FileName = $Scanner
        $native.StartInfo.Arguments = '-SignatureUpdate -MMPC'
        $native.StartInfo.UseShellExecute = $false
        $native.StartInfo.CreateNoWindow = $true
        $native.StartInfo.RedirectStandardOutput = $true
        $native.StartInfo.RedirectStandardError = $true
        if (-not $native.Start()) { throw 'Native update unavailable' }
        $out = $native.StandardOutput.ReadToEndAsync()
        $err = $native.StandardError.ReadToEndAsync()
        if (-not $native.WaitForExit(180000)) {
            $outcome.timed_out = $true
            $native.Kill()
            $native.WaitForExit()
        }
        $null = $out.GetAwaiter().GetResult()
        $null = $err.GetAwaiter().GetResult()
        $outcome.exit_code = $native.ExitCode
    } catch {
        # Never expose updater messages, command output or local paths.
        $outcome.exit_code = $null
    } finally { $native.Dispose() }
    return $outcome
}

function Update-DefenderSignatures([string]$Scanner) {
    $sources = @('Configured', 'MicrosoftUpdateServer', 'MMPC')
    for ($attempt = 1; $attempt -le 3; $attempt++) {
        $entry = [ordered]@{
            attempt = $attempt
            source = $sources[$attempt - 1]
            status = 'FAILED'
            hresults = @()
            error_category = $null
        }
        try {
            $options = @{
                ErrorAction = 'Stop'
                WarningAction = 'SilentlyContinue'
                InformationAction = 'SilentlyContinue'
                Verbose = $false
                Debug = $false
            }
            if ($entry.source -ne 'Configured') { $options.UpdateSource = $entry.source }
            Update-MpSignature @options | Out-Null
            $entry.status = 'PASS'
        } catch {
            $entry.error_category = [int]$_.CategoryInfo.Category
            # Only numeric exception codes may leave the runner, never raw messages.
            $exception = $_.Exception
            for ($depth = 0; $null -ne $exception -and $depth -lt 4; $depth++) {
                $entry.hresults += '0x{0:X8}' -f $exception.HResult
                $exception = $exception.InnerException
            }
        }
        # The CIM/PowerShell update interface can fail even with an active engine.
        # Use only the already signature-verified Defender executable as fallback.
        if ($attempt -eq 3 -and $entry.status -ne 'PASS' -and $Scanner) {
            $outcome = Invoke-DefenderSignatureUpdateNative -Scanner $Scanner
            $entry.native_exit_code = $outcome.exit_code
            $entry.native_timed_out = $outcome.timed_out
            if ($outcome.timed_out -eq $false -and $outcome.exit_code -is [int] -and
                $outcome.exit_code -eq 0) { $entry.status = 'PASS' }
        }
        $result.signature_update.attempts += $entry
        if ($entry.status -eq 'PASS') { return }
        if ($attempt -lt 3) { Start-Sleep -Seconds (5 * $attempt) }
    }
    throw 'Defender signature update attempts exhausted'
}

try {
    $manifest = Get-Content -LiteralPath (Join-Path $ScanRoot 'manifest.json') -Raw | ConvertFrom-Json
    $result.manifest = $manifest
    Assert-InputHashes $manifest
    $result.failed_stage = 'defender-prerequisites'
    $result.failure_code = 'status-command-unavailable'
    $result.prerequisites.status_command_available = [bool](Get-Command Get-MpComputerStatus -ErrorAction SilentlyContinue)
    if (-not $result.prerequisites.status_command_available) {
        throw 'Defender status command unavailable'
    }
    $result.failure_code = 'status-query-failed'
    $status = Wait-DefenderReadiness
    $result.failure_code = 'status-metadata-invalid'
    if ($null -eq $status -or $status.AntivirusEnabled -isnot [bool] -or
        $status.AMServiceEnabled -isnot [bool] -or $status.AMRunningMode -isnot [string]) {
        throw 'Defender status metadata unavailable'
    }
    $result.prerequisites.antivirus_enabled = [bool]$status.AntivirusEnabled
    $result.prerequisites.service_enabled = [bool]$status.AMServiceEnabled
    $knownModes = @('Normal', 'Passive Mode', 'EDR Block Mode', 'SxS Passive Mode')
    $result.prerequisites.running_mode = if ([string]$status.AMRunningMode -cin $knownModes) {
        [string]$status.AMRunningMode
    } else { 'Other' }
    if (-not $status.AntivirusEnabled) {
        $result.failure_code = 'antivirus-disabled'
        throw 'Defender antivirus disabled'
    }
    if (-not $status.AMServiceEnabled) {
        $result.failure_code = 'service-disabled'
        throw 'Defender service disabled'
    }
    if ($status.AMRunningMode -ne 'Normal') {
        $result.failure_code = 'running-mode-not-normal'
        throw 'Defender running mode is not Normal'
    }
    $result.failure_code = 'scanner-discovery-failed'
    $result.prerequisites.discovery_step = 'resolve-roots'
    $programData = [Environment]::GetFolderPath('CommonApplicationData')
    $platform = Join-Path $programData 'Microsoft\Windows Defender\Platform'
    $scanner = Find-DefenderScanner $platform ([Environment]::GetFolderPath('ProgramFiles'))
    $result.prerequisites.scanner_found = [bool]$scanner
    if (-not $scanner) {
        $result.failure_code = 'scanner-missing'
        throw 'Defender scanner missing'
    }
    $result.failure_code = 'scanner-signature-query-failed'
    $signature = Get-AuthenticodeSignature -LiteralPath $scanner
    $result.prerequisites.authenticode_valid = $signature.Status -eq 'Valid'
    $microsoftSigned = $signature.Status -eq 'Valid' -and
        $signature.SignerCertificate.Subject -match 'O=Microsoft Corporation(?:,|$)'
    $result.prerequisites.microsoft_signed = [bool]$microsoftSigned
    if (-not $microsoftSigned) {
        $result.failure_code = 'scanner-signature-invalid'
        throw 'Defender scanner signature invalid'
    }
    $result.failed_stage = 'signature-update'
    $result.failure_code = 'signature-update-failed'
    Update-DefenderSignatures -Scanner $scanner
    $result.failure_code = 'updated-status-query-failed'
    $status = Get-MpComputerStatus
    $result.failure_code = 'signature-metadata-invalid'
    $updated = $status.AntivirusSignatureLastUpdated.ToUniversalTime()
    $age = [DateTime]::UtcNow - $updated
    if ($age.TotalHours -gt 24 -or $age.TotalMinutes -lt -5) {
        $result.failure_code = 'signatures-stale'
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
        $result.failure_code = 'scan-failed'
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
                $result.failure_code = if (-not $finished) { 'scan-timeout' } else { 'scan-nonzero' }
                throw 'Defender detected a threat or could not complete the scan'
            }
        } finally {
            $process.Dispose()
        }
    }
    $result.failed_stage = 'post-scan-hashes'
    $result.failure_code = 'post-scan-input-changed'
    Assert-InputHashes $manifest
    $result.hashes_unchanged = $true
    $result.status = 'PASS'
    $result.failed_stage = $null
    $result.failure_code = $null
} catch {
    # Never serialize raw exception messages, error records or stack traces.
    $result.status = 'BLOCKED'
} finally {
    $result.completed_at = [DateTime]::UtcNow.ToString('o')
    $parent = Split-Path -Parent $Report
    [IO.Directory]::CreateDirectory($parent) | Out-Null
    [IO.File]::WriteAllText($Report, ($result | ConvertTo-Json -Depth 20), $encoding)
}
if ($result.status -ne 'PASS') {
    [Console]::Error.WriteLine("Antivirus gate blocked: $($result.failure_code) (stage: $($result.failed_stage))")
    exit 1
}
