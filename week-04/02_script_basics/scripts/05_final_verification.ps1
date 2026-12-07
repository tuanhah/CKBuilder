$cargoBin = Join-Path $HOME ".cargo\bin"
if ((Test-Path $cargoBin) -and ($env:Path -notlike "*$cargoBin*")) {
    $env:Path = "$cargoBin;$env:Path"
}

$exerciseDir = Split-Path -Parent $PSScriptRoot
$binaryPath = Join-Path $exerciseDir "script-basics\target\riscv64imac-unknown-none-elf\release\script-basics"

Write-Host "================================================================" -ForegroundColor Cyan
Write-Host "  CKBuilder - Week 04 - Exercise 02: Final Verification Summary" -ForegroundColor Cyan
Write-Host "================================================================" -ForegroundColor Cyan
Write-Host ""

if (-not (Test-Path $binaryPath)) {
    Write-Host "[FAIL] Compiled binary not found: $binaryPath" -ForegroundColor Red
    exit 1
}

$cases = @(
    @{ Name = "TC01 (Valid 2026)";     Args = "0xea070000"; Expected = 0; File = "mock-transactions\tc01_valid_2026.json" },
    @{ Name = "TC02 (Invalid 2025)";   Args = "0xe9070000"; Expected = 6; File = "mock-transactions\tc02_invalid_value_2025.json" },
    @{ Name = "TC03 (2-byte args)";    Args = "0xea07";     Expected = 5; File = "mock-transactions\tc03_invalid_length_2bytes.json" },
    @{ Name = "TC04 (Empty args)";     Args = "0x";         Expected = 5; File = "mock-transactions\tc04_empty_args.json" }
)

$rows = @()
$passed = 0

foreach ($tc in $cases) {
    $fixture = Join-Path $exerciseDir $tc.File
    $actualExit = $null
    $cycles = "N/A"
    $status = "FAIL"

    if (Test-Path $fixture) {
        $output = & ckb-debugger --tx-file $fixture --script input.0.lock 2>&1
        $joined = ($output | Out-String)

        if ($joined -match "Run result:\s*(-?\d+)\b") { $actualExit = [int]$Matches[1] }
        if ($joined -match "All cycles:\s*([^\r\n]+)") { $cycles = $Matches[1].Trim() }

        if (($null -ne $actualExit) -and ($actualExit -eq $tc.Expected) -and ($joined -notmatch "invalid instruction")) {
            $status = "PASS"
            $passed++
        }
    }

    $rows += [PSCustomObject]@{
        "Test Case" = $tc.Name
        "Arguments" = $tc.Args
        "Expected"  = $tc.Expected
        "Actual"    = if ($null -ne $actualExit) { $actualExit } else { "ERR" }
        "Cycles"    = $cycles
        "Result"    = $status
    }
}

$rows | Format-Table -AutoSize

if ($passed -eq $cases.Count) {
    Write-Host "Final Result: $passed/$($cases.Count) PASS" -ForegroundColor Green
    exit 0
} else {
    Write-Host "Final Result: $passed/$($cases.Count) PASS ($($cases.Count - $passed) FAILED)" -ForegroundColor Red
    exit 1
}
