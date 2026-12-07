. (Join-Path $PSScriptRoot "common.ps1")

Write-SectionHeader "CKBuilder Week 04 - Exercise 06: Contract Deployment Verification"

$infoPath = Join-Path $ExerciseRoot "deployment\contract-info.json"
if (-not (Test-Path $infoPath)) {
    Write-Host "Missing deployment metadata file: $infoPath" -ForegroundColor Red
    exit 1
}

$info = Get-Content $infoPath -Raw | ConvertFrom-Json
if (-not $info.txHash) {
    Write-Host "Deployment Status : NOT DEPLOYED YET" -ForegroundColor Yellow
    Write-Host "Code Hash (local) : $($info.codeHash)"
    Write-Host "Binary Size       : $($info.binarySizeBytes) bytes"
    Write-Host ""
    Write-Host "Deploy the contract to CKB Testnet via the Counter Playground UI (UTXO Global)" -ForegroundColor Yellow
    Write-Host "or via 'pnpm --dir frontend run deploy:contract', then save deployment\contract-info.json." -ForegroundColor Yellow
    exit 1
}

$txRes = Invoke-CkbRpc -Method "get_transaction" -Params @($info.txHash)
$txStatus = $txRes.tx_status.status
$liveRes = Invoke-CkbRpc -Method "get_live_cell" -Params @(@{ tx_hash = $info.outPoint.txHash; index = $info.outPoint.index }, $true)
$cellStatus = $liveRes.status

$capCkb = "N/A"
if ($cellStatus -eq "live" -and $liveRes.cell.output.capacity) {
    $capShannons = [Convert]::ToUInt64($liveRes.cell.output.capacity, 16)
    $capCkb = "{0:N2} CKB" -f ($capShannons / 100000000.0)
}

Write-Host "Network           : $($info.network)"
Write-Host "Deployment Tx     : $($info.txHash)"
Write-Host "Tx Status (RPC)   : $txStatus"
Write-Host "Code Cell OutPoint: $($info.outPoint.txHash):$($info.outPoint.index)"
Write-Host "Code Hash         : $($info.codeHash)"
Write-Host "Hash Type         : $($info.hashType)"
Write-Host "Binary Size       : $($info.binarySizeBytes) bytes"
Write-Host "Code Cell Status  : $cellStatus"
Write-Host "Cell Capacity     : $capCkb"

if ($txStatus -ne "committed" -or $cellStatus -ne "live") {
    Write-Host ""
    Write-Host "Deployment RPC verification FAILED." -ForegroundColor Red
    exit 1
}

Write-Host ""
Write-Host "Deployment verified on CKB Testnet RPC: COMMITTED & LIVE." -ForegroundColor Green
exit 0
