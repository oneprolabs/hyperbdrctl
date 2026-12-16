[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)]
    [switch]$Authorized,

    [Parameter(Mandatory = $true)]
    [string[]]$RemoteAddress,

    [switch]$AllowPublicProfile
)

$ErrorActionPreference = "Stop"
Set-StrictMode -Version Latest

if (-not $Authorized) {
    throw "WinRM configuration requires explicit user authorization. Re-run with -Authorized only after confirmation."
}

if ($RemoteAddress.Count -eq 0 -or @($RemoteAddress | Where-Object {
    [string]::IsNullOrWhiteSpace($_) -or $_ -in @("*", "Any", "0.0.0.0/0", "::/0")
}).Count -gt 0) {
    throw "Specify restricted management IP addresses or subnets, not an unrestricted remote scope."
}

if (-not ([Security.Principal.WindowsPrincipal] [Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole(
    [Security.Principal.WindowsBuiltInRole]::Administrator
)) {
    throw "Run this script in an elevated Administrator PowerShell."
}

$profiles = if ($AllowPublicProfile) { "Domain,Private,Public" } else { "Domain,Private" }
$ruleName = "HyperBDR WinRM HTTP (5985)"

$previouslyEnabled = @(
    Get-NetFirewallRule -Name 'WINRM-HTTP-In-TCP*' -ErrorAction SilentlyContinue |
        Where-Object { $_.Enabled -eq 'True' } | Select-Object -ExpandProperty Name
)
Enable-PSRemoting -Force -SkipNetworkProfileCheck:$AllowPublicProfile
# Enable-PSRemoting can enable broad built-in rules. Replace only newly enabled
# rules with our scoped rule; do not silently alter existing management access.
Get-NetFirewallRule -Name 'WINRM-HTTP-In-TCP*' -ErrorAction SilentlyContinue |
    Where-Object { $_.Enabled -eq 'True' -and $_.Name -notin $previouslyEnabled } |
    Disable-NetFirewallRule | Out-Null
Set-Service -Name WinRM -StartupType Automatic
Start-Service -Name WinRM

if (Get-NetFirewallRule -DisplayName $ruleName -ErrorAction SilentlyContinue) {
    Set-NetFirewallRule -DisplayName $ruleName `
        -Enabled True `
        -Profile $profiles `
        -RemoteAddress $RemoteAddress
} else {
    New-NetFirewallRule -DisplayName $ruleName `
        -Direction Inbound `
        -Action Allow `
        -Protocol TCP `
        -LocalPort 5985 `
        -Profile $profiles `
        -RemoteAddress $RemoteAddress | Out-Null
}

$listener = Get-WSManInstance -ResourceURI winrm/config/listener `
    -Enumerate | Out-String

[pscustomobject]@{
    Authorized = $true
    Service = (Get-Service -Name WinRM).Status.ToString()
    Port = 5985
    Profiles = $profiles
    RemoteAddress = ($RemoteAddress -join ",")
    ListenerConfigured = [bool]($listener -match "Transport\s*=\s*HTTP")
    ExistingWinRMRuleCount = $previouslyEnabled.Count
    Warning = "HTTP WinRM is intended for a restricted private management network; do not expose port 5985 to the public internet."
} | ConvertTo-Json -Compress
