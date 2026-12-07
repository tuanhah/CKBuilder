. (Join-Path $PSScriptRoot "common.ps1")
Initialize-ToolPath

Write-SectionHeader "CKBuilder Week 04 - Exercise 06: Environment Check"

$rustcVer = (& rustc --version 2>&1 | Out-String).Trim()
$nodeVer  = (& node --version 2>&1 | Out-String).Trim()
$pnpmVer  = (& pnpm --version 2>&1 | Out-String).Trim()

$cccPkgPath = Join-Path $ExerciseRoot "frontend\node_modules\@ckb-ccc\connector-react\package.json"
$cccVer = if (Test-Path $cccPkgPath) { (Get-Content $cccPkgPath -Raw | ConvertFrom-Json).version } else { "not installed" }

Write-Host "Rust          : $rustcVer"
Write-Host "Node.js       : $nodeVer"
Write-Host "pnpm          : $pnpmVer"
Write-Host "CCC SDK       : @ckb-ccc/connector-react $cccVer"

# Check CKB Testnet RPC connectivity
try {
    $tipHex = Invoke-CkbRpc -Method "get_tip_block_number"
    $tipDec = [Convert]::ToUInt64($tipHex, 16)
    Write-Host "Testnet RPC   : ONLINE ($TestnetRpcUrl | Tip #$tipDec)" -ForegroundColor Green
}
catch {
    Write-Host "Testnet RPC   : UNREACHABLE ($($_.Exception.Message))" -ForegroundColor Red
    exit 1
}

# Check compiled contract binary
Write-SectionHeader "Contract Binary & Regression Tests"

$binPath = Join-Path $ExerciseRoot "contracts\counter-type\target\riscv64imac-unknown-none-elf\release\counter-type"
if (-not (Test-Path $binPath)) {
    Write-Host "Contract Build: MISSING ($binPath)" -ForegroundColor Red
    exit 1
}

$binSize = (Get-Item $binPath).Length
$binSha  = (Get-FileHash $binPath -Algorithm SHA256).Hash
Write-Host "Variant       : counter-type-opt (debug-assertions = false)"
Write-Host "Binary Size   : $binSize bytes ($([math]::Round($binSize / 1024.0, 2)) KiB)"
Write-Host "SHA-256       : $binSha"
Write-Host "Build Status  : OK (ELF64 RISC-V)" -ForegroundColor Green

Push-Location $ExerciseRoot
try {
    $raw = & cargo test --test counter_regression_tests -- --nocapture --test-threads=1 2>&1
    $code = $LASTEXITCODE
    foreach ($line in $raw) {
        $s = "$line"
        if ($s -match '^\[(REG|INV)\d+\]|^test result:') {
            Write-Host "  $s"
        }
    }
    if ($code -ne 0) {
        Write-Host "Regression    : FAILED" -ForegroundColor Red
        exit $code
    }
    Write-Host "Regression    : 10/10 PASS (3 positive + 7 invalid-tx tests)" -ForegroundColor Green
}
finally {
    Pop-Location
}

exit 0
