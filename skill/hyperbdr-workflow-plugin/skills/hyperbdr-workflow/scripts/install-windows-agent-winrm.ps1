[CmdletBinding(DefaultParameterSetName = "Command")]
param(
    [Parameter(Mandatory = $true)]
    [switch]$Authorized,

    [Parameter(Mandatory = $true)]
    [string]$ComputerName,

    [Parameter(Mandatory = $true)]
    [pscredential]$Credential,

    [Parameter(Mandatory = $true)]
    [ValidatePattern('^https?://[^/]+/?$')]
    [string]$ExpectedEndpoint,

    [string]$ConfigPath,

    [Parameter(Mandatory = $true, ParameterSetName = "Command")]
    [string]$InstallCommand,

    [Parameter(Mandatory = $true, ParameterSetName = "Package")]
    [ValidateScript({ Test-Path -LiteralPath $_ -PathType Leaf })]
    [string]$PackagePath,

    [Parameter(Mandatory = $true, ParameterSetName = "Package")]
    [ValidatePattern('^[A-Fa-f0-9]{64}$')]
    [string]$ExpectedPackageSha256,

    [Parameter(Mandatory = $true, ParameterSetName = "Package")]
    [string]$InstallerRelativePath,

    [Parameter(ParameterSetName = "Package")]
    [string]$InstallerArguments = "",

    [string]$ServiceName,

    [switch]$UseSSL,

    [int]$OperationTimeoutSeconds = 1800
)

$ErrorActionPreference = "Stop"
Set-StrictMode -Version Latest

if (-not $Authorized) {
    throw "WinRM remote control requires explicit user authorization. Re-run with -Authorized only after confirmation."
}
if ($PSCmdlet.ParameterSetName -eq "Package") {
    if ([IO.Path]::IsPathRooted($InstallerRelativePath) -or
        $InstallerRelativePath -match '(^|[\\/])\.\.([\\/]|$)|[:\x00]' -or
        [string]::IsNullOrWhiteSpace($InstallerRelativePath)) {
        throw "InstallerRelativePath must remain inside the extracted package."
    }
    if ((Get-FileHash -LiteralPath $PackagePath -Algorithm SHA256).Hash -ne $ExpectedPackageSha256) {
        throw "Agent package does not match the independently reviewed SHA256."
    }
}

$ExpectedEndpoint = $ExpectedEndpoint.TrimEnd("/")

function Invoke-RemoteAgentStep {
    param(
        [scriptblock]$ScriptBlock,
        [object[]]$ArgumentList = @()
    )

    $session = $null
    try {
        $sessionOptions = @{
            ComputerName = $ComputerName
            Credential = $Credential
            ErrorAction = "Stop"
        }
        if ($UseSSL) {
            $sessionOptions.UseSSL = $true
        }

        $session = New-PSSession @sessionOptions
        Invoke-Command -Session $session -ScriptBlock $ScriptBlock `
            -ArgumentList $ArgumentList -ErrorAction Stop
    }
    finally {
        if ($null -ne $session) {
            Remove-PSSession -Session $session -ErrorAction SilentlyContinue
        }
    }
}

$remotePreflight = {
    param([string]$RequestedServiceName, [string]$RequestedEndpoint, [string]$RequestedConfigPath)
    $pattern = "(?i)(hyperbdr|hyper.?motion|sync.?proxy|agent)"
    $services = @(Get-CimInstance Win32_Service | Where-Object {
        ($RequestedServiceName -and $_.Name -eq $RequestedServiceName) -or
        (-not $RequestedServiceName -and
            ($_.Name -match $pattern -or $_.DisplayName -match $pattern))
    })

    if ($services.Count -gt 1 -and -not $RequestedServiceName) {
        throw "Multiple possible Agent services found; rerun with -ServiceName. Candidates: $(
            ($services | ForEach-Object { "$($_.Name) [$($_.DisplayName)]" }) -join "; "
        )"
    }
    if ($services.Count -eq 1) {
        $service = $services[0]
        $evidence = [System.Collections.Generic.List[string]]::new()
        [void]$evidence.Add([string]$service.PathName)
        if ($RequestedConfigPath -and (Test-Path -LiteralPath $RequestedConfigPath -PathType Leaf)) {
            [void]$evidence.Add((Get-Content -LiteralPath $RequestedConfigPath -Raw))
        }
        $endpointState = "Unknown"
        $originPattern = [regex]::Escape($RequestedEndpoint.TrimEnd("/")) + '(?=[/\s"''<>]|$)'
        if (($evidence -join "`n") -match $originPattern) {
            $endpointState = "Target"
        } elseif (($evidence -join "`n") -match '(?i)https?://[^/\s"'']+') {
            $endpointState = "Other"
        }
        [pscustomobject]@{
            Found = $true
            Name = $service.Name
            DisplayName = $service.DisplayName
            State = $service.State
            StartMode = $service.StartMode
            EndpointState = $endpointState
        }
    }
    else {
        [pscustomobject]@{ Found = $false }
    }
}

$preflight = Invoke-RemoteAgentStep -ScriptBlock $remotePreflight `
    -ArgumentList @($ServiceName, $ExpectedEndpoint, $ConfigPath)
Write-Output ("Preflight: " + ($preflight | ConvertTo-Json -Compress))

$preflightEndpointState = if ($preflight.Found) { $preflight.EndpointState } else { "None" }
if ($preflight.Found -and $preflightEndpointState -ne "Target") {
    throw "Existing Agent endpoint is $preflightEndpointState; no service start or reinstall was performed. Supply the exact -ConfigPath or uninstall only after separate approval."
}

if ($preflight.Found -and $preflight.State -eq "Running") {
    Write-Output "Agent service is already running; no installation was performed."
    exit 0
}

if ($preflight.Found -and $preflight.State -ne "Running") {
    $remoteStart = {
        param([string]$Name)
        Start-Service -Name $Name -ErrorAction Stop
        $service = Get-CimInstance Win32_Service -Filter "Name='$Name'"
        [pscustomobject]@{
            Name = $service.Name
            State = $service.State
            StartMode = $service.StartMode
        }
    }
    $started = Invoke-RemoteAgentStep -ScriptBlock $remoteStart `
        -ArgumentList @($preflight.Name)
    Write-Output ("Existing Agent service started: " + ($started | ConvertTo-Json -Compress))
    if ($started.State -ne "Running") {
        throw "Existing Agent service did not reach Running state."
    }
    exit 0
}

$privateStage = {
    $root = Join-Path $env:ProgramData ("hyperbdr-agent-" + [guid]::NewGuid().ToString("N"))
    New-Item -ItemType Directory -Path $root -ErrorAction Stop | Out-Null
    $acl = [System.Security.AccessControl.DirectorySecurity]::new()
    $acl.SetAccessRuleProtection($true, $false)
    $sid = [System.Security.Principal.WindowsIdentity]::GetCurrent().User
    $rule = [System.Security.AccessControl.FileSystemAccessRule]::new(
        $sid, "FullControl", "ContainerInherit, ObjectInherit", "None", "Allow")
    $acl.AddAccessRule($rule)
    [IO.Directory]::SetAccessControl($root, $acl)
    $root
}

$remoteInstallCommand = {
    param([string]$CommandText, [int]$TimeoutSeconds, [string]$root)
    $bat = Join-Path $root "install-agent.bat"
    try {
        [IO.File]::WriteAllText($bat, $CommandText, (New-Object Text.UTF8Encoding($false)))
        $process = Start-Process -FilePath $env:ComSpec `
            -ArgumentList "/d", "/c", "`"$bat`"" `
            -WorkingDirectory $root -PassThru
        if (-not $process.WaitForExit($TimeoutSeconds * 1000)) {
            Stop-Process -Id $process.Id -Force -ErrorAction SilentlyContinue
            throw "Agent command timed out after $TimeoutSeconds seconds."
        }
        if ($process.ExitCode -ne 0) {
            throw "Agent command exited with code $($process.ExitCode)."
        }
    }
    finally {
        Remove-Item -LiteralPath $root -Recurse -Force -ErrorAction SilentlyContinue
    }
}

$remoteInstallPackage = {
    param(
        [string]$UploadedArchive,
        [string]$ArchiveName,
        [string]$RelativeInstaller,
        [string]$Arguments,
        [int]$TimeoutSeconds,
        [string]$ExpectedHash,
        [string]$root
    )
    $archive = Join-Path $root $ArchiveName
    $extract = Join-Path $root "package"
    try {
        if ((Get-FileHash -LiteralPath $UploadedArchive -Algorithm SHA256).Hash -ne $ExpectedHash) {
            throw "Uploaded Agent package SHA256 mismatch."
        }
        if ($archive -ne $UploadedArchive) {
            Copy-Item -LiteralPath $UploadedArchive -Destination $archive -Force
        }
        Add-Type -AssemblyName System.IO.Compression.FileSystem
        $zip = [IO.Compression.ZipFile]::OpenRead($archive)
        try {
            $total = [long]0
            if ($zip.Entries.Count -gt 10000) { throw "Too many package entries." }
            foreach ($entry in $zip.Entries) {
                $total += $entry.Length
                if ($total -gt 1073741824) { throw "Expanded package exceeds 1 GiB." }
                $member = [IO.Path]::GetFullPath((Join-Path $extract $entry.FullName))
                if ([IO.Path]::IsPathRooted($entry.FullName) -or
                    $entry.FullName -match '[:\x00]|(^|[\\/])\.\.([\\/]|$)' -or
                    -not $member.StartsWith($extract + '\', [StringComparison]::OrdinalIgnoreCase) -or
                    (($entry.ExternalAttributes -shr 16) -band 61440) -eq 40960) {
                    throw "Unsafe archive member."
                }
            }
        } finally { $zip.Dispose() }
        Expand-Archive -LiteralPath $archive -DestinationPath $extract -Force
        $installer = [IO.Path]::GetFullPath((Join-Path $extract $RelativeInstaller))
        if (-not $installer.StartsWith($extract + '\', [StringComparison]::OrdinalIgnoreCase)) {
            throw "Installer path escapes staging directory."
        }
        if (Get-ChildItem -LiteralPath $extract -Recurse -Force |
            Where-Object { $_.Attributes -band [IO.FileAttributes]::ReparsePoint }) {
            throw "Package contains a reparse point."
        }
        if (-not (Test-Path -LiteralPath $installer -PathType Leaf)) {
            throw "Installer was not found after extraction: $RelativeInstaller"
        }
        $process = Start-Process -FilePath $installer -ArgumentList $Arguments `
            -WorkingDirectory (Split-Path -Parent $installer) -PassThru
        if (-not $process.WaitForExit($TimeoutSeconds * 1000)) {
            Stop-Process -Id $process.Id -Force -ErrorAction SilentlyContinue
            throw "Offline installer timed out after $TimeoutSeconds seconds."
        }
        if ($process.ExitCode -ne 0) {
            throw "Offline installer exited with code $($process.ExitCode)."
        }
    }
    finally {
        Remove-Item -LiteralPath $UploadedArchive -Force -ErrorAction SilentlyContinue
        Remove-Item -LiteralPath $root -Recurse -Force -ErrorAction SilentlyContinue
    }
}

$session = $null
$stage = $null
try {
    $sessionOptions = @{
        ComputerName = $ComputerName
        Credential = $Credential
        ErrorAction = "Stop"
    }
    if ($UseSSL) {
        $sessionOptions.UseSSL = $true
    }
    $session = New-PSSession @sessionOptions
    $stage = Invoke-Command -Session $session -ScriptBlock $privateStage

    if ($PSCmdlet.ParameterSetName -eq "Command") {
        Invoke-Command -Session $session -ScriptBlock $remoteInstallCommand `
            -ArgumentList @($InstallCommand, $OperationTimeoutSeconds, $stage)
    }
    else {
        $archiveName = "agent-package.zip"
        Copy-Item -LiteralPath $PackagePath -Destination (Join-Path $stage $archiveName) `
            -ToSession $session -Force
        Invoke-Command -Session $session -ScriptBlock $remoteInstallPackage `
            -ArgumentList @(
                (Join-Path $stage $archiveName),
                $archiveName,
                $InstallerRelativePath,
                $InstallerArguments,
                $OperationTimeoutSeconds,
                $ExpectedPackageSha256,
                $stage
            )
    }
}
finally {
    if ($null -ne $session) {
        if ($stage) {
            Invoke-Command -Session $session -ScriptBlock {
                param($Path)
                Remove-Item -LiteralPath $Path -Recurse -Force -ErrorAction SilentlyContinue
            } -ArgumentList $stage -ErrorAction SilentlyContinue
        }
        Remove-PSSession -Session $session -ErrorAction SilentlyContinue
    }
}

$remoteVerify = {
    param([string]$RequestedServiceName, [string]$RequestedEndpoint, [string]$RequestedConfigPath)
    $pattern = "(?i)(hyperbdr|hyper.?motion|sync.?proxy|agent)"
    $services = @(Get-CimInstance Win32_Service | Where-Object {
        ($RequestedServiceName -and $_.Name -eq $RequestedServiceName) -or
        (-not $RequestedServiceName -and
            ($_.Name -match $pattern -or $_.DisplayName -match $pattern))
    })
    if ($services.Count -ne 1) {
        throw "Could not identify exactly one Agent service after installation; use -ServiceName."
    }
    $service = $services[0]
    $evidence = [System.Collections.Generic.List[string]]::new()
    [void]$evidence.Add([string]$service.PathName)
    if ($RequestedConfigPath -and (Test-Path -LiteralPath $RequestedConfigPath -PathType Leaf)) {
        [void]$evidence.Add((Get-Content -LiteralPath $RequestedConfigPath -Raw))
    }
    $originPattern = [regex]::Escape($RequestedEndpoint.TrimEnd("/")) + '(?=[/\s"''<>]|$)'
    if (($evidence -join "`n") -notmatch $originPattern) {
        throw "Agent service is running, but its endpoint could not be verified as $RequestedEndpoint."
    }
    if ($service.State -ne "Running") {
        Start-Service -Name $service.Name -ErrorAction Stop
        Start-Sleep -Seconds 2
        $service = Get-CimInstance Win32_Service -Filter "Name='$($service.Name)'"
    }
    [pscustomobject]@{
        Name = $service.Name
        DisplayName = $service.DisplayName
        State = $service.State
        StartMode = $service.StartMode
    }
}

$verification = Invoke-RemoteAgentStep -ScriptBlock $remoteVerify `
    -ArgumentList @($ServiceName, $ExpectedEndpoint, $ConfigPath)
Write-Output ("Verification: " + ($verification | ConvertTo-Json -Compress))
if ($verification.State -ne "Running") {
    throw "Agent installation finished but the service is not Running."
}
Write-Output "Agent installation and service verification completed."
