$cargoBin = Join-Path $HOME ".cargo\bin"
if ((Test-Path $cargoBin) -and ($env:Path -notlike "*$cargoBin*")) {
    $env:Path = "$cargoBin;$env:Path"
}

$exerciseDir = Split-Path -Parent $PSScriptRoot
$projectDir = Join-Path $exerciseDir "script-basics"
$target = "riscv64imac-unknown-none-elf"
$binaryPath = Join-Path $projectDir "target\$target\release\script-basics"

Write-Host "================================================================" -ForegroundColor Cyan
Write-Host "  CKBuilder - Week 04 - Exercise 02: Build Verification" -ForegroundColor Cyan
Write-Host "================================================================" -ForegroundColor Cyan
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
    Write-Host "[FAIL] Cargo build failed (exit code $buildExit)." -ForegroundColor Red
    exit $buildExit
}
Write-Host "[OK]   Cargo build succeeded (exit code 0)." -ForegroundColor Green

if (-not (Test-Path $binaryPath)) {
    Write-Host "[FAIL] Binary not found: $binaryPath" -ForegroundColor Red
    exit 1
}

$item = Get-Item $binaryPath
$bytes = [System.IO.File]::ReadAllBytes($binaryPath)
$isElfMagic = ($bytes.Length -ge 20) -and ($bytes[0] -eq 0x7F) -and ($bytes[1] -eq 0x45) -and ($bytes[2] -eq 0x4C) -and ($bytes[3] -eq 0x46)
$elfClass = $bytes[4]
$eType = [BitConverter]::ToUInt16($bytes, 16)
$eMachine = [BitConverter]::ToUInt16($bytes, 18)
$sha256 = (Get-FileHash -Path $binaryPath -Algorithm SHA256).Hash

Write-Host ""
Write-Host "--- Compiled Binary Details ---" -ForegroundColor Yellow
Write-Host "  Path         : $binaryPath"
Write-Host "  Size         : $($item.Length) bytes"
Write-Host "  ELF Magic    : $(($bytes[0..3] | ForEach-Object { $_.ToString('X2') }) -join ' ')"
Write-Host "  ELF Format   : $(if ($elfClass -eq 2) { 'ELF64 (64-bit)' } else { "Class $elfClass" })"
Write-Host "  ELF Type     : $(if ($eType -eq 2) { 'ET_EXEC (Executable)' } else { "Type $eType" })"
Write-Host "  Architecture : $(if ($eMachine -eq 243) { 'RISC-V (0xF3 / 243)' } else { "Machine $eMachine" })"
Write-Host "  SHA-256      : $sha256"
Write-Host ""

if (-not $isElfMagic -or $elfClass -ne 2 -or $eType -ne 2 -or $eMachine -ne 243 -or $item.Length -le 0) {
    Write-Host "[FAIL] Compiled binary failed ELF64 RISC-V verification." -ForegroundColor Red
    exit 1
}

Write-Host "[OK]   Valid 64-bit RISC-V ELF executable verified." -ForegroundColor Green
exit 0
