param(
    [string]$TxHash = "",
    [string]$SporeId = ""
)

$ErrorActionPreference = "Stop"
$CkbRpc = if ($env:CKB_RPC_URL) { $env:CKB_RPC_URL } else { "https://testnet.ckbapp.dev/" }
$ContractTx = "0x988de9a06916157bf0740e8c2de37947ab8c54647ddae5b8aa56dd21c5a84a40"

function Call-Ckb($method, $params) {
    $body = @{ jsonrpc = "2.0"; id = 1; method = $method; params = $params } | ConvertTo-Json -Depth 6 -Compress
    $res = Invoke-RestMethod -Uri $CkbRpc -Method Post -ContentType "application/json" -Body $body -TimeoutSec 8
    if ($res.error) { throw $res.error.message }
    return $res.result
}

Write-Host "CKB Testnet Read-Only Verification ($CkbRpc)" -ForegroundColor Cyan

$tipHex = Call-Ckb "get_tip_block_number" @()
Write-Host ("[OK] Testnet Tip Block: #{0}" -f [Convert]::ToInt64($tipHex, 16)) -ForegroundColor Green

$codeCell = Call-Ckb "get_live_cell" @(@{ tx_hash = $ContractTx; index = "0x0" }, $false)
Write-Host ("[OK] Reused Week 05 ticket-state Code Cell: status={0} | outpoint={1}:0x0" -f $codeCell.status, $ContractTx) -ForegroundColor Green

if ($TxHash) {
    $txRes = Call-Ckb "get_transaction" @($TxHash)
    $status = if ($txRes.tx_status) { $txRes.tx_status.status } else { "unknown" }
    Write-Host ("[TX] {0} -> status={1}" -f $TxHash, $status) -ForegroundColor Cyan
    if ($status -eq "committed") {
        $live0 = Call-Ckb "get_live_cell" @(@{ tx_hash = $TxHash; index = "0x0" }, $true)
        Write-Host ("[CELL 0] status={0} | lock_args={1}" -f $live0.status, $live0.cell.output.lock.args)
    }
}

if ($SporeId) {
    Write-Host "[NOTE] Spore ID provided: $SporeId (inspect via UI Tickets tab or Pudge Explorer)"
}

exit 0
