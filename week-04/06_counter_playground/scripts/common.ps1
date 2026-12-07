$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$ExerciseRoot = Split-Path -Parent $ScriptDir
$TestnetRpcUrl = "https://testnet.ckb.dev/"

function Initialize-ToolPath {
    $cargoBin = Join-Path $env:USERPROFILE ".cargo\bin"
    if ((Test-Path $cargoBin) -and ($env:Path -notlike "*$cargoBin*")) {
        $env:Path = "$cargoBin;$env:Path"
    }
    $w64Bin = "C:\w64devkit\bin"
    if ((Test-Path $w64Bin) -and ($env:Path -notlike "*$w64Bin*")) {
        $env:Path = "$w64Bin;$env:Path"
    }
}

function Write-SectionHeader {
    param([string]$Title)
    Write-Host ""
    Write-Host "============================================================" -ForegroundColor Cyan
    Write-Host " $Title" -ForegroundColor Cyan
    Write-Host "============================================================" -ForegroundColor Cyan
}

function Invoke-CkbRpc {
    param(
        [string]$Method,
        [array]$Params = @()
    )
    $body = @{
        id      = 1
        jsonrpc = "2.0"
        method  = $Method
        params  = $Params
    } | ConvertTo-Json -Depth 10 -Compress

    $res = Invoke-RestMethod -Uri $TestnetRpcUrl -Method Post -ContentType "application/json" -Body $body -TimeoutSec 20
    if ($res.error) {
        throw "RPC error ($Method): $($res.error.message)"
    }
    return $res.result
}

function ConvertFrom-HexU64Le {
    param([string]$HexData)
    $clean = $HexData -replace '^0x', ''
    if ($clean.Length -ne 16) {
        throw "Expected 8-byte (16 hex char) counter data, got $($clean.Length / 2) bytes."
    }
    $bytes = New-Object byte[] 8
    for ($i = 0; $i -lt 8; $i++) {
        $bytes[$i] = [Convert]::ToByte($clean.Substring($i * 2, 2), 16)
    }
    return [BitConverter]::ToUInt64($bytes, 0)
}
