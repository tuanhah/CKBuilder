$cargoBin = Join-Path $HOME ".cargo\bin"
if ((Test-Path $cargoBin) -and ($env:Path -notlike "*$cargoBin*")) {
    $env:Path = "$cargoBin;$env:Path"
}

$exerciseDir = Split-Path -Parent $PSScriptRoot
$fixturePath = Join-Path $exerciseDir "mock-transactions\tc01_valid_2026.json"
$binaryPath = Join-Path $exerciseDir "script-basics\target\riscv64imac-unknown-none-elf\release\script-basics"

Write-Host "================================================================" -ForegroundColor Cyan
Write-Host "  CKBuilder - Week 04 - Exercise 02: TC01 Valid Arguments" -ForegroundColor Cyan
Write-Host "================================================================" -ForegroundColor Cyan
Write-Host ""

if (-not (Test-Path $binaryPath)) {
    Write-Host "[FAIL] Compiled binary not found: $binaryPath" -ForegroundColor Red
    exit 1
}
if (-not (Test-Path $fixturePath)) {
    Write-Host "[FAIL] Mock transaction fixture not found: $fixturePath" -ForegroundColor Red
    exit 1
}

Write-Host "Test Case : TC01 - Valid arguments"
Write-Host "Arguments : 0xea070000 (little-endian u32 = 2026)"
Write-Host "Command   : ckb-debugger --tx-file `"$fixturePath`" --script input.0.lock"
Write-Host ""
Write-Host "--- Debugger Output ---" -ForegroundColor Yellow

$output = & ckb-debugger --tx-file $fixturePath --script input.0.lock 2>&1
$dbgExit = $LASTEXITCODE
$output | ForEach-Object { Write-Host "  $_" }

$joined = ($output | Out-String)
$actualExit = $null
if ($joined -match "Run result:\s*(-?\d+)\b") { $actualExit = [int]$Matches[1] }
$cycles = "N/A"
if ($joined -match "All cycles:\s*([^\r\n]+)") { $cycles = $Matches[1].Trim() }
$decoded = "N/A"
if ($joined -match "Decoded u32 \(little-endian\):\s*(\d+)") { $decoded = $Matches[1] }

Write-Host ""
Write-Host "--- Verification ---" -ForegroundColor Yellow
Write-Host "  Decoded Value          : $decoded"
Write-Host "  Expected Script Exit   : 0"
Write-Host "  Actual Script Exit     : $(if ($null -ne $actualExit) { $actualExit } else { 'N/A' })"
Write-Host "  Debugger Process Exit  : $dbgExit"
Write-Host "  Execution Cycles       : $cycles"
Write-Host ""

if ($dbgExit -eq 0 -and $actualExit -eq 0 -and $decoded -eq "2026") {
    Write-Host "Result: PASS (TC01 accepted with exit code 0)" -ForegroundColor Green
    exit 0
} else {
    Write-Host "Result: FAIL (TC01 did not return expected exit code 0)" -ForegroundColor Red
    exit 1
}
