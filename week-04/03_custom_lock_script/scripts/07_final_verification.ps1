. (Join-Path $PSScriptRoot "_helpers.ps1")
Ensure-CargoPath

$exerciseDir = Split-Path -Parent $PSScriptRoot

Write-Host "==================================================================" -ForegroundColor Cyan
Write-Host "  CKBuilder - Week 04 - Exercise 03: Final Verification Summary" -ForegroundColor Cyan
Write-Host "==================================================================" -ForegroundColor Cyan
Write-Host ""

$cases = @(
    @{ Name = "TC01 (Valid preimage)";     Kind = "Positive"; Expected = 0; File = "mock-transactions\tc01_valid_preimage.json" },
    @{ Name = "TC02 (Invalid preimage)";   Kind = "Negative"; Expected = 9; File = "mock-transactions\tc02_invalid_preimage.json" },
    @{ Name = "TC03 (Missing witness)";    Kind = "Negative"; Expected = 6; File = "mock-transactions\tc03_missing_witness.json" },
    @{ Name = "TC04 (Empty preimage)";     Kind = "Negative"; Expected = 7; File = "mock-transactions\tc04_empty_preimage.json" },
    @{ Name = "TC05 (Invalid args 16B)";   Kind = "Negative"; Expected = 5; File = "mock-transactions\tc05_invalid_args.json" },
    @{ Name = "TC06 (Malformed witness)";  Kind = "Negative"; Expected = 8; File = "mock-transactions\tc06_malformed_witness.json" },
    @{ Name = "TC07 (Multi-input group)";  Kind = "Positive"; Expected = 0; File = "mock-transactions\tc07_multi_input_group.json" }
)

$rows = @()
$posPass = 0; $posTotal = 0
$negPass = 0; $negTotal = 0

foreach ($tc in $cases) {
    $fixture = Join-Path $exerciseDir $tc.File
    $res = Invoke-CkbDebuggerCase -FixturePath $fixture -ExpectedExit $tc.Expected

    if ($tc.Kind -eq "Positive") {
        $posTotal++
        if ($res.Passed) { $posPass++ }
    } else {
        $negTotal++
        if ($res.Passed) { $negPass++ }
    }

    $rows += [PSCustomObject]@{
        "Test Case" = $tc.Name
        "Type"      = $tc.Kind
        "Expected"  = $tc.Expected
        "Actual"    = if ($null -ne $res.ActualExit) { $res.ActualExit } else { "ERR" }
        "Cycles"    = $res.Cycles
        "Result"    = if ($res.Passed) { "PASS" } else { "FAIL" }
    }
}

$rows | Format-Table -AutoSize

$totalPass = $posPass + $negPass
$totalCases = $cases.Count
Write-Host "Positive Tests : $posPass/$posTotal PASS"
Write-Host "Negative Tests : $negPass/$negTotal PASS"

if ($totalPass -eq $totalCases) {
    Write-Host "Final Result   : $totalPass/$totalCases PASS" -ForegroundColor Green
    exit 0
} else {
    Write-Host "Final Result   : $totalPass/$totalCases PASS ($($totalCases - $totalPass) FAILED)" -ForegroundColor Red
    exit 1
}
