$ErrorActionPreference = "Stop"
$Week07Root = Split-Path -Parent $PSScriptRoot
$PidDir = Join-Path $Week07Root ".pids"
$PidFile = Join-Path $PidDir "dev-pids.json"
New-Item -ItemType Directory -Force -Path $PidDir | Out-Null

# Check if Week 07 processes are already tracked and running
if (Test-Path $PidFile) {
    try {
        $existing = Get-Content $PidFile -Raw | ConvertFrom-Json
        foreach ($prop in $existing.PSObject.Properties) {
            $p = Get-Process -Id $prop.Value -ErrorAction SilentlyContinue
            if ($p) {
                Write-Host "Week 07 process '$($prop.Name)' is already running (PID $($prop.Value)). Run 'pnpm run stop' first to restart." -ForegroundColor Yellow
                exit 1
            }
        }
    } catch {}
}

# Ensure DB migrations have run safely
& powershell -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot "setup.ps1")
if ($LASTEXITCODE -ne 0) { exit 1 }

$beOut = Join-Path $PidDir "backend.stdout.log"
$beErr = Join-Path $PidDir "backend.stderr.log"
$feOut = Join-Path $PidDir "frontend.stdout.log"
$feErr = Join-Path $PidDir "frontend.stderr.log"

$beProc = Start-Process -FilePath "cmd.exe" `
    -ArgumentList @("/c", "pnpm run dev:backend") `
    -WorkingDirectory $Week07Root `
    -RedirectStandardOutput $beOut `
    -RedirectStandardError $beErr `
    -PassThru -WindowStyle Hidden

$feProc = Start-Process -FilePath "cmd.exe" `
    -ArgumentList @("/c", "pnpm run dev:frontend") `
    -WorkingDirectory $Week07Root `
    -RedirectStandardOutput $feOut `
    -RedirectStandardError $feErr `
    -PassThru -WindowStyle Hidden

@{
    backend = $beProc.Id
    frontend = $feProc.Id
    startedAt = (Get-Date).ToString("o")
} | ConvertTo-Json | Set-Content -Path $PidFile

Start-Sleep -Seconds 3

$beReady = $false
for ($i = 0; $i -lt 10; $i++) {
    try {
        $null = Invoke-RestMethod -Uri "http://127.0.0.1:3007/api/health" -TimeoutSec 2
        $beReady = $true
        break
    } catch {
        Start-Sleep -Seconds 1
    }
}

Write-Host ""
Write-Host "Fiber Event Pass (Week 07) started:" -ForegroundColor Green
Write-Host "  Frontend : http://127.0.0.1:5177"
Write-Host "  Backend  : http://127.0.0.1:3007  (ready=$beReady)"
Write-Host "  Logs     : $PidDir"
Write-Host "  Stop     : pnpm run stop"
exit 0
