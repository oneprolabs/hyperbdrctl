$ErrorActionPreference = 'Stop'

# Only disposable GitHub-hosted machines may be configured automatically.
if ($env:RUNNER_ENVIRONMENT -cne 'github-hosted') {
    [Console]::Error.WriteLine('Defender preparation requires a GitHub-hosted runner.')
    exit 1
}

function Initialize-Defender {
    $status = Get-MpComputerStatus
    if ($status.AntivirusEnabled -eq $true -and $status.AMServiceEnabled -eq $true -and
        $status.AMRunningMode -ceq 'Normal') { return }

    Start-Service -Name WinDefend | Out-Null
    # The hosted image build may explicitly force passive mode.
    $policy = 'HKLM:\SOFTWARE\Policies\Microsoft\Windows Advanced Threat Protection'
    if (Test-Path -LiteralPath $policy) {
        Set-ItemProperty -LiteralPath $policy -Name ForceDefenderPassiveMode -Value 0 -Type DWord
    }
    Set-MpPreference -DisableArchiveScanning $false | Out-Null
    Set-MpPreference -DisableRealtimeMonitoring $false | Out-Null
    for ($attempt = 1; $attempt -le 12; $attempt++) {
        $status = Get-MpComputerStatus
        if ($status.AntivirusEnabled -eq $true -and $status.AMServiceEnabled -eq $true -and
            $status.AMRunningMode -ceq 'Normal') { return }
        if ($attempt -lt 12) { Start-Sleep -Seconds 5 }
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
