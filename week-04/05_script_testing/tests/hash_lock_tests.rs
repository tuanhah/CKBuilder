mod common;

use ckb_testtool::ckb_types::{
    bytes::Bytes,
    core::TransactionBuilder,
    packed::{CellInput, CellOutput},
    prelude::*,
};
use ckb_testtool::context::Context;
use common::*;

#[test]
fn tc01_hash_lock_valid_preimage() {
    let mut context = Context::default();
    let hash_lock_out_point = deploy_hash_lock(&mut context);
    let expected_hash = ckb_blake2b_256(VALID_PREIMAGE);
    assert_eq!(
        expected_hash
            .iter()
            .map(|b| format!("{:02x}", b))
            .collect::<String>(),
        EXPECTED_PREIMAGE_HASH_HEX
    );

    let lock_script = build_script(
        &mut context,
        &hash_lock_out_point,
        Bytes::from(expected_hash.to_vec()),
    );

    let input_out_point = create_cell(
        &mut context,
        DEFAULT_CAPACITY,
        lock_script.clone(),
        None,
        Bytes::new(),
    );
    let input = CellInput::new_builder()
        .previous_output(input_out_point)
        .build();
    let output = CellOutput::new_builder()
        .capacity(DEFAULT_CAPACITY - 1_000)
        .lock(lock_script)
        .build();

    let tx = TransactionBuilder::default()
        .input(input)
        .output(output)
        .output_data(Bytes::new().pack())
        .witness(build_witness_args_with_lock(Some(VALID_PREIMAGE)))
        .build();
    let tx = context.complete_tx(tx);

    let cycles = context
        .verify_tx(&tx, MAX_CYCLES)
        .expect("TC01 should pass verification");
    println!("[TC01] hash_lock_valid_preimage PASS | cycles = {}", cycles);
}

#[test]
fn tc02_hash_lock_invalid_preimage() {
    let mut context = Context::default();
    let hash_lock_out_point = deploy_hash_lock(&mut context);
    let expected_hash = ckb_blake2b_256(VALID_PREIMAGE);
    let lock_script = build_script(
        &mut context,
        &hash_lock_out_point,
        Bytes::from(expected_hash.to_vec()),
    );

    let input_out_point = create_cell(
        &mut context,
        DEFAULT_CAPACITY,
        lock_script.clone(),
        None,
        Bytes::new(),
    );
    let input = CellInput::new_builder()
        .previous_output(input_out_point)
        .build();
    let output = CellOutput::new_builder()
        .capacity(DEFAULT_CAPACITY - 1_000)
        .lock(lock_script)
        .build();

    let tx = TransactionBuilder::default()
        .input(input)
        .output(output)
        .output_data(Bytes::new().pack())
        .witness(build_witness_args_with_lock(Some(WRONG_PREIMAGE)))
        .build();
    let tx = context.complete_tx(tx);

    let err = context
        .verify_tx(&tx, MAX_CYCLES)
        .expect_err("TC02 should fail with HashMismatch (9)");
    assert_script_error(err, &input_lock_source(0), 9);
    println!("[TC02] hash_lock_invalid_preimage PASS | expected error = 9 (Inputs[0].Lock)");
}

#[test]
fn tc03_hash_lock_missing_witness() {
    let mut context = Context::default();
    let hash_lock_out_point = deploy_hash_lock(&mut context);
    let expected_hash = ckb_blake2b_256(VALID_PREIMAGE);
    let lock_script = build_script(
        &mut context,
        &hash_lock_out_point,
        Bytes::from(expected_hash.to_vec()),
    );

    let input_out_point = create_cell(
        &mut context,
        DEFAULT_CAPACITY,
        lock_script.clone(),
        None,
        Bytes::new(),
    );
    let input = CellInput::new_builder()
        .previous_output(input_out_point)
        .build();
    let output = CellOutput::new_builder()
        .capacity(DEFAULT_CAPACITY - 1_000)
        .lock(lock_script)
        .build();

    let tx = TransactionBuilder::default()
        .input(input)
        .output(output)
        .output_data(Bytes::new().pack())
        .build();
    let tx = context.complete_tx(tx);

    let err = context
        .verify_tx(&tx, MAX_CYCLES)
        .expect_err("TC03 should fail with MissingWitness (6)");
    assert_script_error(err, &input_lock_source(0), 6);
    println!("[TC03] hash_lock_missing_witness PASS | expected error = 6 (Inputs[0].Lock)");
}

#[test]
fn tc04_hash_lock_empty_preimage() {
    let mut context = Context::default();
    let hash_lock_out_point = deploy_hash_lock(&mut context);
    let expected_hash = ckb_blake2b_256(VALID_PREIMAGE);
    let lock_script = build_script(
        &mut context,
        &hash_lock_out_point,
        Bytes::from(expected_hash.to_vec()),
    );

    let input_out_point = create_cell(
        &mut context,
        DEFAULT_CAPACITY,
        lock_script.clone(),
        None,
        Bytes::new(),
    );
    let input = CellInput::new_builder()
        .previous_output(input_out_point)
        .build();
    let output = CellOutput::new_builder()
        .capacity(DEFAULT_CAPACITY - 1_000)
        .lock(lock_script)
        .build();

    let tx = TransactionBuilder::default()
        .input(input)
        .output(output)
        .output_data(Bytes::new().pack())
        .witness(build_witness_args_with_lock(Some(b"")))
        .build();
    let tx = context.complete_tx(tx);

    let err = context
        .verify_tx(&tx, MAX_CYCLES)
        .expect_err("TC04 should fail with EmptyPreimage (7)");
    assert_script_error(err, &input_lock_source(0), 7);
    println!("[TC04] hash_lock_empty_preimage PASS | expected error = 7 (Inputs[0].Lock)");
}

#[test]
fn tc05_hash_lock_invalid_args_length() {
    let mut context = Context::default();
    let hash_lock_out_point = deploy_hash_lock(&mut context);
    let short_args = Bytes::from(vec![0x11u8; 16]);
    let lock_script = build_script(&mut context, &hash_lock_out_point, short_args);

    let input_out_point = create_cell(
        &mut context,
        DEFAULT_CAPACITY,
        lock_script.clone(),
        None,
        Bytes::new(),
    );
    let input = CellInput::new_builder()
        .previous_output(input_out_point)
        .build();
    let output = CellOutput::new_builder()
        .capacity(DEFAULT_CAPACITY - 1_000)
        .lock(lock_script)
        .build();

    let tx = TransactionBuilder::default()
        .input(input)
        .output(output)
        .output_data(Bytes::new().pack())
        .witness(build_witness_args_with_lock(Some(VALID_PREIMAGE)))
        .build();
    let tx = context.complete_tx(tx);

    let err = context
        .verify_tx(&tx, MAX_CYCLES)
        .expect_err("TC05 should fail with InvalidArgsLength (5)");
    assert_script_error(err, &input_lock_source(0), 5);
    println!("[TC05] hash_lock_invalid_args_length PASS | expected error = 5 (Inputs[0].Lock)");
}

#[test]
fn tc06_hash_lock_malformed_witness() {
    let mut context = Context::default();
    let hash_lock_out_point = deploy_hash_lock(&mut context);
    let expected_hash = ckb_blake2b_256(VALID_PREIMAGE);
    let lock_script = build_script(
        &mut context,
        &hash_lock_out_point,
        Bytes::from(expected_hash.to_vec()),
    );

    let input_out_point = create_cell(
        &mut context,
        DEFAULT_CAPACITY,
        lock_script.clone(),
        None,
        Bytes::new(),
    );
    let input = CellInput::new_builder()
        .previous_output(input_out_point)
        .build();
    let output = CellOutput::new_builder()
        .capacity(DEFAULT_CAPACITY - 1_000)
        .lock(lock_script)
        .build();

    let malformed_witness = Bytes::from(vec![0xde, 0xad, 0xbe, 0xef]).pack();

    let tx = TransactionBuilder::default()
        .input(input)
        .output(output)
        .output_data(Bytes::new().pack())
        .witness(malformed_witness)
        .build();
    let tx = context.complete_tx(tx);

    let err = context
        .verify_tx(&tx, MAX_CYCLES)
        .expect_err("TC06 should fail with InvalidWitnessFormat (8)");
    assert_script_error(err, &input_lock_source(0), 8);
    println!("[TC06] hash_lock_malformed_witness PASS | expected error = 8 (Inputs[0].Lock)");
}

#[test]
fn tc07_hash_lock_multiple_inputs_same_group() {
    let mut context = Context::default();
    let hash_lock_out_point = deploy_hash_lock(&mut context);
    let expected_hash = ckb_blake2b_256(VALID_PREIMAGE);
    let lock_script = build_script(
        &mut context,
        &hash_lock_out_point,
        Bytes::from(expected_hash.to_vec()),
    );

    let input_out_point_0 = create_cell(
        &mut context,
        DEFAULT_CAPACITY,
        lock_script.clone(),
        None,
        Bytes::new(),
    );
    let input_out_point_1 = create_cell(
        &mut context,
        DEFAULT_CAPACITY,
        lock_script.clone(),
        None,
        Bytes::new(),
    );
    let input0 = CellInput::new_builder()
        .previous_output(input_out_point_0)
        .build();
    let input1 = CellInput::new_builder()
        .previous_output(input_out_point_1)
        .build();

    let output = CellOutput::new_builder()
        .capacity(DEFAULT_CAPACITY * 2 - 1_000)
        .lock(lock_script)
        .build();

    let tx = TransactionBuilder::default()
        .input(input0)
        .input(input1)
        .output(output)
        .output_data(Bytes::new().pack())
        .witness(build_witness_args_with_lock(Some(VALID_PREIMAGE)))
        .witness(Bytes::new().pack())
        .build();
    let tx = context.complete_tx(tx);

    let cycles = context
        .verify_tx(&tx, MAX_CYCLES)
        .expect("TC07 should pass verification for 2-input script group");
    println!(
        "[TC07] hash_lock_multiple_inputs_same_group PASS | cycles = {}",
        cycles
    );
}
