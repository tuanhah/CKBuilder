. (Join-Path $PSScriptRoot "_helpers.ps1")
Ensure-CargoPath

$exerciseDir = Split-Path -Parent $PSScriptRoot
$fixture = Join-Path $exerciseDir "mock-transactions\tc07_multi_input_group.json"
$inspector = Join-Path $PSScriptRoot "_inspect_fixture.mjs"

Write-Host "==================================================================" -ForegroundColor Cyan
Write-Host "  CKBuilder - Week 04 - Exercise 03: TC07 Script Group (2 Inputs)" -ForegroundColor Cyan
Write-Host "==================================================================" -ForegroundColor Cyan
Write-Host ""

if (-not (Test-Path $fixture)) {
    Write-Host "[FAIL] Fixture not found: $fixture" -ForegroundColor Red
    exit 1
}

Write-Host "--- Lock Script Group Inspection ---" -ForegroundColor Yellow
node $inspector group $fixture
$groupOk = ($LASTEXITCODE -eq 0)

Write-Host ""
Write-Host "--- Debugger Execution (input.0.lock script group) ---" -ForegroundColor Yellow
$res = Invoke-CkbDebuggerCase -FixturePath $fixture -ExpectedExit 0
$res.RawLines | ForEach-Object { Write-Host "  $_" }

Write-Host ""
Write-Host "Expected / Actual Script Exit : 0 / $(if ($null -ne $res.ActualExit) { $res.ActualExit } else { 'ERR' }) (debugger exit: $($res.DebuggerExit))"
Write-Host "Execution Cycles              : $($res.Cycles)"
Write-Host ""

if ($groupOk -and $res.Passed -and $res.DebuggerExit -eq 0) {
    Write-Host "Result: PASS (both inputs share the same Lock Script group; GroupInput[0] unlocked it)" -ForegroundColor Green
    exit 0
} else {
    Write-Host "Result: FAIL" -ForegroundColor Red
    exit 1
}
