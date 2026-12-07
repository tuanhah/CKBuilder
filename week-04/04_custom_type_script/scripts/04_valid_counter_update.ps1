. (Join-Path $PSScriptRoot "_helpers.ps1")
Ensure-CargoPath

$exerciseDir = Split-Path -Parent $PSScriptRoot
$fixture = Join-Path $exerciseDir "mock-transactions\tc02_valid_increment.json"
$json = Get-Content $fixture -Raw | ConvertFrom-Json
$inData = $json.mock_info.inputs[0].data
$outData = $json.tx.outputs_data[0]

Write-Host "==================================================================" -ForegroundColor Cyan
Write-Host "  CKBuilder - Week 04 - Exercise 04: TC02 Valid Counter Update" -ForegroundColor Cyan
Write-Host "==================================================================" -ForegroundColor Cyan
Write-Host ""
Write-Host "Command: ckb-debugger --tx-file `"$fixture`" --script input.0.type" -ForegroundColor Yellow
Write-Host ""

$res = Invoke-CounterDebugger -FixturePath $fixture -ScriptTarget "input.0.type" -ExpectedExit 0

Write-Host "--- Debugger Output ---" -ForegroundColor Yellow
$res.RawLines | ForEach-Object { Write-Host "  $_" }

Write-Host ""
Write-Host "--- Verification ---" -ForegroundColor Yellow
Write-Host "  Input Cell Data       : $inData (previous value: $($res.PrevVal))"
Write-Host "  Output Cell Data      : $outData (new value: $($res.NewVal))"
Write-Host "  Expected Next Value   : $($res.ExpectedVal)"
Write-Host "  Expected / Actual Exit: 0 / $(if ($null -ne $res.ActualExit) { $res.ActualExit } else { 'ERR' }) (debugger exit: $($res.DebuggerExit))"
Write-Host "  Execution Cycles      : $($res.Cycles)"
Write-Host ""

if ($res.Passed -and $res.DebuggerExit -eq 0) {
    Write-Host "Result: PASS (counter incremented validly from 10 to 11)" -ForegroundColor Green
    exit 0
} else {
    Write-Host "Result: FAIL" -ForegroundColor Red
    exit 1
}
