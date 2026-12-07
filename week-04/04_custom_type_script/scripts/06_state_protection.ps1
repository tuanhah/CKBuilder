. (Join-Path $PSScriptRoot "_helpers.ps1")
Ensure-CargoPath

$exerciseDir = Split-Path -Parent $PSScriptRoot

Write-Host "==================================================================" -ForegroundColor Cyan
Write-Host "  CKBuilder - Week 04 - Exercise 04: State Protection (TC08-TC10)" -ForegroundColor Cyan
Write-Host "==================================================================" -ForegroundColor Cyan
Write-Host ""

$cases = @(
    @{ Name = "TC08 - Counter Destruction";  Detail = "10 -> destroyed (0 outputs)";              Expected = 8;  File = "mock-transactions\tc08_counter_destruction.json" },
    @{ Name = "TC09 - Multiple Outputs";     Detail = "10 -> 11 & 11 (2 group outputs)";          Expected = 9;  File = "mock-transactions\tc09_multiple_outputs.json" },
    @{ Name = "TC10 - Integer Overflow";     Detail = "u64::MAX (18446744073709551615) -> 0";     Expected = 10; File = "mock-transactions\tc10_integer_overflow.json" }
)

$passed = 0
foreach ($tc in $cases) {
    $fixture = Join-Path $exerciseDir $tc.File
    $res = Invoke-CounterDebugger -FixturePath $fixture -ScriptTarget "input.0.type" -ExpectedExit $tc.Expected

    Write-Host "--- $($tc.Name) ($($tc.Detail)) ---" -ForegroundColor Yellow
    Write-Host "  Group Inputs / Outputs : $($res.GroupIn) / $($res.GroupOut)"
    if ($tc.Name -match "Overflow") {
        Write-Host "  Exact Input Value      : $($res.PrevVal) (u64::MAX, 0xffffffffffffffff)"
    }
    Write-Host "  Failure Reason         : $($res.Reason)"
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
    Write-Host "Summary: $passed/$($cases.Count) state protection test cases PASSED." -ForegroundColor Green
    exit 0
} else {
    Write-Host "Summary: $passed/$($cases.Count) state protection test cases passed." -ForegroundColor Red
    exit 1
}
