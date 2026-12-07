# CKBuilder — Week 4 Learning Report

- **Programme:** Community Keeps Building — Builder Track
- **Date:** 7 December 2026
- **Environment:** Windows 11, PowerShell, local CKB-VM (`ckb-debugger`, `ckb-testtool`), and CKB Testnet (Pudge)
- **Working directory:** `week-04/`

---

## 1. Overview

In Weeks 1–3, I worked on the CKB Cell Model, CCC transaction building, wallet integration, and Fiber payment channels. In Week 4, I focused on writing and testing CKB Scripts in Rust.

This week, I started with the Rust development environment and gradually moved on to writing custom Lock and Type Scripts. After testing both scripts locally, I built a small counter dApp and deployed the contract to CKB Testnet.

---

## 2. Development Environment

| Tool | Version / Configuration |
| --- | --- |
| Git | `2.53.0.windows.2` |
| Node.js | `v24.14.1` |
| pnpm | `11.5.1` |
| Rust / Cargo | `1.100.0` |
| Rustup | `1.29.3` |
| OffCKB | `0.4.13` |
| `ckb-debugger` | `1.1.1` |
| `ckb-testtool` | `1.1.1` |
| GCC (w64devkit, for `ckb-vm` asm) | `16.2.0` |
| Host toolchain | `stable-x86_64-pc-windows-msvc` |
| Contract target | `riscv64imac-unknown-none-elf` |
| CCC React connector | `@ckb-ccc/connector-react 2.3.1` |
| Testnet RPC | `https://testnet.ckb.dev/` |
| Wallet | UTXO Global Wallet (Testnet) |

All contracts were compiled to `riscv64imac-unknown-none-elf`, while integration tests ran on Windows. Exercises 1–5 used local mock transactions and `ckb-testtool`; Exercise 6 used real CKB Testnet transactions.

---

## 3. Exercise 1 — Rust & CKB Script Environment

I built a minimal `hello-ckb` script using `ckb-std 1.1.0`, `#![no_std]`, `#![no_main]`, `entry!(main)`, and `default_alloc!()` to confirm that the compiled RISC-V binary runs in `ckb-debugger`.

```powershell
cargo build --release --target riscv64imac-unknown-none-elf
```

| Check | Result |
| --- | --- |
| Required tools | 8/8 available |
| RISC-V target | Installed (`riscv64imac-unknown-none-elf`) |
| Build exit code | `0` |
| Binary size | `19,424` bytes (`18.97 KiB`) |
| Binary format | ELF64 RISC-V |
| Script exit code | `0` |
| Execution cycles | `14,913` |

`ckb-debugger` printed `Hello CKB from Rust! (CKBuilder Week 04 - Exercise 01)` and returned `0`.

- **Folder:** [01_rust_environment](./01_rust_environment/)
- **Screenshots (5):**
  [01_environment_check.png](./01_rust_environment/screenshots/01_environment_check.png) ·
  [02_riscv_target_setup.png](./01_rust_environment/screenshots/02_riscv_target_setup.png) ·
  [03_rust_project_setup.png](./01_rust_environment/screenshots/03_rust_project_setup.png) ·
  [04_script_build_success.png](./01_rust_environment/screenshots/04_script_build_success.png) ·
  [05_debugger_verification.png](./01_rust_environment/screenshots/05_debugger_verification.png)

![Exercise 1 Debugger Verification](./01_rust_environment/screenshots/05_debugger_verification.png)

---

## 4. Exercise 2 — CKB Script Basics

I wrote `script-basics`, a Lock Script that reads its own `args`, checks that the length is 4 bytes, decodes a little-endian `u32`, and accepts only `2026` (`0xea070000`).

- **Binary size:** `37,560` bytes (`36.68 KiB`)

| Test Case | Arguments | Expected / Actual Code | Cycles | Result |
| --- | --- | --- | ---: | --- |
| Valid `2026` | `0xea070000` | `0 / 0` | 30,463 | PASS |
| Invalid `2025` | `0xe9070000` | `6 / 6` | 31,020 | PASS |
| Two-byte args | `0xea07` | `5 / 5` | 27,486 | PASS |
| Empty args | `0x` | `5 / 5` | 25,931 | PASS |

While testing invalid arguments, I noticed that `ckb-debugger` returned process exit code `254`, while the actual script error code was shown in `Run result`. I used the script error code to verify the negative test cases.

- **Folder:** [02_script_basics](./02_script_basics/)
- **Screenshots (5):**
  [01_script_source.png](./02_script_basics/screenshots/01_script_source.png) ·
  [02_build_verification.png](./02_script_basics/screenshots/02_build_verification.png) ·
  [03_valid_arguments.png](./02_script_basics/screenshots/03_valid_arguments.png) ·
  [04_invalid_arguments.png](./02_script_basics/screenshots/04_invalid_arguments.png) ·
  [05_final_verification.png](./02_script_basics/screenshots/05_final_verification.png)

![Exercise 2 Final Verification](./02_script_basics/screenshots/05_final_verification.png)

---

## 5. Exercise 3 — Custom Lock Script (Hash Lock)

I built `hash-lock` to practice reading witness data in a Lock Script. The script expects a 32-byte Blake2b-256 hash in `script.args`, reads the preimage from `WitnessArgs.lock` at `Source::GroupInput`, hashes it with CKB personalization (`ckb-default-hash`), and compares the result.

- **Binary size:** `50,048` bytes (`48.88 KiB`)
- **Test preimage:** `CKBuilder-Week04-HashLock` (25 bytes)
- **Expected hash:** `0x8495ffac9aacdacbffad01e83a67bddee2cb46e13c6c7cb6688fa83140feb6ab`

| Test Case | Expected / Actual Code | Cycles | Result |
| --- | --- | ---: | --- |
| Valid preimage | `0 / 0` | 95,866 | PASS |
| Wrong preimage | `9 / 9` | 97,960 | PASS |
| Missing witness | `6 / 6` | 57,497 | PASS |
| Empty preimage | `7 / 7` | 65,024 | PASS |
| Invalid args length (16B) | `5 / 5` | 29,728 | PASS |
| Malformed witness | `8 / 8` | 58,438 | PASS |
| Two inputs in same lock group | `0 / 0` | 95,866 | PASS |

The multi-input test confirmed that CKB groups inputs with the same Lock Script hash and runs the script once for the group using the first witness (`95,866` cycles, identical to the single-input case). Because a revealed preimage becomes public on-chain, this script is strictly for learning and not for securing real funds.

- **Folder:** [03_custom_lock_script](./03_custom_lock_script/)
- **Screenshots (7):**
  [01_lock_script_source.png](./03_custom_lock_script/screenshots/01_lock_script_source.png) ·
  [02_build_verification.png](./03_custom_lock_script/screenshots/02_build_verification.png) ·
  [03_hash_witness_setup.png](./03_custom_lock_script/screenshots/03_hash_witness_setup.png) ·
  [04_valid_unlock.png](./03_custom_lock_script/screenshots/04_valid_unlock.png) ·
  [05_invalid_unlock.png](./03_custom_lock_script/screenshots/05_invalid_unlock.png) ·
  [06_script_group_verification.png](./03_custom_lock_script/screenshots/06_script_group_verification.png) ·
  [07_final_verification.png](./03_custom_lock_script/screenshots/07_final_verification.png)

![Exercise 3 Final Verification](./03_custom_lock_script/screenshots/07_final_verification.png)

---

## 6. Exercise 4 — Custom Type Script (Counter)

Next, I built `counter-type`, a Type Script that validates an 8-byte little-endian `u64` counter stored in Cell data. It counts only cells in its own type group (`Source::GroupInput` / `Source::GroupOutput`):

- **Initialization (`0 -> 1`):** output value must be `0`.
- **Update (`1 -> 1`):** output value must equal `old_value + 1` (using `checked_add(1)` to catch overflow).
- **Rejected:** destruction (`1 -> 0`), invalid cell counts, non-8-byte data, and `u64::MAX` overflow.

- **Binary size:** `25,336` bytes (`24.74 KiB`)

| Test Case | Expected / Actual Code | Cycles | Result |
| --- | --- | ---: | --- |
| Initialize at `0` | `0 / 0` | 28,533 | PASS |
| Update `10 -> 11` | `0 / 0` | 36,195 | PASS |
| Update `10 -> 12` | `6 / 6` | 37,005 | PASS |
| Decrement `10 -> 9` | `6 / 6` | 36,932 | PASS |
| Unchanged `10 -> 10` | `6 / 6` | 37,005 | PASS |
| Initialize at `5` | `7 / 7` | 28,802 | PASS |
| 4-byte output data | `5 / 5` | 31,077 | PASS |
| Destroy counter (`1 -> 0`) | `8 / 8` | 28,839 | PASS |
| Two counter outputs (`1 -> 2`) | `9 / 9` | 25,633 | PASS |
| Overflow `u64::MAX -> 0` | `10 / 10` | 34,889 | PASS |

After working with both scripts, I had a better understanding of their different roles. A Lock Script defines the conditions for spending a Cell, while a Type Script validates its data and state transitions.

- **Folder:** [04_custom_type_script](./04_custom_type_script/)
- **Screenshots (7):**
  [01_type_script_source.png](./04_custom_type_script/screenshots/01_type_script_source.png) ·
  [02_build_verification.png](./04_custom_type_script/screenshots/02_build_verification.png) ·
  [03_counter_initialization.png](./04_custom_type_script/screenshots/03_counter_initialization.png) ·
  [04_valid_counter_update.png](./04_custom_type_script/screenshots/04_valid_counter_update.png) ·
  [05_invalid_counter_updates.png](./04_custom_type_script/screenshots/05_invalid_counter_updates.png) ·
  [06_state_protection.png](./04_custom_type_script/screenshots/06_state_protection.png) ·
  [07_final_verification.png](./04_custom_type_script/screenshots/07_final_verification.png)

![Exercise 4 Final Verification](./04_custom_type_script/screenshots/07_final_verification.png)

---

## 7. Exercise 5 — Script Testing & Cycle Analysis

I wrote 20 Rust integration tests with `ckb-testtool 1.1.1` covering `hash-lock`, `counter-type`, and combined transactions where a single Cell uses both scripts together. On Windows, `ckb-vm v0.24.15` required `gcc.exe` for its assembly build step, which I resolved by installing portable `w64devkit` (`GCC 16.2.0`).

| Test Suite | Passed | Failed |
| --- | ---: | ---: |
| `hash_lock_tests` | 7 | 0 |
| `counter_type_tests` | 10 | 0 |
| `integration_tests` (combined) | 3 | 0 |
| **Total** | **20** | **0** |

### Combined Transaction Results (`ckb-testtool`)

| Test Case | Result | Total Tx Cycles |
| --- | --- | ---: |
| Valid Hash Lock + Counter `10 -> 11` | Accepted | 132,061 (`95,866 + 36,195`) |
| Wrong preimage + valid Counter `10 -> 11` | Rejected (`Inputs[0].Lock`, code `9`) | N/A |
| Valid Hash Lock + boundary `u64::MAX - 1 -> u64::MAX` | Accepted | 135,563 |

### Optimization Experiment (`counter-type-opt`)

I also built a separate variant (`counter-type-opt`) with `debug-assertions = false` in `[profile.release]` to strip `ckb_std::debug!()` logging while keeping all validation rules and error codes identical:

| Metric | Baseline (`counter-type`) | Optimized (`counter-type-opt`) | Reduction |
| --- | ---: | ---: | ---: |
| Binary size (bytes) | 25,336 | 8,560 | -66.21% |
| Init (`ckb-debugger` cycles) | 28,533 | 5,566 | -80.49% |
| Increment (`ckb-debugger` cycles) | 36,195 | 7,340 | -79.72% |
| 10-case average (`ckb-debugger`) | 32,491.0 | 6,594.1 | -79.70% |

*(In `ckb-testtool`, full transaction cycles for the baseline counter were `30,640` for init and `38,302` for increment, which include `2,107` cycles for the `ALWAYS_SUCCESS` Lock Script.)*

- **Folder:** [05_script_testing](./05_script_testing/)
- **Reports:** [test-results.json](./05_script_testing/results/test-results.json) · [cycle-analysis.csv](./05_script_testing/results/cycle-analysis.csv) · [cycle-analysis.md](./05_script_testing/results/cycle-analysis.md)
- **Screenshots (5):**
  [01_test_environment.png](./05_script_testing/screenshots/01_test_environment.png) ·
  [02_hash_lock_tests.png](./05_script_testing/screenshots/02_hash_lock_tests.png) ·
  [03_counter_type_tests.png](./05_script_testing/screenshots/03_counter_type_tests.png) ·
  [04_integration_tests.png](./05_script_testing/screenshots/04_integration_tests.png) ·
  [05_final_cycle_analysis.png](./05_script_testing/screenshots/05_final_cycle_analysis.png)

![Exercise 5 Final Cycle Analysis](./05_script_testing/screenshots/05_final_cycle_analysis.png)

---

## 8. Exercise 6 — On-chain Counter Playground (CKB Testnet)

I built a minimal React + TypeScript + Vite dApp using `@ckb-ccc/connector-react 2.3.1` to deploy `counter-type-opt` and run real counter transactions on CKB Testnet with UTXO Global Wallet. Before deploying, the optimized binary passed all 10 local `ckb-testtool` regression tests (3 positive + 7 invalid-transaction cases).

### Contract Deployment

| Field | Value |
| --- | --- |
| Contract variant | `counter-type-opt` (`debug-assertions = false`) |
| Binary size | `8,560` bytes (`8.36 KiB`) |
| File SHA-256 | `E29EC4F0FA25CC6E8FED6FF1ACFEAED99221D840427CE0097E9A08652C4A18CD` |
| CKB `code_hash` (Blake2b-256) | `0x65f75fb7601668cbb9df57084c8c4ce14893d9a02f36c1564da985c32821c546` |
| `hash_type` | `data2` |
| Deployment Tx | [`0x364d97a4...bb2299e7`](https://pudge.explorer.nervos.org/transaction/0x364d97a488fe2fa24698c8301dc7943f5f55116b7f0030725d190970bb2299e7) |
| Code Cell OutPoint | `0x364d97a488fe2fa24698c8301dc7943f5f55116b7f0030725d190970bb2299e7:0x0` |
| Code Cell Capacity | `8,621` CKB (`live`) |

### Committed Testnet Transactions (5/5)

- **Counter Script `args`:** `0x5a465398bc21c9363c041fd651d6bbd6`
- **Counter Cell capacity:** `118` CKB
- **Final on-chain data:** `0x0300000000000000` (value `3`)

| Step | Operation | Value | Transaction Hash | Status | Cell State |
| --- | --- | --- | --- | --- | --- |
| 1 | Deploy | Code Cell | [`0x364d97a488fe2fa24698c8301dc7943f5f55116b7f0030725d190970bb2299e7`](https://pudge.explorer.nervos.org/transaction/0x364d97a488fe2fa24698c8301dc7943f5f55116b7f0030725d190970bb2299e7) | Committed | **Live** |
| 2 | Initialize | `0` | [`0x848c5f07c5ec46b479a588582364305c1db42dc99adfd00ea2ce3be8d8a7de65`](https://pudge.explorer.nervos.org/transaction/0x848c5f07c5ec46b479a588582364305c1db42dc99adfd00ea2ce3be8d8a7de65) | Committed | Consumed |
| 3 | Increment | `0 -> 1` | [`0x6211ae1db885ad9e3c3fe9c2a740a0e6c0deb5939c45ceec20aecee9da191497`](https://pudge.explorer.nervos.org/transaction/0x6211ae1db885ad9e3c3fe9c2a740a0e6c0deb5939c45ceec20aecee9da191497) | Committed | Consumed |
| 4 | Increment | `1 -> 2` | [`0xace31d159ee8939afcad0e7d4d196a932de58c20388e7b51cde0e35e82f71163`](https://pudge.explorer.nervos.org/transaction/0xace31d159ee8939afcad0e7d4d196a932de58c20388e7b51cde0e35e82f71163) | Committed | Consumed |
| 5 | Increment | `2 -> 3` | [`0x7fc01f871a754d6e3bb41ccf462761d7ab5e4eaa51f79ab3ebe4007c8cdcf786`](https://pudge.explorer.nervos.org/transaction/0x7fc01f871a754d6e3bb41ccf462761d7ab5e4eaa51f79ab3ebe4007c8cdcf786) | Committed | **Live** |

### Final Verification (`06_final_verification.ps1`)

After syncing the on-chain metadata from CKB Testnet RPC into `deployment/contract-info.json` and `results/transactions.json`, `06_final_verification.ps1` passed all checks:

| Check | Result |
| --- | --- |
| Deployment & 4 counter transactions | `5/5` committed on Testnet RPC |
| Contract Code Cell | `live` (`8,621` CKB, `8,560` bytes) |
| Latest Counter Cell | `live`, value `3` (`118` CKB) |
| Previous 3 Counter Cells | All confirmed consumed (not live) |
| Invalid-tx tests (`ckb-testtool`) | `7/7` PASS (codes `7, 6, 6, 6, 5, 8, 10`) |
| Final status | **PASS** |

- **Folder:** [06_counter_playground](./06_counter_playground/)
- **Screenshots (5):**
  [01_environment_check.png](./06_counter_playground/screenshots/01_environment_check.png) ·
  [02_wallet_connection.png](./06_counter_playground/screenshots/02_wallet_connection.png) ·
  [03_counter_initialization.png](./06_counter_playground/screenshots/03_counter_initialization.png) ·
  [04_counter_increment.png](./06_counter_playground/screenshots/04_counter_increment.png) ·
  [05_final_verification.png](./06_counter_playground/screenshots/05_final_verification.png)

![Exercise 6 Counter Increment](./06_counter_playground/screenshots/04_counter_increment.png)

![Exercise 6 Final Verification](./06_counter_playground/screenshots/05_final_verification.png)

---

## 9. Week 4 Summary

| Exercise | Result | Screenshots |
| --- | --- | ---: |
| 01 — Rust Environment | Build + CKB-VM execution (`14,913` cycles) | 5 |
| 02 — Script Basics | `4/4` tests PASS | 5 |
| 03 — Hash Lock | `7/7` tests PASS | 7 |
| 04 — Counter Type | `10/10` tests PASS | 7 |
| 05 — Script Testing | `20/20` tests PASS + optimization (`-66.21%` size, `-80%` cycles) | 5 |
| 06 — Counter Playground | `10/10` regression tests + `5/5` committed Testnet txs | 5 |
| **Total** | **6/6 exercises completed** | **34** |

Before this week, most of my work with CKB was through the CCC SDK. Writing my own scripts and deploying a small counter contract helped me understand how transactions and Cell data are actually validated on CKB. Next, I want to learn Type ID (for globally unique cells), Molecule schemas, and token/NFT standards.

---

## 10. Plan for Week 5 — Advanced Scripts & Digital Assets

Next week I plan to explore Molecule serialization, sUDT/xUDT, Spore, and SSRI so I can build a small digital ticket prototype toward my Fiber Event Pass project.

| Exercise | Planned Work | Expected Output |
| --- | --- | --- |
| 01 — Molecule & Serialization | Define a ticket schema, encode/decode in Rust and TypeScript, test malformed payloads | Schema, round-trip tests |
| 02 — sUDT & xUDT Lifecycle | Issue and transfer a test token, test split/merge and unauthorized minting | Tx hashes, negative tests |
| 03 — Spore & Digital Tickets | Mint a small ticket on Testnet, inspect content and ownership, transfer it | Mint/transfer hashes, ownership check |
| 04 — Ticket Type Script | Study Type ID and enforce one-time check-in transitions | Rust contract, integration tests |
| 05 — SSRI & Asset Inspection | Read asset metadata via SSRI conventions vs. custom RPC helpers | Metadata outputs, notes |
| 06 — Digital Ticket Playground | Connect wallet, create/inspect ticket, run a check-in demo on Testnet | Working dApp, verified txs |

I will keep custom ticket state logic separate from standard Spore Cells unless compatibility is verified (since a Spore Cell already uses its own Type Script). For RGB++ and Nervos DAO/iCKB, I will review the protocol docs as background reading.

For next week, I would like to focus more on digital assets and explore how they could be used in my Fiber Event Pass project. If you have any suggestions on the learning plan or the choice of ticket standards, I would be happy to hear them.

Thank you for your time and guidance.
