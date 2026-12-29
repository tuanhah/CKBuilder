$ErrorActionPreference = "Continue"
$Week07Root = Split-Path -Parent $PSScriptRoot
$PidFile = Join-Path $Week07Root ".pids\dev-pids.json"

if (-not (Test-Path $PidFile)) {
    Write-Host "No Week 07 PID file found ($PidFile). Nothing to stop." -ForegroundColor Yellow
    exit 0
}

$pids = Get-Content $PidFile -Raw | ConvertFrom-Json
foreach ($name in @("backend", "frontend")) {
    $pidVal = $pids.$name
    if ($pidVal) {
        $proc = Get-Process -Id $pidVal -ErrorAction SilentlyContinue
        if ($proc) {
            # Stop only the tracked Week 07 process tree (never kills fnn or unrelated apps)
            & taskkill /PID $pidVal /T /F | Out-Null
            Write-Host "Stopped Week 07 $name (PID $pidVal)" -ForegroundColor Green
        } else {
            Write-Host "Week 07 $name (PID $pidVal) already stopped."
        }
    }
}

Remove-Item -Force -ErrorAction SilentlyContinue $PidFile
Write-Host "Week 07 application stopped (Fiber nodes untouched)."
exit 0
