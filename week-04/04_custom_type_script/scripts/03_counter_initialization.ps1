. (Join-Path $PSScriptRoot "_helpers.ps1")
Ensure-CargoPath

$exerciseDir = Split-Path -Parent $PSScriptRoot

Write-Host "==================================================================" -ForegroundColor Cyan
Write-Host "  CKBuilder - Week 04 - Exercise 04: Counter Initialization" -ForegroundColor Cyan
Write-Host "==================================================================" -ForegroundColor Cyan
Write-Host ""

$cases = @(
    @{ Name = "TC01 - Valid Init (0)";   Expected = 0; File = "mock-transactions\tc01_valid_init.json" },
    @{ Name = "TC06 - Invalid Init (5)"; Expected = 7; File = "mock-transactions\tc06_invalid_init.json" }
)

$passed = 0
foreach ($tc in $cases) {
    $fixture = Join-Path $exerciseDir $tc.File
    $json = Get-Content $fixture -Raw | ConvertFrom-Json
    $outData = $json.tx.outputs_data[0]
    $res = Invoke-CounterDebugger -FixturePath $fixture -ScriptTarget "output.0.type" -ExpectedExit $tc.Expected

    Write-Host "--- $($tc.Name) ---" -ForegroundColor Yellow
    Write-Host "  Group Inputs / Outputs : $($res.GroupIn) / $($res.GroupOut) (tx has unrelated funding & change cells)"
    Write-Host "  Output Cell Data       : $outData (decoded: $($res.NewVal))"
    $res.RawLines | ForEach-Object { Write-Host "    $_" -ForegroundColor DarkGray }
    Write-Host "  Expected / Actual Exit : $($tc.Expected) / $(if ($null -ne $res.ActualExit) { $res.ActualExit } else { 'ERR' }) (debugger exit: $($res.DebuggerExit))"
    Write-Host "  Execution Cycles       : $($res.Cycles)"
    if ($res.Passed) {
        Write-Host "  Status                 : PASS" -ForegroundColor Green
        $passed++
    } else {
        Write-Host "  Status                 : FAIL" -ForegroundColor Red
    }
    Write-Host ""
}

if ($passed -eq $cases.Count) {
    Write-Host "Summary: $passed/$($cases.Count) initialization tests PASSED (0 accepted, 5 rejected)." -ForegroundColor Green
    exit 0
} else {
    Write-Host "Summary: $passed/$($cases.Count) initialization tests passed." -ForegroundColor Red
    exit 1
}
