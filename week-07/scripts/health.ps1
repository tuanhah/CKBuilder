$ErrorActionPreference = "Continue"
$Week07Root = Split-Path -Parent $PSScriptRoot
$DbPath = Join-Path $Week07Root ".data\fiber_event_pass.db"
$CkbRpc = if ($env:CKB_RPC_URL) { $env:CKB_RPC_URL } else { "https://testnet.ckbapp.dev/" }

function Call-JsonRpc($url, $method, $params) {
    $body = @{ jsonrpc = "2.0"; id = 1; method = $method; params = $params } | ConvertTo-Json -Depth 6 -Compress
    $res = Invoke-RestMethod -Uri $url -Method Post -ContentType "application/json" -Body $body -TimeoutSec 6
    if ($res.error) { throw $res.error.message }
    return $res.result
}

function Format-CkbFromHex($hex) {
    if (-not $hex -or $hex -eq "0x0") { return "0" }
    $val = [System.Numerics.BigInteger]::Parse("0" + $hex.Substring(2), [System.Globalization.NumberStyles]::HexNumber)
    $whole = $val / 100000000
    $rem = $val % 100000000
    if ($rem -eq 0) { return "$whole" }
    $frac = $rem.ToString().PadLeft(8, "0").TrimEnd("0")
    return "$whole.$frac"
}

Write-Host "Fiber Event Pass (Week 07) - Environment & Service Health" -ForegroundColor Cyan
Write-Host ("Node: {0} | pnpm: {1} | Rust: {2}" -f (node -v), (pnpm -v), (rustc --version))
Write-Host ("SQLite DB: {0} ({1})" -f $DbPath, $(if (Test-Path $DbPath) { "EXISTS" } else { "NOT INITIALIZED - run pnpm run setup" }))

$allOk = $true

# 1. CKB Testnet RPC
try {
    $tipHex = Call-JsonRpc $CkbRpc "get_tip_block_number" @()
    $tipNum = [Convert]::ToInt64($tipHex, 16)
    Write-Host ("[CKB Testnet] ONLINE | RPC={0} | Tip=#{1}" -f $CkbRpc, $tipNum) -ForegroundColor Green
} catch {
    Write-Host ("[CKB Testnet] UNREACHABLE ({0}): {1}" -f $CkbRpc, $_.Exception.Message) -ForegroundColor Red
    $allOk = $false
}

# 2. Fiber Nodes (Alice / Bob / Charlie)
$nodes = @(
    @{ Name = "alice";   Role = "payer";    Url = if ($env:FIBER_ALICE_RPC)   { $env:FIBER_ALICE_RPC }   else { "http://127.0.0.1:8227" } },
    @{ Name = "bob";     Role = "router";   Url = if ($env:FIBER_BOB_RPC)     { $env:FIBER_BOB_RPC }     else { "http://127.0.0.1:8237" } },
    @{ Name = "charlie"; Role = "receiver"; Url = if ($env:FIBER_CHARLIE_RPC) { $env:FIBER_CHARLIE_RPC } else { "http://127.0.0.1:8247" } }
)

foreach ($n in $nodes) {
    try {
        $info = Call-JsonRpc $n.Url "node_info" @()
        $peers = Call-JsonRpc $n.Url "list_peers" @()
        $chans = Call-JsonRpc $n.Url "list_channels" @(@{ include_closed = $false })
        $ready = @($chans.channels | Where-Object { $_.state.state_name -eq "ChannelReady" -or $_.state.state_name -eq "CHANNEL_READY" })
        [System.Numerics.BigInteger]$outSum = 0
        foreach ($c in $ready) {
            $outSum += [System.Numerics.BigInteger]::Parse("0" + $c.local_balance.Substring(2), [System.Globalization.NumberStyles]::HexNumber)
        }
        $outHex = "0x" + $outSum.ToString("x")
        $outCkb = Format-CkbFromHex $outHex
        $pk = if ($info.pubkey) { $info.pubkey.Substring(0, 14) } else { "unknown" }
        Write-Host ("[Fiber {0,-7}] ONLINE | role={1,-8} | v{2} | pubkey={3}... | peers={4} | ready={5}/{6} | outbound={7} CKB" -f `
            $n.Name, $n.Role, $info.version, $pk, $peers.peers.Count, $ready.Count, $chans.channels.Count, $outCkb) -ForegroundColor Green
    } catch {
        Write-Host ("[Fiber {0,-7}] OFFLINE ({1})" -f $n.Name, $n.Url) -ForegroundColor Red
        $allOk = $false
    }
}

# 3. Week 07 Backend check (optional if not started yet)
try {
    $be = Invoke-RestMethod -Uri "http://127.0.0.1:3007/api/health" -TimeoutSec 3
    Write-Host ("[Backend    ] ONLINE | http://127.0.0.1:3007 | db={0} | multiHopReady={1}" -f $be.database.ok, $be.fiber.multiHopReady) -ForegroundColor Green
} catch {
    Write-Host "[Backend    ] NOT RUNNING YET (start with: pnpm run dev)" -ForegroundColor Yellow
}

if (-not $allOk) { exit 1 }
exit 0
