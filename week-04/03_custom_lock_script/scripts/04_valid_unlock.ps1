. (Join-Path $PSScriptRoot "_helpers.ps1")
Ensure-CargoPath

$exerciseDir = Split-Path -Parent $PSScriptRoot
$fixture = Join-Path $exerciseDir "mock-transactions\tc01_valid_preimage.json"

Write-Host "==================================================================" -ForegroundColor Cyan
Write-Host "  CKBuilder - Week 04 - Exercise 03: TC01 Valid Unlock" -ForegroundColor Cyan
Write-Host "==================================================================" -ForegroundColor Cyan
Write-Host ""
Write-Host "Command: ckb-debugger --tx-file `"$fixture`" --script input.0.lock" -ForegroundColor Yellow
Write-Host ""

$res = Invoke-CkbDebuggerCase -FixturePath $fixture -ExpectedExit 0

Write-Host "--- Debugger Output ---" -ForegroundColor Yellow
$res.RawLines | ForEach-Object { Write-Host "  $_" }

Write-Host ""
Write-Host "--- Verification ---" -ForegroundColor Yellow
Write-Host "  Expected Hash         : $($res.ExpectedHash)"
Write-Host "  Computed Hash         : $($res.ComputedHash)"
Write-Host "  Expected Script Exit  : 0"
Write-Host "  Actual Script Exit    : $(if ($null -ne $res.ActualExit) { $res.ActualExit } else { 'ERR' })"
Write-Host "  Debugger Process Exit : $($res.DebuggerExit)"
Write-Host "  Execution Cycles      : $($res.Cycles)"
Write-Host ""

if ($res.Passed -and $res.DebuggerExit -eq 0) {
    Write-Host "Result: PASS (TC01 unlocked cell with valid preimage)" -ForegroundColor Green
    exit 0
} else {
    Write-Host "Result: FAIL" -ForegroundColor Red
    exit 1
}
