$exerciseDir = Split-Path -Parent $PSScriptRoot
$errorRs = Join-Path $exerciseDir "hash-lock\src\error.rs"
$mainRs = Join-Path $exerciseDir "hash-lock\src\main.rs"

Write-Host "==================================================================" -ForegroundColor Cyan
Write-Host "  CKBuilder - Week 04 - Exercise 03: Hash-Lock Source & Rules" -ForegroundColor Cyan
Write-Host "==================================================================" -ForegroundColor Cyan
Write-Host ""

if (-not (Test-Path $errorRs) -or -not (Test-Path $mainRs)) {
    Write-Host "[FAIL] Missing hash-lock Rust source files." -ForegroundColor Red
    exit 1
}

Write-Host "Hash Algorithm : Blake2b-256 (blake2b-ref 0.3.1, 32-byte, personal='ckb-default-hash')" -ForegroundColor Green
Write-Host ""

Write-Host "--- Custom Error Codes (src/error.rs) ---" -ForegroundColor Yellow
Get-Content $errorRs | Select-Object -First 12 | ForEach-Object { Write-Host "  $_" }
Write-Host ""

Write-Host "--- Main Validation Logic (src/main.rs: validate & hash) ---" -ForegroundColor Yellow
$lines = Get-Content $mainRs
$start = 0
for ($i = 0; $i -lt $lines.Count; $i++) {
    if ($lines[$i] -match '^fn ckb_blake2b_256') { $start = $i; break }
}
$lines[$start..($lines.Count - 1)] | ForEach-Object { Write-Host "  $_" }
exit 0
