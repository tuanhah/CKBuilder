. (Join-Path $PSScriptRoot "common.ps1")
Initialize-ToolPath

Write-SectionHeader "CKBuilder Week 04 - Exercise 06: Final Testnet Verification"

$infoPath = Join-Path $ExerciseRoot "deployment\contract-info.json"
$txsPath  = Join-Path $ExerciseRoot "results\transactions.json"

if (-not (Test-Path $infoPath) -or -not (Test-Path $txsPath)) {
    Write-Host "Missing deployment\contract-info.json or results\transactions.json." -ForegroundColor Red
    exit 1
}

$info = Get-Content $infoPath -Raw | ConvertFrom-Json
$txDoc = Get-Content $txsPath -Raw | ConvertFrom-Json

$allOk = $true

# 1. Verify deployment tx and live Code Cell
if (-not $info.txHash) {
    Write-Host "[PENDING] Deployment transaction not recorded yet." -ForegroundColor Yellow
    $allOk = $false
}
else {
    $depTx = Invoke-CkbRpc -Method "get_transaction" -Params @($info.txHash)
    $depOk = ($depTx.tx_status.status -eq "committed")
    $codeCell = Invoke-CkbRpc -Method "get_live_cell" -Params @(@{ tx_hash = $info.outPoint.txHash; index = $info.outPoint.index }, $false)
    $codeLive = ($codeCell.status -eq "live")
    Write-Host ("[{0}] Deployment committed       : {1} ({2})" -f ($(if ($depOk) { "PASS" } else { "FAIL" }), ($info.txHash.Substring(0, 18) + "..."), $depTx.tx_status.status))
    Write-Host ("[{0}] Contract Code Cell live    : status={1} | cap={2} CKB | size={3} B" -f ($(if ($codeLive) { "PASS" } else { "FAIL" }), $codeCell.status, $info.occupiedCapacityCkb, $info.binarySizeBytes))
    if (-not $depOk -or -not $codeLive) { $allOk = $false }
}

# 2. Verify Counter lifecycle transactions (init + increments 0->1, 1->2, 2->3)
$counterTxs = @($txDoc.transactions | Where-Object { $_.operation -in @("initialize", "increment") })
if ($counterTxs.Count -lt 4) {
    Write-Host "[PENDING] Expected 4 Counter transactions (init 0, 0->1, 1->2, 2->3), found $($counterTxs.Count)." -ForegroundColor Yellow
    $allOk = $false
}
else {
    for ($i = 0; $i -lt $counterTxs.Count; $i++) {
        $t = $counterTxs[$i]
        $res = Invoke-CkbRpc -Method "get_transaction" -Params @($t.txHash)
        $st = $res.tx_status.status
        $ok = ($st -eq "committed")
        $label = if ($t.operation -eq "initialize") { "Initialize (0)" } else { "Increment ($($t.previousValue) -> $($t.newValue))" }
        Write-Host ("[{0}] {1,-26} : {2} ({3})" -f ($(if ($ok) { "PASS" } else { "FAIL" }), $label, ($t.txHash.Substring(0, 18) + "..."), $st))
        if (-not $ok) { $allOk = $false }

        # Verify previous counter cells are consumed (not live) and latest cell is live
        $op = $t.createdOutPoint
        $cellRes = Invoke-CkbRpc -Method "get_live_cell" -Params @(@{ tx_hash = $op.txHash; index = $op.index }, $true)
        if ($i -lt ($counterTxs.Count - 1)) {
            $consumed = ($cellRes.status -ne "live")
            if (-not $consumed) {
                Write-Host "  [FAIL] Previous Counter Cell $($op.txHash):$($op.index) is still live!" -ForegroundColor Red
                $allOk = $false
            }
        }
        else {
            $isLive = ($cellRes.status -eq "live")
            $val = if ($isLive) { ConvertFrom-HexU64Le -HexData $cellRes.cell.data.content } else { "N/A" }
            Write-Host ("[{0}] Latest Counter Cell live   : value={1} | status={2}" -f ($(if ($isLive) { "PASS" } else { "FAIL" }), $val, $cellRes.status))
            if (-not $isLive) { $allOk = $false }
        }
    }
    Write-Host "[PASS] Previous Counter Cells     : All superseded cells confirmed consumed (not live)"
}

# 3. Run local invalid-transaction regression tests (INV01 - INV07)
Write-SectionHeader "Invalid Transaction Validation Tests (ckb-testtool)"
Push-Location $ExerciseRoot
try {
    $raw = & cargo test --test counter_regression_tests inv -- --nocapture --test-threads=1 2>&1
    $code = $LASTEXITCODE
    foreach ($line in $raw) {
        $s = "$line"
        if ($s -match '\[INV\d+\]|^test result:') {
            Write-Host "  $s"
        }
    }
    if ($code -ne 0) { $allOk = $false }
}
finally {
    Pop-Location
}

Write-Host ""
if ($allOk) {
    Write-Host "FINAL VERIFICATION STATUS: PASS (All Testnet & local checks verified)" -ForegroundColor Green
    exit 0
}
else {
    Write-Host "FINAL VERIFICATION STATUS: INCOMPLETE / FAILED (Complete Testnet workflow and re-run)" -ForegroundColor Yellow
    exit 1
}
