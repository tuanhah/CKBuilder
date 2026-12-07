$exerciseDir = Split-Path -Parent $PSScriptRoot
$projectDir = Join-Path $exerciseDir "script-basics"
$cargoToml = Join-Path $projectDir "Cargo.toml"
$errorRs = Join-Path $projectDir "src\error.rs"
$mainRs = Join-Path $projectDir "src\main.rs"

Write-Host "================================================================" -ForegroundColor Cyan
Write-Host "  CKBuilder - Week 04 - Exercise 02: Script Source & Structure" -ForegroundColor Cyan
Write-Host "================================================================" -ForegroundColor Cyan
Write-Host ""

Write-Host "--- Project Structure ---" -ForegroundColor Yellow
$items = @(
    "script-basics/Cargo.toml",
    "script-basics/.cargo/config.toml",
    "script-basics/src/error.rs",
    "script-basics/src/main.rs",
    "mock-transactions/generate_fixtures.mjs",
    "mock-transactions/tc01_valid_2026.json",
    "mock-transactions/tc02_invalid_value_2025.json",
    "mock-transactions/tc03_invalid_length_2bytes.json",
    "mock-transactions/tc04_empty_args.json"
)
$missing = 0
foreach ($rel in $items) {
    $full = Join-Path $exerciseDir $rel
    if (Test-Path $full) {
        Write-Host ("  [OK]   {0}" -f $rel) -ForegroundColor Green
    } else {
        Write-Host ("  [FAIL] {0} (missing)" -f $rel) -ForegroundColor Red
        $missing++
    }
}

if ($missing -gt 0) {
    Write-Host "[FAIL] Missing $missing required file(s)." -ForegroundColor Red
    exit 1
}

Write-Host ""
Write-Host "--- Cargo.toml ---" -ForegroundColor Yellow
Get-Content $cargoToml | ForEach-Object { Write-Host "  $_" }

Write-Host ""
Write-Host "--- src/error.rs ---" -ForegroundColor Yellow
Get-Content $errorRs | ForEach-Object { Write-Host "  $_" }

Write-Host ""
Write-Host "--- src/main.rs ---" -ForegroundColor Yellow
Get-Content $mainRs | ForEach-Object { Write-Host "  $_" }

Write-Host ""
Write-Host "--- Argument Validation Rules ---" -ForegroundColor Yellow
Write-Host "  1. Load executing script via ckb_std::high_level::load_script() (err -> 7)"
Write-Host "  2. Extract args bytes; require length == 4 bytes (err -> 5)"
Write-Host "  3. Decode 4 bytes as u32 little-endian; require value == 2026 (err -> 6)"
Write-Host "  4. Return exit code 0 when all checks pass"
exit 0
