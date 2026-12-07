$ErrorActionPreference = "Stop"

$cargoBin = Join-Path $HOME ".cargo\bin"
if ((Test-Path $cargoBin) -and ($env:Path -notlike "*$cargoBin*")) {
    $env:Path = "$cargoBin;$env:Path"
}

$exerciseDir = Split-Path -Parent $PSScriptRoot
$cargoConfig = Join-Path $exerciseDir "hello-ckb\.cargo\config.toml"
$expectedTarget = "riscv64imac-unknown-none-elf"

Write-Host "============================================================" -ForegroundColor Cyan
Write-Host "  CKBuilder - Week 04 - Exercise 01: RISC-V Target Setup" -ForegroundColor Cyan
Write-Host "============================================================" -ForegroundColor Cyan
Write-Host ""

Write-Host "--- Installed Rust Toolchains ---" -ForegroundColor Yellow
$toolchains = rustup toolchain list
if ($LASTEXITCODE -ne 0) {
    Write-Host "[FAIL] Unable to query rustup toolchains." -ForegroundColor Red
    exit 1
}
$toolchains | ForEach-Object { Write-Host "  $_" }
Write-Host ""

Write-Host "--- Installed Rust Targets ---" -ForegroundColor Yellow
$targets = rustup target list --installed
if ($LASTEXITCODE -ne 0) {
    Write-Host "[FAIL] Unable to query installed Rust targets." -ForegroundColor Red
    exit 1
}
$targets | ForEach-Object { Write-Host "  $_" }
Write-Host ""

$hasRiscv = $targets -contains $expectedTarget
if ($hasRiscv) {
    Write-Host "[OK]   Target '$expectedTarget' is installed." -ForegroundColor Green
} else {
    Write-Host "[FAIL] Target '$expectedTarget' is NOT installed." -ForegroundColor Red
    exit 1
}

Write-Host ""
Write-Host "--- Project Target Config (.cargo/config.toml) ---" -ForegroundColor Yellow
if (-not (Test-Path $cargoConfig)) {
    Write-Host "[FAIL] Missing $cargoConfig" -ForegroundColor Red
    exit 1
}
$configContent = Get-Content $cargoConfig -Raw
Write-Host $configContent.Trim()

if ($configContent -match [regex]::Escape($expectedTarget)) {
    Write-Host ""
    Write-Host "[OK]   .cargo/config.toml targets '$expectedTarget'." -ForegroundColor Green
    exit 0
} else {
    Write-Host ""
    Write-Host "[FAIL] .cargo/config.toml does not reference '$expectedTarget'." -ForegroundColor Red
    exit 1
}
