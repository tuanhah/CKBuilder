$ErrorActionPreference = "Stop"

$exerciseDir = Split-Path -Parent $PSScriptRoot
$projectDir = Join-Path $exerciseDir "hello-ckb"
$cargoToml = Join-Path $projectDir "Cargo.toml"
$cargoConfig = Join-Path $projectDir ".cargo\config.toml"
$mainRs = Join-Path $projectDir "src\main.rs"

Write-Host "============================================================" -ForegroundColor Cyan
Write-Host "  CKBuilder - Week 04 - Exercise 01: Rust Project Setup" -ForegroundColor Cyan
Write-Host "============================================================" -ForegroundColor Cyan
Write-Host ""

$requiredFiles = @(
    @{ Label = "Cargo.toml";        Path = $cargoToml },
    @{ Label = ".cargo/config.toml"; Path = $cargoConfig },
    @{ Label = "src/main.rs";       Path = $mainRs }
)

$missing = 0
Write-Host "--- Project Files ---" -ForegroundColor Yellow
foreach ($f in $requiredFiles) {
    if (Test-Path $f.Path) {
        $size = (Get-Item $f.Path).Length
        Write-Host ("[OK]   {0,-20} ({1} bytes)" -f $f.Label, $size) -ForegroundColor Green
    } else {
        Write-Host ("[FAIL] {0,-20} (missing)" -f $f.Label) -ForegroundColor Red
        $missing++
    }
}

if ($missing -gt 0) {
    Write-Host ""
    Write-Host "[FAIL] Missing $missing required project file(s)." -ForegroundColor Red
    exit 1
}

Write-Host ""
Write-Host "--- Cargo.toml ---" -ForegroundColor Yellow
Get-Content $cargoToml | ForEach-Object { Write-Host "  $_" }

Write-Host ""
Write-Host "--- src/main.rs ---" -ForegroundColor Yellow
Get-Content $mainRs | ForEach-Object { Write-Host "  $_" }

$mainContent = Get-Content $mainRs -Raw
$checks = @(
    @{ Name = "#![no_std]";       Match = $mainContent -match '#!\[no_std\]' },
    @{ Name = "#![no_main]";      Match = $mainContent -match '#!\[no_main\]' },
    @{ Name = "entry!(main)";     Match = $mainContent -match 'entry!\s*\(\s*main\s*\)' },
    @{ Name = "default_alloc!()"; Match = $mainContent -match 'default_alloc!\s*\(\s*\)' },
    @{ Name = "debug!(...)";      Match = $mainContent -match 'debug!\s*\(' }
)

Write-Host ""
Write-Host "--- CKB Script Structure Checks ---" -ForegroundColor Yellow
$failedChecks = 0
foreach ($c in $checks) {
    if ($c.Match) {
        Write-Host ("[OK]   Found {0}" -f $c.Name) -ForegroundColor Green
    } else {
        Write-Host ("[FAIL] Missing {0}" -f $c.Name) -ForegroundColor Red
        $failedChecks++
    }
}

Write-Host ""
if ($failedChecks -eq 0) {
    Write-Host "Summary: hello-ckb project structure verified." -ForegroundColor Green
    exit 0
} else {
    Write-Host "Summary: $failedChecks structure check(s) failed." -ForegroundColor Red
    exit 1
}
