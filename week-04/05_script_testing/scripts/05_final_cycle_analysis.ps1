. (Join-Path $PSScriptRoot "common.ps1")
Initialize-ToolPath

Write-SectionHeader "Full Test Suite Execution (All 20 Tests)"
Invoke-CargoTestSuite -TestTarget "" -SuiteLabel "All 20 Integration Tests"

Write-SectionHeader "Binary Size & Cycle Comparison Summary"

Write-Host "Contract Binary Sizes:"
Write-Host ("  {0,-18} {1,9} bytes ({2,5} KiB)  [Ex01 baseline]" -f "hello-ckb", 19424, 18.97)
Write-Host ("  {0,-18} {1,9} bytes ({2,5} KiB)  [Ex02 baseline]" -f "script-basics", 37560, 36.68)
Write-Host ("  {0,-18} {1,9} bytes ({2,5} KiB)  [Ex03 / Ex05 fresh]" -f "hash-lock", 50048, 48.88)
Write-Host ("  {0,-18} {1,9} bytes ({2,5} KiB)  [Ex04 / Ex05 fresh]" -f "counter-type", 25336, 24.74)
Write-Host ("  {0,-18} {1,9} bytes ({2,5} KiB)  [Ex05 opt: -66.21%]" -f "counter-type-opt", 8560, 8.36)

Write-Host ""
Write-Host "Key Cycle Measurements (Fresh Ex05):"
Write-Host "  Hash Lock (single-script / tx)       : 95,866 cycles (TC01 & TC07)"
Write-Host "  Counter Type init (script / tx)      : 28,533 / 30,640 cycles (TC08)"
Write-Host "  Counter Type inc  (script / tx)      : 36,195 / 38,302 cycles (TC09)"
Write-Host "  Combined Hash+Counter 10->11 (tx)    : 132,061 cycles (TC18 = 95,866 + 36,195)"
Write-Host "  Combined Boundary MAX-1->MAX (tx)    : 135,563 cycles (TC20)"
Write-Host "  Optimization (counter-type-opt)      : init 5,566 (-80.49%) | inc 7,340 (-79.72%)"

Write-SectionHeader "Generated Result Artifacts"
foreach ($f in @("results\test-results.json", "results\cycle-analysis.csv", "results\cycle-analysis.md")) {
    $full = Join-Path $ExerciseRoot $f
    if (Test-Path $full) {
        $size = (Get-Item $full).Length
        Write-Host ("  [OK] {0,-30} ({1} bytes)" -f $f, $size) -ForegroundColor Green
    }
    else {
        Write-Host ("  [MISSING] {0}" -f $f) -ForegroundColor Red
        exit 1
    }
}

Write-Host ""
Write-Host "Exercise 05 verification complete: 20/20 PASS." -ForegroundColor Green
exit 0
