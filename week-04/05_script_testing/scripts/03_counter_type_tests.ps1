. (Join-Path $PSScriptRoot "common.ps1")

Write-SectionHeader "Suite 2: Counter Type Tests (TC08 - TC17)"
Invoke-CargoTestSuite -TestTarget "counter_type_tests" -SuiteLabel "Counter Type Suite (10 tests)"
exit 0
