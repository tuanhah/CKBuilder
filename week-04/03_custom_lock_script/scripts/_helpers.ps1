function Ensure-CargoPath {
    $cargoBin = Join-Path $HOME ".cargo\bin"
    if ((Test-Path $cargoBin) -and ($env:Path -notlike "*$cargoBin*")) {
        $env:Path = "$cargoBin;$env:Path"
    }
}

function Invoke-CkbDebuggerCase {
    param(
        [Parameter(Mandatory = $true)][string]$FixturePath,
        [Parameter(Mandatory = $true)][int]$ExpectedExit
    )

    if (-not (Test-Path $FixturePath)) {
        return [PSCustomObject]@{
            Passed       = $false
            ActualExit   = $null
            DebuggerExit = -1
            Cycles       = "N/A"
            ExpectedHash = "N/A"
            ComputedHash = "N/A"
            Reason       = "Missing fixture"
            RawLines     = @("Fixture not found: $FixturePath")
        }
    }

    $raw = & ckb-debugger --tx-file $FixturePath --script input.0.lock 2>&1
    $dbgExit = $LASTEXITCODE
    $joined = ($raw | Out-String)

    $actualExit = $null
    if ($joined -match "Run result:\s*(-?\d+)\b") { $actualExit = [int]$Matches[1] }

    $cycles = "N/A"
    if ($joined -match "All cycles:\s*([^\r\n]+)") { $cycles = $Matches[1].Trim() }

    $expectedHash = "N/A"
    if ($joined -match "Expected hash:\s*(0x[0-9a-fA-F]+)") { $expectedHash = $Matches[1] }

    $computedHash = "N/A"
    if ($joined -match "Computed hash:\s*(0x[0-9a-fA-F]+)") { $computedHash = $Matches[1] }

    $reason = "None"
    if ($joined -match "Failure reason:\s*([^\r\n]+)") { $reason = $Matches[1].Trim() }

    $isValidRun = ($null -ne $actualExit) -and ($joined -notmatch "invalid instruction")
    $passed = $isValidRun -and ($actualExit -eq $ExpectedExit)

    return [PSCustomObject]@{
        Passed       = $passed
        ActualExit   = $actualExit
        DebuggerExit = $dbgExit
        Cycles       = $cycles
        ExpectedHash = $expectedHash
        ComputedHash = $computedHash
        Reason       = $reason
        RawLines     = $raw
    }
}
