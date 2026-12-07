. (Join-Path $PSScriptRoot "_helpers.ps1")
Ensure-CargoPath

$exerciseDir = Split-Path -Parent $PSScriptRoot

Write-Host "==================================================================" -ForegroundColor Cyan
Write-Host "  CKBuilder - Week 04 - Exercise 03: Invalid Unlocks (TC02-TC06)" -ForegroundColor Cyan
Write-Host "==================================================================" -ForegroundColor Cyan
Write-Host ""

$cases = @(
    @{ Name = "TC02 (Wrong preimage)"; Expected = 9; File = "mock-transactions\tc02_invalid_preimage.json" },
    @{ Name = "TC03 (Missing witness)"; Expected = 6; File = "mock-transactions\tc03_missing_witness.json" },
    @{ Name = "TC04 (Empty preimage)"; Expected = 7; File = "mock-transactions\tc04_empty_preimage.json" },
    @{ Name = "TC05 (Short args 16B)"; Expected = 5; File = "mock-transactions\tc05_invalid_args.json" },
    @{ Name = "TC06 (Malformed witness)"; Expected = 8; File = "mock-transactions\tc06_malformed_witness.json" }
)

$rows = @()
$passed = 0

foreach ($tc in $cases) {
    $fixture = Join-Path $exerciseDir $tc.File
    $res = Invoke-CkbDebuggerCase -FixturePath $fixture -ExpectedExit $tc.Expected
    if ($res.Passed) { $passed++ }

    $rows += [PSCustomObject]@{
        "Test Case" = $tc.Name
        "Expected"  = $tc.Expected
        "Actual"    = if ($null -ne $res.ActualExit) { $res.ActualExit } else { "ERR" }
        "Cycles"    = $res.Cycles
        "Result"    = if ($res.Passed) { "PASS" } else { "FAIL" }
        "Failure Reason" = $res.Reason
    }
}

$rows | Format-Table -AutoSize

if ($passed -eq $cases.Count) {
    Write-Host "Summary: $passed/$($cases.Count) negative test cases PASSED (debugger exit = 254 on script error)." -ForegroundColor Green
    exit 0
} else {
    Write-Host "Summary: $passed/$($cases.Count) negative test cases passed." -ForegroundColor Red
    exit 1
}
