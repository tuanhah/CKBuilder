. (Join-Path $PSScriptRoot "_helpers.ps1")
Ensure-CargoPath

$exerciseDir = Split-Path -Parent $PSScriptRoot

Write-Host "==================================================================" -ForegroundColor Cyan
Write-Host "  CKBuilder - Week 04 - Exercise 04: Final Verification Summary" -ForegroundColor Cyan
Write-Host "==================================================================" -ForegroundColor Cyan
Write-Host ""

$cases = @(
    @{ Name = "TC01 (Valid init 0)";       Kind = "Positive"; Script = "output.0.type"; Expected = 0;  File = "mock-transactions\tc01_valid_init.json" },
    @{ Name = "TC02 (Valid 10 -> 11)";     Kind = "Positive"; Script = "input.0.type";  Expected = 0;  File = "mock-transactions\tc02_valid_increment.json" },
    @{ Name = "TC03 (Invalid 10 -> 12)";   Kind = "Negative"; Script = "input.0.type";  Expected = 6;  File = "mock-transactions\tc03_invalid_increment.json" },
    @{ Name = "TC04 (Decrement 10 -> 9)";  Kind = "Negative"; Script = "input.0.type";  Expected = 6;  File = "mock-transactions\tc04_counter_decrement.json" },
    @{ Name = "TC05 (Unchanged 10 -> 10)"; Kind = "Negative"; Script = "input.0.type";  Expected = 6;  File = "mock-transactions\tc05_unchanged_counter.json" },
    @{ Name = "TC06 (Invalid init 5)";     Kind = "Negative"; Script = "output.0.type"; Expected = 7;  File = "mock-transactions\tc06_invalid_init.json" },
    @{ Name = "TC07 (Invalid 4B data)";    Kind = "Negative"; Script = "input.0.type";  Expected = 5;  File = "mock-transactions\tc07_invalid_data_length.json" },
    @{ Name = "TC08 (Destruction 1 -> 0)"; Kind = "Negative"; Script = "input.0.type";  Expected = 8;  File = "mock-transactions\tc08_counter_destruction.json" },
    @{ Name = "TC09 (Multi outputs 1->2)"; Kind = "Negative"; Script = "input.0.type";  Expected = 9;  File = "mock-transactions\tc09_multiple_outputs.json" },
    @{ Name = "TC10 (u64::MAX overflow)";  Kind = "Negative"; Script = "input.0.type";  Expected = 10; File = "mock-transactions\tc10_integer_overflow.json" }
)

$rows = @()
$posPass = 0; $posTotal = 0
$negPass = 0; $negTotal = 0

foreach ($tc in $cases) {
    $fixture = Join-Path $exerciseDir $tc.File
    $res = Invoke-CounterDebugger -FixturePath $fixture -ScriptTarget $tc.Script -ExpectedExit $tc.Expected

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
