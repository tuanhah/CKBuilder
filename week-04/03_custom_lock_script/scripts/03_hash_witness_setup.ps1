$exerciseDir = Split-Path -Parent $PSScriptRoot
$tc01Path = Join-Path $exerciseDir "mock-transactions\tc01_valid_preimage.json"
$inspector = Join-Path $PSScriptRoot "_inspect_fixture.mjs"

Write-Host "==================================================================" -ForegroundColor Cyan
Write-Host "  CKBuilder - Week 04 - Exercise 03: Hash & WitnessArgs Setup" -ForegroundColor Cyan
Write-Host "==================================================================" -ForegroundColor Cyan
Write-Host ""

if (-not (Test-Path $tc01Path)) {
    Write-Host "[FAIL] Fixture not found: $tc01Path" -ForegroundColor Red
    exit 1
}

node $inspector witness $tc01Path
$exitCode = $LASTEXITCODE
Write-Host ""
if ($exitCode -eq 0) {
    Write-Host "[OK]   Fixture hash and Molecule WitnessArgs verified." -ForegroundColor Green
    exit 0
} else {
    Write-Host "[FAIL] Fixture verification failed." -ForegroundColor Red
    exit 1
}
