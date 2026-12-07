use ckb_testtool::builtin::ALWAYS_SUCCESS;
use ckb_testtool::ckb_error::Error as CkbError;
use ckb_testtool::ckb_script::{ScriptError, TransactionScriptError};
use ckb_testtool::ckb_types::{
    bytes::Bytes,
    core::{ScriptHashType, TransactionBuilder},
    packed::{CellInput, CellOutput, Script},
    prelude::*,
};
use ckb_testtool::context::Context;
use std::fs;
use std::path::PathBuf;

const MAX_CYCLES: u64 = 10_000_000;
const DEFAULT_CAPACITY: u64 = 200 * 100_000_000;
const COUNTER_BIN_REL: &str =
    "contracts/counter-type/target/riscv64imac-unknown-none-elf/release/counter-type";

fn load_counter_bin() -> Bytes {
    let path = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join(COUNTER_BIN_REL);
    Bytes::from(fs::read(&path).unwrap_or_else(|e| {
        panic!("Failed to read counter-type binary at {}: {}", path.display(), e)
    }))
}

fn encode_u64_le(v: u64) -> Bytes {
    Bytes::from(v.to_le_bytes().to_vec())
}

fn setup() -> (Context, Script, Script) {
    let mut context = Context::default();
    let lock_op = context.deploy_cell(ALWAYS_SUCCESS.clone());
    let type_op = context.deploy_cell(load_counter_bin());

    let lock = context
        .build_script_with_hash_type(&lock_op, ScriptHashType::Data2, Bytes::new())
        .expect("lock script");
    let counter_type = context
        .build_script_with_hash_type(
            &type_op,
            ScriptHashType::Data2,
            Bytes::from(b"ex06-counter".to_vec()),
        )
        .expect("counter type script");
    (context, lock, counter_type)
}

fn assert_script_error(err: CkbError, expected_source: &str, expected_code: i8) {
    let tx_err = err
        .root_cause()
        .downcast_ref::<TransactionScriptError>()
        .unwrap_or_else(|| panic!("Expected TransactionScriptError, got: {:?}", err));
    assert_eq!(
        tx_err.originating_script().to_string(),
        expected_source,
        "Unexpected failing script location: {:?}",
        tx_err
    );
    match tx_err.script_error() {
        ScriptError::ValidationFailure(_, code) => {
            assert_eq!(*code, expected_code, "Unexpected error code: {:?}", tx_err);
        }
        other => panic!("Expected ValidationFailure({}), got {:?}", expected_code, other),
    }
}

#[test]
fn reg01_valid_initialization_zero() {
    let (mut ctx, lock, counter_type) = setup();
    let funding = ctx.create_cell(
        CellOutput::new_builder()
            .capacity(DEFAULT_CAPACITY * 2)
            .lock(lock.clone())
            .build(),
        Bytes::new(),
    );
    let tx = TransactionBuilder::default()
        .input(CellInput::new_builder().previous_output(funding).build())
        .output(
            CellOutput::new_builder()
                .capacity(DEFAULT_CAPACITY)
                .lock(lock.clone())
                .type_(Some(counter_type).pack())
                .build(),
        )
        .output(
            CellOutput::new_builder()
                .capacity(DEFAULT_CAPACITY - 1_000)
                .lock(lock)
                .build(),
        )
        .output_data(encode_u64_le(0).pack())
        .output_data(Bytes::new().pack())
        .build();
    let tx = ctx.complete_tx(tx);
    let cycles = ctx.verify_tx(&tx, MAX_CYCLES).expect("valid init 0");
    println!("[REG01] valid_initialization (0) PASS | tx_cycles = {}", cycles);
}

#[test]
fn reg02_valid_increment_0_to_1() {
    let (mut ctx, lock, counter_type) = setup();
    let counter_in = ctx.create_cell(
        CellOutput::new_builder()
            .capacity(DEFAULT_CAPACITY)
            .lock(lock.clone())
            .type_(Some(counter_type.clone()).pack())
            .build(),
        encode_u64_le(0),
    );
    let tx = TransactionBuilder::default()
        .input(CellInput::new_builder().previous_output(counter_in).build())
        .output(
            CellOutput::new_builder()
                .capacity(DEFAULT_CAPACITY - 1_000)
                .lock(lock)
                .type_(Some(counter_type).pack())
                .build(),
        )
        .output_data(encode_u64_le(1).pack())
        .build();
    let tx = ctx.complete_tx(tx);
    let cycles = ctx.verify_tx(&tx, MAX_CYCLES).expect("valid increment 0 -> 1");
    println!("[REG02] valid_increment (0 -> 1) PASS | tx_cycles = {}", cycles);
}

#[test]
fn reg03_valid_boundary_max_minus_1_to_max() {
    let (mut ctx, lock, counter_type) = setup();
    let counter_in = ctx.create_cell(
        CellOutput::new_builder()
            .capacity(DEFAULT_CAPACITY)
            .lock(lock.clone())
            .type_(Some(counter_type.clone()).pack())
            .build(),
        encode_u64_le(u64::MAX - 1),
    );
    let tx = TransactionBuilder::default()
        .input(CellInput::new_builder().previous_output(counter_in).build())
        .output(
            CellOutput::new_builder()
                .capacity(DEFAULT_CAPACITY - 1_000)
                .lock(lock)
                .type_(Some(counter_type).pack())
                .build(),
        )
        .output_data(encode_u64_le(u64::MAX).pack())
        .build();
    let tx = ctx.complete_tx(tx);
    let cycles = ctx.verify_tx(&tx, MAX_CYCLES).expect("valid boundary MAX-1 -> MAX");
    println!("[REG03] valid_boundary (u64::MAX-1 -> u64::MAX) PASS | tx_cycles = {}", cycles);
}

#[test]
fn inv01_invalid_initialization_non_zero() {
    let (mut ctx, lock, counter_type) = setup();
    let funding = ctx.create_cell(
        CellOutput::new_builder()
            .capacity(DEFAULT_CAPACITY)
            .lock(lock.clone())
            .build(),
        Bytes::new(),
    );
    let tx = TransactionBuilder::default()
        .input(CellInput::new_builder().previous_output(funding).build())
        .output(
            CellOutput::new_builder()
                .capacity(DEFAULT_CAPACITY - 1_000)
                .lock(lock)
                .type_(Some(counter_type).pack())
                .build(),
        )
        .output_data(encode_u64_le(5).pack())
        .build();
    let tx = ctx.complete_tx(tx);
    let err = ctx.verify_tx(&tx, MAX_CYCLES).expect_err("must reject init = 5");
    assert_script_error(err, "Outputs[0].Type", 7);
    println!("[INV01] invalid_initialization (5) PASS | rejected code = 7 (Outputs[0].Type)");
}

#[test]
fn inv02_invalid_increment_by_2() {
    let (mut ctx, lock, counter_type) = setup();
    let counter_in = ctx.create_cell(
        CellOutput::new_builder()
            .capacity(DEFAULT_CAPACITY)
            .lock(lock.clone())
            .type_(Some(counter_type.clone()).pack())
            .build(),
        encode_u64_le(10),
    );
    let tx = TransactionBuilder::default()
        .input(CellInput::new_builder().previous_output(counter_in).build())
        .output(
            CellOutput::new_builder()
                .capacity(DEFAULT_CAPACITY - 1_000)
                .lock(lock)
                .type_(Some(counter_type).pack())
                .build(),
        )
        .output_data(encode_u64_le(12).pack())
        .build();
    let tx = ctx.complete_tx(tx);
    let err = ctx.verify_tx(&tx, MAX_CYCLES).expect_err("must reject 10 -> 12");
    assert_script_error(err, "Inputs[0].Type", 6);
    println!("[INV02] invalid_increment_by_2 (10 -> 12) PASS | rejected code = 6 (Inputs[0].Type)");
}

#[test]
fn inv03_counter_decrement() {
    let (mut ctx, lock, counter_type) = setup();
    let counter_in = ctx.create_cell(
        CellOutput::new_builder()
            .capacity(DEFAULT_CAPACITY)
            .lock(lock.clone())
            .type_(Some(counter_type.clone()).pack())
            .build(),
        encode_u64_le(10),
    );
    let tx = TransactionBuilder::default()
        .input(CellInput::new_builder().previous_output(counter_in).build())
        .output(
            CellOutput::new_builder()
                .capacity(DEFAULT_CAPACITY - 1_000)
                .lock(lock)
                .type_(Some(counter_type).pack())
                .build(),
        )
        .output_data(encode_u64_le(9).pack())
        .build();
    let tx = ctx.complete_tx(tx);
    let err = ctx.verify_tx(&tx, MAX_CYCLES).expect_err("must reject 10 -> 9");
    assert_script_error(err, "Inputs[0].Type", 6);
    println!("[INV03] counter_decrement (10 -> 9) PASS | rejected code = 6 (Inputs[0].Type)");
}

#[test]
fn inv04_unchanged_counter() {
    let (mut ctx, lock, counter_type) = setup();
    let counter_in = ctx.create_cell(
        CellOutput::new_builder()
            .capacity(DEFAULT_CAPACITY)
            .lock(lock.clone())
            .type_(Some(counter_type.clone()).pack())
            .build(),
        encode_u64_le(10),
    );
    let tx = TransactionBuilder::default()
        .input(CellInput::new_builder().previous_output(counter_in).build())
        .output(
            CellOutput::new_builder()
                .capacity(DEFAULT_CAPACITY - 1_000)
                .lock(lock)
                .type_(Some(counter_type).pack())
                .build(),
        )
        .output_data(encode_u64_le(10).pack())
        .build();
    let tx = ctx.complete_tx(tx);
    let err = ctx.verify_tx(&tx, MAX_CYCLES).expect_err("must reject 10 -> 10");
    assert_script_error(err, "Inputs[0].Type", 6);
    println!("[INV04] unchanged_counter (10 -> 10) PASS | rejected code = 6 (Inputs[0].Type)");
}

#[test]
fn inv05_invalid_data_length() {
    let (mut ctx, lock, counter_type) = setup();
    let funding = ctx.create_cell(
        CellOutput::new_builder()
            .capacity(DEFAULT_CAPACITY)
            .lock(lock.clone())
            .build(),
        Bytes::new(),
    );
    let tx = TransactionBuilder::default()
        .input(CellInput::new_builder().previous_output(funding).build())
        .output(
            CellOutput::new_builder()
                .capacity(DEFAULT_CAPACITY - 1_000)
                .lock(lock)
                .type_(Some(counter_type).pack())
                .build(),
        )
        .output_data(Bytes::from(vec![0u8; 4]).pack())
        .build();
    let tx = ctx.complete_tx(tx);
    let err = ctx.verify_tx(&tx, MAX_CYCLES).expect_err("must reject 4-byte data");
    assert_script_error(err, "Outputs[0].Type", 5);
    println!("[INV05] invalid_data_length (4B) PASS | rejected code = 5 (Outputs[0].Type)");
}

#[test]
fn inv06_counter_destruction() {
    let (mut ctx, lock, counter_type) = setup();
    let counter_in = ctx.create_cell(
        CellOutput::new_builder()
            .capacity(DEFAULT_CAPACITY)
            .lock(lock.clone())
            .type_(Some(counter_type).pack())
            .build(),
        encode_u64_le(10),
    );
    let tx = TransactionBuilder::default()
        .input(CellInput::new_builder().previous_output(counter_in).build())
        .output(
            CellOutput::new_builder()
                .capacity(DEFAULT_CAPACITY - 1_000)
                .lock(lock)
                .build(),
        )
        .output_data(Bytes::new().pack())
        .build();
    let tx = ctx.complete_tx(tx);
    let err = ctx.verify_tx(&tx, MAX_CYCLES).expect_err("must reject destruction");
    assert_script_error(err, "Inputs[0].Type", 8);
    println!("[INV06] counter_destruction (1 -> 0) PASS | rejected code = 8 (Inputs[0].Type)");
}

#[test]
fn inv07_arithmetic_overflow() {
    let (mut ctx, lock, counter_type) = setup();
    let counter_in = ctx.create_cell(
        CellOutput::new_builder()
            .capacity(DEFAULT_CAPACITY)
            .lock(lock.clone())
            .type_(Some(counter_type.clone()).pack())
            .build(),
        encode_u64_le(u64::MAX),
    );
    let tx = TransactionBuilder::default()
        .input(CellInput::new_builder().previous_output(counter_in).build())
        .output(
            CellOutput::new_builder()
                .capacity(DEFAULT_CAPACITY - 1_000)
                .lock(lock)
                .type_(Some(counter_type).pack())
                .build(),
        )
        .output_data(encode_u64_le(0).pack())
        .build();
    let tx = ctx.complete_tx(tx);
    let err = ctx.verify_tx(&tx, MAX_CYCLES).expect_err("must reject u64::MAX -> 0");
    assert_script_error(err, "Inputs[0].Type", 10);
    println!("[INV07] arithmetic_overflow (u64::MAX -> 0) PASS | rejected code = 10 (Inputs[0].Type)");
}
