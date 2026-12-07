function Ensure-CargoPath {
    $cargoBin = Join-Path $HOME ".cargo\bin"
    if ((Test-Path $cargoBin) -and ($env:Path -notlike "*$cargoBin*")) {
        $env:Path = "$cargoBin;$env:Path"
    }
}

function Invoke-CounterDebugger {
    param(
        [Parameter(Mandatory = $true)][string]$FixturePath,
        [Parameter(Mandatory = $true)][string]$ScriptTarget,
        [Parameter(Mandatory = $true)][int]$ExpectedExit
    )

    if (-not (Test-Path $FixturePath)) {
        return [PSCustomObject]@{
            Passed       = $false
            ActualExit   = $null
            DebuggerExit = -1
            Cycles       = "N/A"
            GroupIn      = "N/A"
            GroupOut     = "N/A"
            PrevVal      = "N/A"
            NewVal       = "N/A"
            ExpectedVal  = "N/A"
            Reason       = "Missing fixture"
            RawLines     = @("Fixture not found: $FixturePath")
        }
    }

    $raw = & ckb-debugger --tx-file $FixturePath --script $ScriptTarget 2>&1
    $dbgExit = $LASTEXITCODE
    $joined = ($raw | Out-String)

    $actualExit = $null
    if ($joined -match "Run result:\s*(-?\d+)\b") { $actualExit = [int]$Matches[1] }

    $cycles = "N/A"
    if ($joined -match "All cycles:\s*([^\r\n]+)") { $cycles = $Matches[1].Trim() }

    $groupIn = "N/A"; $groupOut = "N/A"
    if ($joined -match "GroupInput:\s*(\d+),\s*GroupOutput:\s*(\d+)") {
        $groupIn = $Matches[1]; $groupOut = $Matches[2]
    }

    $prevVal = "N/A"
    if ($joined -match "Previous counter value:\s*(\d+)") { $prevVal = $Matches[1] }

    $newVal = "N/A"
    if ($joined -match "New counter value:\s*(\d+)") { $newVal = $Matches[1] }

    $expectedVal = "N/A"
    if ($joined -match "Expected next value:\s*(\d+)") { $expectedVal = $Matches[1] }

    $reason = "None"
    if ($joined -match "Failure reason:\s*([^\r\n]+)") { $reason = $Matches[1].Trim() }

    $validRun = ($null -ne $actualExit) -and ($joined -notmatch "invalid instruction")
    $passed = $validRun -and ($actualExit -eq $ExpectedExit)

    return [PSCustomObject]@{
        Passed       = $passed
        ActualExit   = $actualExit
        DebuggerExit = $dbgExit
        Cycles       = $cycles
        GroupIn      = $groupIn
        GroupOut     = $groupOut
        PrevVal      = $prevVal
        NewVal       = $newVal
        ExpectedVal  = $expectedVal
        Reason       = $reason
        RawLines     = $raw
    }
}
