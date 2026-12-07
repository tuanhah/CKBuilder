$cargoBin = Join-Path $HOME ".cargo\bin"
if ((Test-Path $cargoBin) -and ($env:Path -notlike "*$cargoBin*")) {
    $env:Path = "$cargoBin;$env:Path"
}

Write-Host "============================================================" -ForegroundColor Cyan
Write-Host "  CKBuilder - Week 04 - Exercise 01: Environment Check" -ForegroundColor Cyan
Write-Host "============================================================" -ForegroundColor Cyan
Write-Host ""

$tools = @(
    @{ Name = "Git";          Cmd = "git";          Args = @("--version") },
    @{ Name = "Node.js";      Cmd = "node";         Args = @("--version") },
    @{ Name = "pnpm";         Cmd = "pnpm";         Args = @("--version") },
    @{ Name = "Rust (rustc)"; Cmd = "rustc";        Args = @("--version") },
    @{ Name = "Cargo";        Cmd = "cargo";        Args = @("--version") },
    @{ Name = "Rustup";       Cmd = "rustup";       Args = @("--version") },
    @{ Name = "ckb-debugger"; Cmd = "ckb-debugger"; Args = @("--version") },
    @{ Name = "OffCKB";       Cmd = "offckb";       Args = @("--version") }
)

$failed = 0

foreach ($tool in $tools) {
    $cmdInfo = Get-Command $tool.Cmd -ErrorAction SilentlyContinue
    if (-not $cmdInfo) {
        Write-Host ("[FAIL] {0,-14} : Not found in PATH" -f $tool.Name) -ForegroundColor Red
        $failed++
        continue
    }

    $output = & $tool.Cmd @($tool.Args) 2>$null
    $exitCode = $LASTEXITCODE
    $firstLine = ($output | Where-Object { $_ -and "$($_)".Trim() -ne "" } | Select-Object -First 1)

    if ($exitCode -eq 0 -and $firstLine) {
        Write-Host ("[OK]   {0,-14} : {1}" -f $tool.Name, "$firstLine".Trim()) -ForegroundColor Green
    } else {
        Write-Host ("[FAIL] {0,-14} : Command exited with code {1}" -f $tool.Name, $exitCode) -ForegroundColor Red
        $failed++
    }
}

Write-Host ""
if ($failed -eq 0) {
    Write-Host "Summary: All $($tools.Count) required tools are installed and accessible." -ForegroundColor Green
    exit 0
} else {
    Write-Host "Summary: $failed of $($tools.Count) required tools failed verification." -ForegroundColor Red
    exit 1
}
