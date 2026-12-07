$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$ExerciseRoot = Split-Path -Parent $ScriptDir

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

function Get-LockfilePackageVersion {
    param(
        [string]$LockPath,
        [string]$PackageName
    )
    if (-not (Test-Path $LockPath)) { return "not found" }
    $content = Get-Content $LockPath -Raw
    $pattern = 'name = "' + [regex]::Escape($PackageName) + '"\r?\nversion = "([^"]+)"'
    $m = [regex]::Match($content, $pattern)
    if ($m.Success) { return $m.Groups[1].Value }
    return "unknown"
}

function Invoke-CargoTestSuite {
    param(
        [string]$TestTarget,
        [string]$SuiteLabel
    )
    Initialize-ToolPath
    Push-Location $ExerciseRoot
    try {
        $args = @("test")
        if ($TestTarget) {
            $args += @("--test", $TestTarget)
        }
        $args += @("--", "--nocapture", "--test-threads=1")

        Write-Host "Command: cargo $($args -join ' ')" -ForegroundColor DarkGray
        $raw = & cargo @args 2>&1
        $exitCode = $LASTEXITCODE

        foreach ($line in $raw) {
            $s = "$line"
            if ($s -match '^\[TC\d+\]|^test tc\d+|^test result:|^running \d+ test|error\[|FAILED') {
                Write-Host $s
            }
        }

        if ($exitCode -ne 0) {
            Write-Host "[$SuiteLabel] FAILED (exit code: $exitCode)" -ForegroundColor Red
            exit $exitCode
        }
        Write-Host "[$SuiteLabel] ALL TESTS PASSED" -ForegroundColor Green
    }
    finally {
        Pop-Location
    }
}
