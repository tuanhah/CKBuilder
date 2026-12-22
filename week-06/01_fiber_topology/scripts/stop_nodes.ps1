$Week06Root = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$PidFile = Join-Path $Week06Root ".fiber-week06\pids.json"

if (-not (Test-Path $PidFile)) {
    Write-Host "No Week 06 PID file found at $PidFile." -ForegroundColor Yellow
    exit 0
}

$pidMap = Get-Content $PidFile -Raw | ConvertFrom-Json
foreach ($prop in $pidMap.PSObject.Properties) {
    $name = $prop.Name
    $pidVal = [int]$prop.Value
    $proc = Get-Process -Id $pidVal -ErrorAction SilentlyContinue
    if ($proc -and $proc.ProcessName -like "fnn*") {
        Stop-Process -Id $pidVal -Force
        Write-Host "Stopped $name (PID $pidVal)" -ForegroundColor Green
    }
    else {
        Write-Host "$name (PID $pidVal) is already stopped."
    }
}
Remove-Item $PidFile -Force -ErrorAction SilentlyContinue
exit 0
