. (Join-Path $PSScriptRoot "_helpers.ps1")
Ensure-CargoPath

$exerciseDir = Split-Path -Parent $PSScriptRoot

Write-Host "==================================================================" -ForegroundColor Cyan
Write-Host "  CKBuilder - Week 04 - Exercise 04: Invalid Updates (TC03/04/05/07)" -ForegroundColor Cyan
Write-Host "==================================================================" -ForegroundColor Cyan
Write-Host ""

$cases = @(
    @{ Name = "TC03 (10 -> 12)";    Transition = "10 -> 12";       Expected = 6; File = "mock-transactions\tc03_invalid_increment.json" },
    @{ Name = "TC04 (10 -> 9)";     Transition = "10 -> 9";        Expected = 6; File = "mock-transactions\tc04_counter_decrement.json" },
    @{ Name = "TC05 (10 -> 10)";    Transition = "10 -> 10";       Expected = 6; File = "mock-transactions\tc05_unchanged_counter.json" },
    @{ Name = "TC07 (4-byte out)";  Transition = "10 -> 0x0b000000"; Expected = 5; File = "mock-transactions\tc07_invalid_data_length.json" }
)

$rows = @()
$passed = 0

foreach ($tc in $cases) {
    $fixture = Join-Path $exerciseDir $tc.File
    $res = Invoke-CounterDebugger -FixturePath $fixture -ScriptTarget "input.0.type" -ExpectedExit $tc.Expected
    if ($res.Passed) { $passed++ }

    $rows += [PSCustomObject]@{
        "Test Case"      = $tc.Name
        "Values"         = $tc.Transition
        "Exp"            = $tc.Expected
        "Act"            = if ($null -ne $res.ActualExit) { $res.ActualExit } else { "ERR" }
        "Cycles"         = $res.Cycles
        "Result"         = if ($res.Passed) { "PASS" } else { "FAIL" }
        "Failure Reason" = $res.Reason
    }
}

$rows | Format-Table -AutoSize

if ($passed -eq $cases.Count) {
    Write-Host "Summary: $passed/$($cases.Count) invalid update test cases PASSED." -ForegroundColor Green
    exit 0
} else {
    Write-Host "Summary: $passed/$($cases.Count) invalid update test cases passed." -ForegroundColor Red
    exit 1
}
