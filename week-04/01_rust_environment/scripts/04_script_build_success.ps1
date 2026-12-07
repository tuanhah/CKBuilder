$ErrorActionPreference = "Stop"

$cargoBin = Join-Path $HOME ".cargo\bin"
if ((Test-Path $cargoBin) -and ($env:Path -notlike "*$cargoBin*")) {
    $env:Path = "$cargoBin;$env:Path"
}

$exerciseDir = Split-Path -Parent $PSScriptRoot
$projectDir = Join-Path $exerciseDir "hello-ckb"
$target = "riscv64imac-unknown-none-elf"
$binaryPath = Join-Path $projectDir "target\$target\release\hello-ckb"

Write-Host "============================================================" -ForegroundColor Cyan
Write-Host "  CKBuilder - Week 04 - Exercise 01: Script Build" -ForegroundColor Cyan
Write-Host "============================================================" -ForegroundColor Cyan
Write-Host ""

if (-not (Test-Path $projectDir)) {
    Write-Host "[FAIL] Project directory not found: $projectDir" -ForegroundColor Red
    exit 1
}

Write-Host "Command: cargo build --release --target $target" -ForegroundColor Yellow
Push-Location $projectDir
try {
    cargo build --release --target $target
    $buildExit = $LASTEXITCODE
} finally {
    Pop-Location
}

Write-Host ""
if ($buildExit -ne 0) {
    Write-Host "[FAIL] Cargo build failed with exit code $buildExit." -ForegroundColor Red
    exit $buildExit
}
Write-Host "[OK]   Cargo build succeeded (exit code 0)." -ForegroundColor Green

if (-not (Test-Path $binaryPath)) {
    Write-Host "[FAIL] Compiled binary not found at $binaryPath" -ForegroundColor Red
    exit 1
}

$item = Get-Item $binaryPath
if ($item.Length -le 0) {
    Write-Host "[FAIL] Compiled binary is empty (0 bytes)." -ForegroundColor Red
    exit 1
}

$bytes = [System.IO.File]::ReadAllBytes($binaryPath)
$isElfMagic = ($bytes.Length -ge 20) -and ($bytes[0] -eq 0x7F) -and ($bytes[1] -eq 0x45) -and ($bytes[2] -eq 0x4C) -and ($bytes[3] -eq 0x46)
$elfClass = $bytes[4]
$eType = [BitConverter]::ToUInt16($bytes, 16)
$eMachine = [BitConverter]::ToUInt16($bytes, 18)
$sha256 = (Get-FileHash -Path $binaryPath -Algorithm SHA256).Hash

Write-Host ""
Write-Host "--- Binary Verification ---" -ForegroundColor Yellow
Write-Host "  Path        : $binaryPath"
Write-Host "  Size        : $($item.Length) bytes"
Write-Host "  ELF Magic   : $(($bytes[0..3] | ForEach-Object { $_.ToString('X2') }) -join ' ')"
Write-Host "  ELF Class   : $elfClass (2 = ELF64)"
Write-Host "  ELF Type    : $eType (2 = Executable)"
Write-Host "  ELF Machine : $eMachine (0x$($eMachine.ToString('X2')) = RISC-V)"
Write-Host "  SHA-256     : $sha256"
Write-Host ""

if (-not $isElfMagic -or $elfClass -ne 2 -or $eType -ne 2 -or $eMachine -ne 243) {
    Write-Host "[FAIL] Binary is not a valid 64-bit RISC-V ELF executable." -ForegroundColor Red
    exit 1
}

Write-Host "[OK]   Verified valid 64-bit RISC-V ELF executable." -ForegroundColor Green
exit 0
