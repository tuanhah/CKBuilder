# Cycle & Binary Size Analysis — Week 04 Exercise 05

This report records actual measured execution cycles and binary sizes from local RISC-V builds (`riscv64imac-unknown-none-elf`), `ckb-testtool v1.1.1`, and `ckb-debugger v1.1.1`.

> **Measurement Distinction:**
> - **Single-script cycles (`ckb-debugger`):** Measures only the targeted script group (Lock or Type) in isolation.
> - **Total transaction cycles (`ckb-testtool`):** Measures the entire transaction across all executed script groups (e.g., `ALWAYS_SUCCESS` Lock = `2,107` cycles + `counter-type` Type, or `hash-lock` Lock + `counter-type` Type). `Context::verify_tx` returns `Err` without a cycle count on rejected transactions, so failed `ckb-testtool` cases are reported as `N/A`.
> - **Historical vs. Fresh:** `hello-ckb` (Ex01) and `script-basics` (Ex02) figures are historical baselines from Exercises 01–02. All `hash-lock`, `counter-type`, `counter-type-opt`, and combined integration numbers are freshly measured in Exercise 05.

## 1. Binary Size Comparison (Week 04)

| Contract | Source | Size (bytes) | Size (KiB) | Notes |
| --- | --- | ---: | ---: | --- |
| `hello-ckb` | Exercise 01 (historical) | 19,424 | 18.97 | Minimal debug-log script |
| `script-basics` | Exercise 02 (historical) | 37,560 | 36.68 | Script args, syscalls, error codes |
| `hash-lock` | Exercise 03 / Exercise 05 fresh | 50,048 | 48.88 | Blake2b-256 + Molecule `WitnessArgs` (identical SHA-256) |
| `counter-type` | Exercise 04 / Exercise 05 fresh | 25,336 | 24.74 | State machine with `debug-assertions = true` (identical SHA-256) |
| `counter-type-opt` | Exercise 05 optimization | 8,560 | 8.36 | Same source with `debug-assertions = false` (**-66.21%**) |

## 2. All 20 Test Cases — Results & Cycles

| ID | Suite | Test Case | Expected Exit | Failing Script | `ckb-testtool` Tx Cycles | `ckb-debugger` Script Cycles | `counter-type-opt` Cycles | Status |
| --- | --- | --- | ---: | --- | ---: | ---: | ---: | --- |
| TC01 | `hash_lock_tests` | Valid preimage | 0 | — | 95,866 | 95,866 | — | PASS |
| TC02 | `hash_lock_tests` | Invalid preimage | 9 | `Inputs[0].Lock` | N/A | 97,960 | — | PASS |
| TC03 | `hash_lock_tests` | Missing witness | 6 | `Inputs[0].Lock` | N/A | 57,497 | — | PASS |
| TC04 | `hash_lock_tests` | Empty preimage | 7 | `Inputs[0].Lock` | N/A | 65,024 | — | PASS |
| TC05 | `hash_lock_tests` | Invalid args length (16B) | 5 | `Inputs[0].Lock` | N/A | 29,728 | — | PASS |
| TC06 | `hash_lock_tests` | Malformed witness | 8 | `Inputs[0].Lock` | N/A | 58,438 | — | PASS |
| TC07 | `hash_lock_tests` | Multiple inputs (same group) | 0 | — | 95,866 | 95,866 | — | PASS |
| TC08 | `counter_type_tests` | Valid initialization (`0`) | 0 | — | 30,640 | 28,533 | 5,566 | PASS |
| TC09 | `counter_type_tests` | Valid increment (`10 -> 11`) | 0 | — | 38,302 | 36,195 | 7,340 | PASS |
| TC10 | `counter_type_tests` | Invalid increment (`10 -> 12`) | 6 | `Inputs[0].Type` | N/A | 37,005 | 7,340 | PASS |
| TC11 | `counter_type_tests` | Counter decrement (`10 -> 9`) | 6 | `Inputs[0].Type` | N/A | 36,932 | 7,340 | PASS |
| TC12 | `counter_type_tests` | Unchanged value (`10 -> 10`) | 6 | `Inputs[0].Type` | N/A | 37,005 | 7,340 | PASS |
| TC13 | `counter_type_tests` | Invalid init (`5`) | 7 | `Outputs[0].Type` | N/A | 28,802 | 5,570 | PASS |
| TC14 | `counter_type_tests` | Invalid data length (4B) | 5 | `Outputs[0].Type` | N/A | 31,077 | 7,239 | PASS |
| TC15 | `counter_type_tests` | Counter destruction (`1 -> 0`) | 8 | `Inputs[0].Type` | N/A | 28,839 | 5,555 | PASS |
| TC16 | `counter_type_tests` | Multiple outputs (`1 -> 2`) | 9 | `Inputs[0].Type` | N/A | 25,633 | 5,316 | PASS |
| TC17 | `counter_type_tests` | Arithmetic overflow (`u64::MAX -> 0`) | 10 | `Inputs[0].Type` | N/A | 34,889 | 7,335 | PASS |
| TC18 | `integration_tests` | Combined Hash Lock + Counter (`10 -> 11`) | 0 | — | 132,061 | N/A | — | PASS |
| TC19 | `integration_tests` | Combined wrong preimage (`10 -> 11`) | 9 | `Inputs[0].Lock` | N/A | N/A | — | PASS |
| TC20 | `integration_tests` | Combined boundary (`u64::MAX - 1 -> u64::MAX`) | 0 | — | 135,563 | N/A | — | PASS |

## 3. Summary Statistics (Single-Script `ckb-debugger`)

| Contract | Cases | Min Cycles | Max Cycles | Average Cycles |
| --- | ---: | ---: | ---: | ---: |
| `hash-lock` (baseline) | 7 | 29,728 | 97,960 | 71,482.7 |
| `counter-type` (baseline) | 10 | 25,633 | 37,005 | 32,491.0 |
| `counter-type-opt` (`debug-assertions = false`) | 10 | 5,316 | 7,340 | 6,594.1 |

## 4. Key Observations

1. **Exact Cycle Additivity Across Script Groups:**
   - `TC08` (`30,640`) = `counter-type` (`28,533`) + `ALWAYS_SUCCESS` Lock (`2,107`).
   - `TC09` (`38,302`) = `counter-type` (`36,195`) + `ALWAYS_SUCCESS` Lock (`2,107`).
   - `TC18` (`132,061`) = `hash-lock` (`95,866`) + `counter-type` (`36,195`).
2. **Script Group Deduplication:**
   - `TC07` unlocks 2 input cells sharing the same `hash-lock` script in `95,866` cycles — identical to `TC01` (1 input cell), confirming CKB-VM runs each Lock Script group once per transaction.
3. **Why `hash-lock` Costs ~2.65x More Than `counter-type`:**
   - `hash-lock` executes Blake2b-256 hashing over the preimage and decodes Molecule `WitnessArgs`, whereas `counter-type` only reads 8-byte little-endian `u64` values via `load_cell_data`.
4. **Controlled Optimization Experiment (`counter-type-opt`):**
   - Setting `debug-assertions = false` in `contracts/counter-type-opt/Cargo.toml` strips `ckb_std::debug!()` logging (and its `core::fmt` / heap formatting overhead) while preserving all 10 validation rules and exact exit codes (`0, 0, 6, 6, 6, 7, 5, 8, 9, 10`).
   - **Binary size:** `25,336` bytes -> `8,560` bytes (**-66.21%**).
   - **Valid initialization:** `28,533` -> `5,566` cycles (**-80.49%**).
   - **Valid increment:** `36,195` -> `7,340` cycles (**-79.72%**).
   - **10-case average:** `32,491.0` -> `6,594.1` cycles (**-79.70%**).
   - Notice also that in `TC20` (`u64::MAX - 1 -> u64::MAX`), baseline `counter-type` used `3,502` more cycles than `TC18` (`135,563 - 132,061`) purely because formatting 20-digit `u64` numbers in `debug!()` takes more cycles than formatting 2-digit numbers (`10`, `11`).
