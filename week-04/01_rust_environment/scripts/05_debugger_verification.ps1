$ErrorActionPreference = "Stop"

$cargoBin = Join-Path $HOME ".cargo\bin"
if ((Test-Path $cargoBin) -and ($env:Path -notlike "*$cargoBin*")) {
    $env:Path = "$cargoBin;$env:Path"
}

$exerciseDir = Split-Path -Parent $PSScriptRoot
$binaryPath = Join-Path $exerciseDir "hello-ckb\target\riscv64imac-unknown-none-elf\release\hello-ckb"

Write-Host "============================================================" -ForegroundColor Cyan
Write-Host "  CKBuilder - Week 04 - Exercise 01: Debugger Verification" -ForegroundColor Cyan
Write-Host "============================================================" -ForegroundColor Cyan
Write-Host ""

if (-not (Get-Command "ckb-debugger" -ErrorAction SilentlyContinue)) {
    Write-Host "[FAIL] ckb-debugger not found in PATH." -ForegroundColor Red
    exit 1
}

if (-not (Test-Path $binaryPath)) {
    Write-Host "[FAIL] Compiled binary not found: $binaryPath" -ForegroundColor Red
    Write-Host "       Run .\scripts\04_script_build_success.ps1 first." -ForegroundColor Yellow
    exit 1
}

$dbgVersion = (ckb-debugger --version)
Write-Host "Debugger : $dbgVersion"
Write-Host "Binary   : $binaryPath"
Write-Host "Command  : ckb-debugger --bin `"$binaryPath`""
Write-Host ""
Write-Host "--- Execution Output ---" -ForegroundColor Yellow

$output = & ckb-debugger --bin $binaryPath 2>&1
$dbgExit = $LASTEXITCODE

$output | ForEach-Object { Write-Host "  $_" }
Write-Host ""
Write-Host "Debugger process exit code: $dbgExit"

$joined = ($output | Out-String)
$hasDebugLog = $joined -match "Script log:\s*.+"
$hasZeroResult = $joined -match "Run result:\s*0\b"
$hasCycles = $joined -match "All cycles:\s*(\d+)"

if ($dbgExit -eq 0 -and $hasDebugLog -and $hasZeroResult -and $hasCycles) {
    Write-Host "[OK]   Script printed debug output and exited with code 0." -ForegroundColor Green
    exit 0
} else {
    Write-Host "[FAIL] Debugger verification did not meet all criteria." -ForegroundColor Red
    exit 1
}
