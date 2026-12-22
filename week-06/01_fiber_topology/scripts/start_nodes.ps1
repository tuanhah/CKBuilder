param(
    [string[]]$Nodes = @("alice", "bob", "charlie")
)

$Week06Root = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$RepoRoot = Split-Path -Parent $Week06Root
$FnnExe = Join-Path $RepoRoot "week-03\01_fiber_setup\1\fnn.exe"
$ConfigDir = Join-Path (Split-Path -Parent $PSScriptRoot) "configs"
$DataRoot = Join-Path $Week06Root ".fiber-week06"

if (-not (Test-Path $FnnExe)) {
    Write-Host "fnn.exe not found at $FnnExe" -ForegroundColor Red
    exit 1
}

if (-not $env:FIBER_SECRET_KEY_PASSWORD) {
    Write-Host "FIBER_SECRET_KEY_PASSWORD is not set in this shell." -ForegroundColor Yellow
    Write-Host "Set it before starting nodes, e.g.: `$env:FIBER_SECRET_KEY_PASSWORD = 'your-testnet-password'" -ForegroundColor Yellow
    exit 1
}

New-Item -ItemType Directory -Force -Path $DataRoot | Out-Null
$PidFile = Join-Path $DataRoot "pids.json"
$pidMap = @{}
if (Test-Path $PidFile) {
    try {
        $existing = Get-Content $PidFile -Raw | ConvertFrom-Json
        foreach ($prop in $existing.PSObject.Properties) { $pidMap[$prop.Name] = $prop.Value }
    } catch {}
}

$portMap = @{ alice = 8227; bob = 8237; charlie = 8247 }

foreach ($name in $Nodes) {
    $rpcPort = $portMap[$name]
    if ($rpcPort -and (Get-NetTCPConnection -LocalPort $rpcPort -State Listen -ErrorAction SilentlyContinue)) {
        Write-Host "[$name] Already running on RPC port $rpcPort (skipping start). Run stop_nodes.ps1 first to restart." -ForegroundColor Yellow
        continue
    }

    $cfg = Join-Path $ConfigDir "$name.yml"
    $nodeDir = Join-Path $DataRoot $name
    $ckbDir = Join-Path $nodeDir "ckb"
    $logOut = Join-Path $nodeDir "stdout.log"
    $logErr = Join-Path $nodeDir "stderr.log"

    if (-not (Test-Path $cfg)) {
        Write-Host "Missing config: $cfg" -ForegroundColor Red
        exit 1
    }

    New-Item -ItemType Directory -Force -Path $ckbDir | Out-Null
    $keyFile = Join-Path $ckbDir "key"
    if (-not (Test-Path $keyFile)) {
        Write-Host "[$name] Note: no CKB funding key found at $keyFile yet." -ForegroundColor Yellow
        Write-Host "       Follow MANUAL_PRACTICE.md to generate/export a Testnet key into $keyFile and fund it." -ForegroundColor Yellow
    }

    $proc = Start-Process -FilePath $FnnExe -ArgumentList @("-c", $cfg, "-d", $nodeDir) `
        -RedirectStandardOutput $logOut -RedirectStandardError $logErr -PassThru -WindowStyle Hidden
    $pidMap[$name] = $proc.Id
    Write-Host "Started $name (PID $($proc.Id)) | dir: $nodeDir" -ForegroundColor Green
}

$pidMap | ConvertTo-Json | Set-Content -Path $PidFile
Write-Host "Saved PIDs to $PidFile. Run .\scripts\health_check.ps1 to verify RPC status."
exit 0
