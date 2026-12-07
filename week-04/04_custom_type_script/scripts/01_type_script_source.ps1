$exerciseDir = Split-Path -Parent $PSScriptRoot
$errorRs = Join-Path $exerciseDir "counter-type\src\error.rs"
$mainRs = Join-Path $exerciseDir "counter-type\src\main.rs"

Write-Host "==================================================================" -ForegroundColor Cyan
Write-Host "  CKBuilder - Week 04 - Exercise 04: Counter Type Script Source" -ForegroundColor Cyan
Write-Host "==================================================================" -ForegroundColor Cyan
Write-Host ""

if (-not (Test-Path $errorRs) -or -not (Test-Path $mainRs)) {
    Write-Host "[FAIL] Missing counter-type Rust source files." -ForegroundColor Red
    exit 1
}

Write-Host "Cell Data : 8-byte unsigned 64-bit little-endian integer (u64)" -ForegroundColor Green
Write-Host "Rules     : Init (0->1): val==0 | Update (1->1): new==old.checked_add(1) | Destroy (1->0): reject | Multi: reject" -ForegroundColor Green
Write-Host ""

Write-Host "--- Custom Error Codes (src/error.rs) ---" -ForegroundColor Yellow
Get-Content $errorRs | Select-Object -First 13 | ForEach-Object { Write-Host "  $_" }
Write-Host ""

Write-Host "--- Core Validation Logic (src/main.rs: validate) ---" -ForegroundColor Yellow
$lines = Get-Content $mainRs
$start = 0
for ($i = 0; $i -lt $lines.Count; $i++) {
    if ($lines[$i] -match '^fn validate') { $start = $i; break }
}
$lines[$start..($lines.Count - 1)] | ForEach-Object { Write-Host "  $_" }
exit 0
