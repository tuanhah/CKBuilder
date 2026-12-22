$nodes = @(
    @{ Name = "Alice";   Url = "http://127.0.0.1:8227" },
    @{ Name = "Bob";     Url = "http://127.0.0.1:8237" },
    @{ Name = "Charlie"; Url = "http://127.0.0.1:8247" }
)

function Call-Rpc($url, $method, $params) {
    $body = @{ jsonrpc = "2.0"; id = 1; method = $method; params = $params } | ConvertTo-Json -Depth 6 -Compress
    $res = Invoke-RestMethod -Uri $url -Method Post -ContentType "application/json" -Body $body -TimeoutSec 5
    if ($res.error) { throw $res.error.message }
    return $res.result
}

$allUp = $true
foreach ($n in $nodes) {
    try {
        $info = Call-Rpc $n.Url "node_info" @()
        $peers = Call-Rpc $n.Url "list_peers" @()
        $chans = Call-Rpc $n.Url "list_channels" @(@{ include_closed = $false })
        $ready = @($chans.channels | Where-Object { $_.state.state_name -eq "ChannelReady" -or $_.state.state_name -eq "CHANNEL_READY" }).Count
        $pk = if ($info.pubkey) { $info.pubkey.Substring(0, 14) } else { "unknown" }
        Write-Host ("[{0,-7}] ONLINE | {1} | pubkey={2}... | peers={3} | channels={4} (ready={5})" -f `
            $n.Name, $info.version, $pk, $peers.peers.Count, $chans.channels.Count, $ready) -ForegroundColor Green
    }
    catch {
        Write-Host ("[{0,-7}] OFFLINE ({1})" -f $n.Name, $n.Url) -ForegroundColor Red
        $allUp = $false
    }
}

if (-not $allUp) { exit 1 }
exit 0
