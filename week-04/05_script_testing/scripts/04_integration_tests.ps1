. (Join-Path $PSScriptRoot "common.ps1")

Write-SectionHeader "Suite 3: Combined Integration Tests (TC18 - TC20)"
Invoke-CargoTestSuite -TestTarget "integration_tests" -SuiteLabel "Combined Integration Suite (3 tests)"
exit 0
