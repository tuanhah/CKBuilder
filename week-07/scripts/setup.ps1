$ErrorActionPreference = "Stop"
$Week07Root = Split-Path -Parent $PSScriptRoot
Set-Location $Week07Root

Write-Host "Fiber Event Pass (Week 07) - Idempotent Setup" -ForegroundColor Cyan
Write-Host "Workspace: $Week07Root"

$nodeVer = & node -v
$pnpmVer = & pnpm -v
Write-Host "[OK] Node.js: $nodeVer | pnpm: $pnpmVer"

if (-not (Test-Path (Join-Path $Week07Root ".env"))) {
    Copy-Item (Join-Path $Week07Root ".env.example") (Join-Path $Week07Root ".env")
    Write-Host "[OK] Created local .env from .env.example (localhost + Testnet defaults)"
} else {
    Write-Host "[OK] Existing .env preserved"
}

& pnpm run db:migrate
if ($LASTEXITCODE -ne 0) {
    Write-Host "[ERROR] Database migration failed." -ForegroundColor Red
    exit 1
}

Write-Host "[OK] Setup complete. Existing orders, tickets, and Fiber data were not modified." -ForegroundColor Green
exit 0
