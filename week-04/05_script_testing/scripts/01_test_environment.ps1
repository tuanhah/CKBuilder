. (Join-Path $PSScriptRoot "common.ps1")
Initialize-ToolPath

Write-SectionHeader "CKBuilder Week 04 - Exercise 05: Test Environment Check"

$rustcVer = (& rustc --version 2>&1 | Out-String).Trim()
$cargoVer = (& cargo --version 2>&1 | Out-String).Trim()
$dbgVer   = (& ckb-debugger --version 2>&1 | Out-String).Trim()
$gccVer   = (& gcc --version 2>&1 | Select-Object -First 1)
$testtoolVer = Get-LockfilePackageVersion -LockPath (Join-Path $ExerciseRoot "Cargo.lock") -PackageName "ckb-testtool"
$targets  = (& rustup target list --installed 2>&1 | Out-String).Trim()

Write-Host "Rustc         : $rustcVer"
Write-Host "Cargo         : $cargoVer"
Write-Host "ckb-debugger  : $dbgVer"
Write-Host "ckb-testtool  : $testtoolVer (from Cargo.lock)"
Write-Host "GCC (asm)     : $gccVer"
Write-Host "Targets       : $($targets -replace '\r?\n', ', ')"

Write-SectionHeader "Compiled RISC-V Contract Binaries"

$bins = @(
    @{ Name = "hash-lock";        Rel = "contracts\hash-lock\target\riscv64imac-unknown-none-elf\release\hash-lock" },
    @{ Name = "counter-type";     Rel = "contracts\counter-type\target\riscv64imac-unknown-none-elf\release\counter-type" },
    @{ Name = "counter-type-opt"; Rel = "contracts\counter-type-opt\target\riscv64imac-unknown-none-elf\release\counter-type" }
)

$missing = $false
foreach ($b in $bins) {
    $full = Join-Path $ExerciseRoot $b.Rel
    if (Test-Path $full) {
        $len = (Get-Item $full).Length
        $kib = [math]::Round($len / 1024.0, 2)
        $sha = (Get-FileHash $full -Algorithm SHA256).Hash
        Write-Host ("{0,-18} | {1,7} bytes ({2,5} KiB) | SHA-256: {3}" -f $b.Name, $len, $kib, $sha.Substring(0, 16) + "...")
    }
    else {
        Write-Host ("{0,-18} | MISSING: {1}" -f $b.Name, $full) -ForegroundColor Red
        $missing = $true
    }
}

if ($missing) {
    exit 1
}

Write-Host ""
Write-Host "Environment and contract binaries verified successfully." -ForegroundColor Green
exit 0
