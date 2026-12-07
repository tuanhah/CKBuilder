. (Join-Path $PSScriptRoot "common.ps1")

Write-SectionHeader "Suite 1: Hash Lock Tests (TC01 - TC07)"
Invoke-CargoTestSuite -TestTarget "hash_lock_tests" -SuiteLabel "Hash Lock Suite (7 tests)"
exit 0
