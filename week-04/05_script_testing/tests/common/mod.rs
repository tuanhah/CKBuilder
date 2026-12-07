#![allow(dead_code)]

use blake2b_ref::Blake2bBuilder;
use ckb_testtool::builtin::ALWAYS_SUCCESS;
use ckb_testtool::ckb_error::Error as CkbError;
use ckb_testtool::ckb_script::{ScriptError, TransactionScriptError};
use ckb_testtool::ckb_types::{
    bytes::Bytes,
    core::ScriptHashType,
    packed::{self, CellOutput, OutPoint, Script, WitnessArgs},
    prelude::*,
};
use ckb_testtool::context::Context;
use std::fs;
use std::path::PathBuf;

pub const MAX_CYCLES: u64 = 10_000_000;
pub const DEFAULT_CAPACITY: u64 = 200 * 100_000_000; // 200 CKB in shannons

pub const VALID_PREIMAGE: &[u8] = b"CKBuilder-Week04-HashLock";
pub const WRONG_PREIMAGE: &[u8] = b"Wrong-Preimage-Value";
pub const EXPECTED_PREIMAGE_HASH_HEX: &str =
    "8495ffac9aacdacbffad01e83a67bddee2cb46e13c6c7cb6688fa83140feb6ab";

pub const HASH_LOCK_REL_PATH: &str =
    "contracts/hash-lock/target/riscv64imac-unknown-none-elf/release/hash-lock";
pub const COUNTER_TYPE_REL_PATH: &str =
    "contracts/counter-type/target/riscv64imac-unknown-none-elf/release/counter-type";

pub fn load_contract_binary(rel_path: &str) -> Bytes {
    let full_path = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join(rel_path);
    let data = fs::read(&full_path).unwrap_or_else(|e| {
        panic!(
            "Failed to read contract binary at {}: {}",
            full_path.display(),
            e
        )
    });
    Bytes::from(data)
}

pub fn ckb_blake2b_256(data: &[u8]) -> [u8; 32] {
    let mut hasher = Blake2bBuilder::new(32)
        .personal(b"ckb-default-hash")
        .build();
    hasher.update(data);
    let mut out = [0u8; 32];
    hasher.finalize(&mut out);
    out
}

pub fn encode_u64_le(value: u64) -> Bytes {
    Bytes::from(value.to_le_bytes().to_vec())
}

pub fn build_witness_args_with_lock(lock_bytes: Option<&[u8]>) -> packed::Bytes {
    let lock_opt = lock_bytes.map(|b| Bytes::from(b.to_vec()));
    WitnessArgs::new_builder()
        .lock(lock_opt.pack())
        .build()
        .as_bytes()
        .pack()
}

pub fn deploy_always_success(context: &mut Context) -> OutPoint {
    context.deploy_cell(ALWAYS_SUCCESS.clone())
}

pub fn deploy_hash_lock(context: &mut Context) -> OutPoint {
    let bin = load_contract_binary(HASH_LOCK_REL_PATH);
    context.deploy_cell(bin)
}

pub fn deploy_counter_type(context: &mut Context) -> OutPoint {
    let bin = load_contract_binary(COUNTER_TYPE_REL_PATH);
    context.deploy_cell(bin)
}

pub fn build_script(context: &mut Context, out_point: &OutPoint, args: Bytes) -> Script {
    context
        .build_script_with_hash_type(out_point, ScriptHashType::Data2, args)
        .expect("build script")
}

pub fn create_cell(
    context: &mut Context,
    capacity: u64,
    lock: Script,
    type_opt: Option<Script>,
    data: Bytes,
) -> OutPoint {
    let output = CellOutput::new_builder()
        .capacity(capacity)
        .lock(lock)
        .type_(type_opt.pack())
        .build();
    context.create_cell(output, data)
}

pub fn assert_script_error(err: CkbError, expected_source: &str, expected_code: i8) {
    let root = err.root_cause();
    let tx_script_err = root
        .downcast_ref::<TransactionScriptError>()
        .unwrap_or_else(|| {
            panic!(
                "Expected TransactionScriptError, got different error: {:?}",
                err
            )
        });

    let actual_source = tx_script_err.originating_script().to_string();
    assert_eq!(
        actual_source, expected_source,
        "Unexpected failing script location. Full error: {:?}",
        tx_script_err
    );

    match tx_script_err.script_error() {
        ScriptError::ValidationFailure(_msg, actual_code) => {
            assert_eq!(
                *actual_code, expected_code,
                "Expected script exit code {}, got {}. Full error: {:?}",
                expected_code, actual_code, tx_script_err
            );
        }
        other => panic!(
            "Expected ScriptError::ValidationFailure(_, {}), got {:?}",
            expected_code, other
        ),
    }
}

#[allow(dead_code)]
pub fn input_lock_source(index: usize) -> String {
    format!("Inputs[{}].Lock", index)
}

#[allow(dead_code)]
pub fn input_type_source(index: usize) -> String {
    format!("Inputs[{}].Type", index)
}

#[allow(dead_code)]
pub fn output_type_source(index: usize) -> String {
    format!("Outputs[{}].Type", index)
}
