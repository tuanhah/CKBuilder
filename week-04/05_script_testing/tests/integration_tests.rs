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
fn tc18_combined_hash_lock_and_counter_valid() {
    let mut context = Context::default();
    let hash_lock_op = deploy_hash_lock(&mut context);
    let counter_type_op = deploy_counter_type(&mut context);

    let expected_hash = ckb_blake2b_256(VALID_PREIMAGE);
    let hash_lock_script = build_script(
        &mut context,
        &hash_lock_op,
        Bytes::from(expected_hash.to_vec()),
    );
    let counter_type_script = build_script(
        &mut context,
        &counter_type_op,
        Bytes::from(b"combined-counter".to_vec()),
    );

    let input_op = create_cell(
        &mut context,
        DEFAULT_CAPACITY,
        hash_lock_script.clone(),
        Some(counter_type_script.clone()),
        encode_u64_le(10),
    );

    let tx = TransactionBuilder::default()
        .input(CellInput::new_builder().previous_output(input_op).build())
        .output(
            CellOutput::new_builder()
                .capacity(DEFAULT_CAPACITY - 1_000)
                .lock(hash_lock_script)
                .type_(Some(counter_type_script).pack())
                .build(),
        )
        .output_data(encode_u64_le(11).pack())
        .witness(build_witness_args_with_lock(Some(VALID_PREIMAGE)))
        .build();
    let tx = context.complete_tx(tx);

    let cycles = context
        .verify_tx(&tx, MAX_CYCLES)
        .expect("TC18 combined Hash Lock + Counter Type (10 -> 11) should pass");
    println!(
        "[TC18] combined_hash_lock_and_counter_valid PASS | 10 -> 11 | total_tx_cycles = {}",
        cycles
    );
}

#[test]
fn tc19_combined_wrong_preimage_valid_counter() {
    let mut context = Context::default();
    let hash_lock_op = deploy_hash_lock(&mut context);
    let counter_type_op = deploy_counter_type(&mut context);

    let expected_hash = ckb_blake2b_256(VALID_PREIMAGE);
    let hash_lock_script = build_script(
        &mut context,
        &hash_lock_op,
        Bytes::from(expected_hash.to_vec()),
    );
    let counter_type_script = build_script(
        &mut context,
        &counter_type_op,
        Bytes::from(b"combined-counter".to_vec()),
    );

    let input_op = create_cell(
        &mut context,
        DEFAULT_CAPACITY,
        hash_lock_script.clone(),
        Some(counter_type_script.clone()),
        encode_u64_le(10),
    );

    let tx = TransactionBuilder::default()
        .input(CellInput::new_builder().previous_output(input_op).build())
        .output(
            CellOutput::new_builder()
                .capacity(DEFAULT_CAPACITY - 1_000)
                .lock(hash_lock_script)
                .type_(Some(counter_type_script).pack())
                .build(),
        )
        .output_data(encode_u64_le(11).pack())
        .witness(build_witness_args_with_lock(Some(WRONG_PREIMAGE)))
        .build();
    let tx = context.complete_tx(tx);

    let err = context
        .verify_tx(&tx, MAX_CYCLES)
        .expect_err("TC19 should fail in Hash Lock with HashMismatch (9)");
    assert_script_error(err, &input_lock_source(0), 9);
    println!(
        "[TC19] combined_wrong_preimage_valid_counter PASS | expected error = 9 (Inputs[0].Lock)"
    );
}

#[test]
fn tc20_combined_counter_boundary_max_minus_1_to_max() {
    let mut context = Context::default();
    let hash_lock_op = deploy_hash_lock(&mut context);
    let counter_type_op = deploy_counter_type(&mut context);

    let expected_hash = ckb_blake2b_256(VALID_PREIMAGE);
    let hash_lock_script = build_script(
        &mut context,
        &hash_lock_op,
        Bytes::from(expected_hash.to_vec()),
    );
    let counter_type_script = build_script(
        &mut context,
        &counter_type_op,
        Bytes::from(b"boundary-counter".to_vec()),
    );

    let start_val = u64::MAX - 1;
    let end_val = u64::MAX;

    let input_op = create_cell(
        &mut context,
        DEFAULT_CAPACITY,
        hash_lock_script.clone(),
        Some(counter_type_script.clone()),
        encode_u64_le(start_val),
    );

    let tx = TransactionBuilder::default()
        .input(CellInput::new_builder().previous_output(input_op).build())
        .output(
            CellOutput::new_builder()
                .capacity(DEFAULT_CAPACITY - 1_000)
                .lock(hash_lock_script)
                .type_(Some(counter_type_script).pack())
                .build(),
        )
        .output_data(encode_u64_le(end_val).pack())
        .witness(build_witness_args_with_lock(Some(VALID_PREIMAGE)))
        .build();
    let tx = context.complete_tx(tx);

    let cycles = context
        .verify_tx(&tx, MAX_CYCLES)
        .expect("TC20 boundary transition (u64::MAX - 1 -> u64::MAX) should pass");
    println!(
        "[TC20] combined_counter_boundary_max_minus_1_to_max PASS | {} -> {} | total_tx_cycles = {}",
        start_val, end_val, cycles
    );
}
