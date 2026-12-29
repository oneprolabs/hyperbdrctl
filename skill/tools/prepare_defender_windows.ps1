$ErrorActionPreference = 'Stop'

# Only disposable GitHub-hosted machines may be configured automatically.
if ($env:RUNNER_ENVIRONMENT -cne 'github-hosted') {
    [Console]::Error.WriteLine('Defender preparation requires a GitHub-hosted runner.')
    exit 1
}

function Initialize-Defender {
    $status = Get-MpComputerStatus
    $initiallyReady = $status.AntivirusEnabled -eq $true -and
        $status.AMServiceEnabled -eq $true -and $status.AMRunningMode -ceq 'Normal'
    if (-not $initiallyReady) {
        # The hosted image build may explicitly force passive mode.
        $policy = 'HKLM:\SOFTWARE\Policies\Microsoft\Windows Advanced Threat Protection'
        if (Test-Path -LiteralPath $policy) {
            Set-ItemProperty -LiteralPath $policy -Name ForceDefenderPassiveMode -Value 0 -Type DWord
        }
        Start-Service -Name WinDefend | Out-Null
        Set-MpPreference -DisableArchiveScanning $false | Out-Null
        Set-MpPreference -DisableRealtimeMonitoring $false | Out-Null
    }
    $consecutive = if ($initiallyReady) { 1 } else { 0 }
    for ($attempt = 1; $attempt -le 12; $attempt++) {
        Start-Sleep -Seconds 5
        $status = Get-MpComputerStatus
        if ($status.AntivirusEnabled -eq $true -and $status.AMServiceEnabled -eq $true -and
            $status.AMRunningMode -ceq 'Normal') { $consecutive++ } else { $consecutive = 0 }
        if ($consecutive -ge 3) { return }
    }
    throw 'Defender readiness deadline reached'
}

try {
    Initialize-Defender *> $null
    Write-Output 'Defender is active in Normal mode; exact-artifact scanning is still required.'
} catch {
    [Console]::Error.WriteLine(
        'Defender could not become ready. No scan clearance granted. Use an approved Windows runner with active Defender (NPM_ANTIVIRUS_RUNNER); do not bypass the antivirus gate.')
    exit 1
}
