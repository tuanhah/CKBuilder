$cargoBin = Join-Path $HOME ".cargo\bin"
if ((Test-Path $cargoBin) -and ($env:Path -notlike "*$cargoBin*")) {
    $env:Path = "$cargoBin;$env:Path"
}

$exerciseDir = Split-Path -Parent $PSScriptRoot
$binaryPath = Join-Path $exerciseDir "script-basics\target\riscv64imac-unknown-none-elf\release\script-basics"

Write-Host "================================================================" -ForegroundColor Cyan
Write-Host "  CKBuilder - Week 04 - Exercise 02: Invalid Arguments (TC02-04)" -ForegroundColor Cyan
Write-Host "================================================================" -ForegroundColor Cyan
Write-Host ""

if (-not (Test-Path $binaryPath)) {
    Write-Host "[FAIL] Compiled binary not found: $binaryPath" -ForegroundColor Red
    exit 1
}

$cases = @(
    @{ Name = "TC02 - Invalid value";  Args = "0xe9070000"; Expected = 6; File = "mock-transactions\tc02_invalid_value_2025.json" },
    @{ Name = "TC03 - Invalid length"; Args = "0xea07";     Expected = 5; File = "mock-transactions\tc03_invalid_length_2bytes.json" },
    @{ Name = "TC04 - Empty args";     Args = "0x";         Expected = 5; File = "mock-transactions\tc04_empty_args.json" }
)

$passed = 0
foreach ($tc in $cases) {
    $fixture = Join-Path $exerciseDir $tc.File
    Write-Host "--- $($tc.Name) (args: $($tc.Args)) ---" -ForegroundColor Yellow

    if (-not (Test-Path $fixture)) {
        Write-Host "  [FAIL] Missing fixture: $fixture" -ForegroundColor Red
        continue
    }

    $output = & ckb-debugger --tx-file $fixture --script input.0.lock 2>&1
    $dbgExit = $LASTEXITCODE
    $joined = ($output | Out-String)

    $actualExit = $null
    if ($joined -match "Run result:\s*(-?\d+)\b") { $actualExit = [int]$Matches[1] }
    $cycles = "N/A"
    if ($joined -match "All cycles:\s*([^\r\n]+)") { $cycles = $Matches[1].Trim() }
    $reason = "N/A"
    if ($joined -match "Failure reason:\s*([^\r\n]+)") { $reason = $Matches[1].Trim() }

    $isPass = ($null -ne $actualExit) -and ($actualExit -eq $tc.Expected) -and ($joined -notmatch "invalid instruction")

    Write-Host "  Failure reason        : $reason"
    Write-Host "  Expected / Actual     : $($tc.Expected) / $(if ($null -ne $actualExit) { $actualExit } else { 'ERROR' }) (debugger exit: $dbgExit)"
    Write-Host "  Execution cycles      : $cycles"
    if ($isPass) {
        Write-Host "  Status                : PASS" -ForegroundColor Green
        $passed++
    } else {
        Write-Host "  Status                : FAIL" -ForegroundColor Red
        $output | ForEach-Object { Write-Host "    $_" -ForegroundColor DarkGray }
    }
    Write-Host ""
}

if ($passed -eq $cases.Count) {
    Write-Host "Summary: $passed/$($cases.Count) negative test cases PASSED." -ForegroundColor Green
    exit 0
} else {
    Write-Host "Summary: $passed/$($cases.Count) negative test cases passed." -ForegroundColor Red
    exit 1
}
