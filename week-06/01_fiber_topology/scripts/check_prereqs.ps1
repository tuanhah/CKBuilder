$Week06Root = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$RepoRoot = Split-Path -Parent $Week06Root
$FnnExe = Join-Path $RepoRoot "week-03\01_fiber_setup\1\fnn.exe"
$FnnCli = Join-Path $RepoRoot "week-03\01_fiber_setup\1\fnn-cli.exe"
$CkbCli = Join-Path $RepoRoot "week-03\01_fiber_setup\1\ckb-cli.exe"

Write-Host "Week 06 Prerequisites Check" -ForegroundColor Cyan
Write-Host "Node.js : $(& node --version 2>&1)"
Write-Host "pnpm    : $(& pnpm --version 2>&1)"

foreach ($tool in @(
    @{ Name = "fnn.exe"; Path = $FnnExe; Args = "--version" },
    @{ Name = "fnn-cli.exe"; Path = $FnnCli; Args = "--version" },
    @{ Name = "ckb-cli.exe"; Path = $CkbCli; Args = "--version" }
)) {
    if (Test-Path $tool.Path) {
        $ver = (& $tool.Path $tool.Args 2>&1 | Select-Object -First 1)
        Write-Host ("{0,-12}: OK ({1})" -f $tool.Name, $ver) -ForegroundColor Green
    }
    else {
        Write-Host ("{0,-12}: MISSING ({1})" -f $tool.Name, $tool.Path) -ForegroundColor Red
        exit 1
    }
}

Write-Host ""
Write-Host "Checking local RPC/P2P ports (8227/8228, 8237/8238, 8247/8248):"
foreach ($p in @(8227, 8228, 8237, 8238, 8247, 8248)) {
    $conn = Get-NetTCPConnection -LocalPort $p -State Listen -ErrorAction SilentlyContinue
    $status = if ($conn) { "IN USE (PID $($conn[0].OwningProcess))" } else { "FREE" }
    Write-Host ("  Port {0}: {1}" -f $p, $status)
}
exit 0
