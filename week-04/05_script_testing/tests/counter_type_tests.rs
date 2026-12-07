mod common;

use ckb_testtool::ckb_types::{
    bytes::Bytes,
    core::TransactionBuilder,
    packed::{CellInput, CellOutput},
    prelude::*,
};
use ckb_testtool::context::Context;
use common::*;

fn setup_counter_env() -> (
    Context,
    ckb_testtool::ckb_types::packed::Script,
    ckb_testtool::ckb_types::packed::Script,
) {
    let mut context = Context::default();
    let always_success_out_point = deploy_always_success(&mut context);
    let counter_type_out_point = deploy_counter_type(&mut context);

    let lock_script = build_script(&mut context, &always_success_out_point, Bytes::new());
    let counter_type_script = build_script(
        &mut context,
        &counter_type_out_point,
        Bytes::from(b"counter-01".to_vec()),
    );
    (context, lock_script, counter_type_script)
}

#[test]
fn tc08_counter_valid_initialization() {
    let (mut context, lock_script, counter_type_script) = setup_counter_env();

    // Unrelated funding input (type: null)
    let funding_out_point = create_cell(
        &mut context,
        DEFAULT_CAPACITY * 2,
        lock_script.clone(),
        None,
        Bytes::new(),
    );
    let funding_input = CellInput::new_builder()
        .previous_output(funding_out_point)
        .build();

    let counter_output = CellOutput::new_builder()
        .capacity(DEFAULT_CAPACITY)
        .lock(lock_script.clone())
        .type_(Some(counter_type_script).pack())
        .build();
    let change_output = CellOutput::new_builder()
        .capacity(DEFAULT_CAPACITY - 1_000)
        .lock(lock_script)
        .build();

    let tx = TransactionBuilder::default()
        .input(funding_input)
        .output(counter_output)
        .output(change_output)
        .output_data(encode_u64_le(0).pack())
        .output_data(Bytes::new().pack())
        .build();
    let tx = context.complete_tx(tx);

    let cycles = context
        .verify_tx(&tx, MAX_CYCLES)
        .expect("TC08 should pass valid counter initialization (0)");
    println!(
        "[TC08] counter_valid_initialization PASS | cycles = {}",
        cycles
    );
}

#[test]
fn tc09_counter_valid_increment() {
    let (mut context, lock_script, counter_type_script) = setup_counter_env();

    let counter_input_op = create_cell(
        &mut context,
        DEFAULT_CAPACITY,
        lock_script.clone(),
        Some(counter_type_script.clone()),
        encode_u64_le(10),
    );
    let funding_input_op = create_cell(
        &mut context,
        DEFAULT_CAPACITY,
        lock_script.clone(),
        None,
        Bytes::new(),
    );

    let tx = TransactionBuilder::default()
        .input(
            CellInput::new_builder()
                .previous_output(counter_input_op)
                .build(),
        )
        .input(
            CellInput::new_builder()
                .previous_output(funding_input_op)
                .build(),
        )
        .output(
            CellOutput::new_builder()
                .capacity(DEFAULT_CAPACITY)
                .lock(lock_script.clone())
                .type_(Some(counter_type_script).pack())
                .build(),
        )
        .output(
            CellOutput::new_builder()
                .capacity(DEFAULT_CAPACITY - 1_000)
                .lock(lock_script)
                .build(),
        )
        .output_data(encode_u64_le(11).pack())
        .output_data(Bytes::new().pack())
        .build();
    let tx = context.complete_tx(tx);

    let cycles = context
        .verify_tx(&tx, MAX_CYCLES)
        .expect("TC09 should pass valid increment 10 -> 11");
    println!("[TC09] counter_valid_increment PASS | cycles = {}", cycles);
}

#[test]
fn tc10_counter_invalid_increment_by_2() {
    let (mut context, lock_script, counter_type_script) = setup_counter_env();

    let counter_input_op = create_cell(
        &mut context,
        DEFAULT_CAPACITY,
        lock_script.clone(),
        Some(counter_type_script.clone()),
        encode_u64_le(10),
    );

    let tx = TransactionBuilder::default()
        .input(
            CellInput::new_builder()
                .previous_output(counter_input_op)
                .build(),
        )
        .output(
            CellOutput::new_builder()
                .capacity(DEFAULT_CAPACITY - 1_000)
                .lock(lock_script)
                .type_(Some(counter_type_script).pack())
                .build(),
        )
        .output_data(encode_u64_le(12).pack())
        .build();
    let tx = context.complete_tx(tx);

    let err = context
        .verify_tx(&tx, MAX_CYCLES)
        .expect_err("TC10 should fail with InvalidIncrement (6)");
    assert_script_error(err, &input_type_source(0), 6);
    println!("[TC10] counter_invalid_increment_by_2 PASS | expected error = 6 (Inputs[0].Type)");
}

#[test]
fn tc11_counter_invalid_decrement() {
    let (mut context, lock_script, counter_type_script) = setup_counter_env();

    let counter_input_op = create_cell(
        &mut context,
        DEFAULT_CAPACITY,
        lock_script.clone(),
        Some(counter_type_script.clone()),
        encode_u64_le(10),
    );

    let tx = TransactionBuilder::default()
        .input(
            CellInput::new_builder()
                .previous_output(counter_input_op)
                .build(),
        )
        .output(
            CellOutput::new_builder()
                .capacity(DEFAULT_CAPACITY - 1_000)
                .lock(lock_script)
                .type_(Some(counter_type_script).pack())
                .build(),
        )
        .output_data(encode_u64_le(9).pack())
        .build();
    let tx = context.complete_tx(tx);

    let err = context
        .verify_tx(&tx, MAX_CYCLES)
        .expect_err("TC11 should fail with InvalidIncrement (6)");
    assert_script_error(err, &input_type_source(0), 6);
    println!("[TC11] counter_invalid_decrement PASS | expected error = 6 (Inputs[0].Type)");
}

#[test]
fn tc12_counter_unchanged_value() {
    let (mut context, lock_script, counter_type_script) = setup_counter_env();

    let counter_input_op = create_cell(
        &mut context,
        DEFAULT_CAPACITY,
        lock_script.clone(),
        Some(counter_type_script.clone()),
        encode_u64_le(10),
    );

    let tx = TransactionBuilder::default()
        .input(
            CellInput::new_builder()
                .previous_output(counter_input_op)
                .build(),
        )
        .output(
            CellOutput::new_builder()
                .capacity(DEFAULT_CAPACITY - 1_000)
                .lock(lock_script)
                .type_(Some(counter_type_script).pack())
                .build(),
        )
        .output_data(encode_u64_le(10).pack())
        .build();
    let tx = context.complete_tx(tx);

    let err = context
        .verify_tx(&tx, MAX_CYCLES)
        .expect_err("TC12 should fail with InvalidIncrement (6)");
    assert_script_error(err, &input_type_source(0), 6);
    println!("[TC12] counter_unchanged_value PASS | expected error = 6 (Inputs[0].Type)");
}

#[test]
fn tc13_counter_invalid_initialization_non_zero() {
    let (mut context, lock_script, counter_type_script) = setup_counter_env();

    let funding_input_op = create_cell(
        &mut context,
        DEFAULT_CAPACITY,
        lock_script.clone(),
        None,
        Bytes::new(),
    );

    let tx = TransactionBuilder::default()
        .input(
            CellInput::new_builder()
                .previous_output(funding_input_op)
                .build(),
        )
        .output(
            CellOutput::new_builder()
                .capacity(DEFAULT_CAPACITY - 1_000)
                .lock(lock_script)
                .type_(Some(counter_type_script).pack())
                .build(),
        )
        .output_data(encode_u64_le(5).pack())
        .build();
    let tx = context.complete_tx(tx);

    let err = context
        .verify_tx(&tx, MAX_CYCLES)
        .expect_err("TC13 should fail with InvalidInitialization (7)");
    assert_script_error(err, &output_type_source(0), 7);
    println!(
        "[TC13] counter_invalid_initialization_non_zero PASS | expected error = 7 (Outputs[0].Type)"
    );
}

#[test]
fn tc14_counter_invalid_data_length() {
    let (mut context, lock_script, counter_type_script) = setup_counter_env();

    let funding_input_op = create_cell(
        &mut context,
        DEFAULT_CAPACITY,
        lock_script.clone(),
        None,
        Bytes::new(),
    );

    let tx = TransactionBuilder::default()
        .input(
            CellInput::new_builder()
                .previous_output(funding_input_op)
                .build(),
        )
        .output(
            CellOutput::new_builder()
                .capacity(DEFAULT_CAPACITY - 1_000)
                .lock(lock_script)
                .type_(Some(counter_type_script).pack())
                .build(),
        )
        .output_data(Bytes::from(vec![0u8; 4]).pack())
        .build();
    let tx = context.complete_tx(tx);

    let err = context
        .verify_tx(&tx, MAX_CYCLES)
        .expect_err("TC14 should fail with InvalidDataLength (5)");
    assert_script_error(err, &output_type_source(0), 5);
    println!("[TC14] counter_invalid_data_length PASS | expected error = 5 (Outputs[0].Type)");
}

#[test]
fn tc15_counter_destruction_attempt() {
    let (mut context, lock_script, counter_type_script) = setup_counter_env();

    let counter_input_op = create_cell(
        &mut context,
        DEFAULT_CAPACITY,
        lock_script.clone(),
        Some(counter_type_script),
        encode_u64_le(10),
    );

    let tx = TransactionBuilder::default()
        .input(
            CellInput::new_builder()
                .previous_output(counter_input_op)
                .build(),
        )
        .output(
            CellOutput::new_builder()
                .capacity(DEFAULT_CAPACITY - 1_000)
                .lock(lock_script)
                .build(),
        )
        .output_data(Bytes::new().pack())
        .build();
    let tx = context.complete_tx(tx);

    let err = context
        .verify_tx(&tx, MAX_CYCLES)
        .expect_err("TC15 should fail with CounterDestruction (8)");
    assert_script_error(err, &input_type_source(0), 8);
    println!("[TC15] counter_destruction_attempt PASS | expected error = 8 (Inputs[0].Type)");
}

#[test]
fn tc16_counter_multiple_output_cells() {
    let (mut context, lock_script, counter_type_script) = setup_counter_env();

    let counter_input_op = create_cell(
        &mut context,
        DEFAULT_CAPACITY * 2,
        lock_script.clone(),
        Some(counter_type_script.clone()),
        encode_u64_le(10),
    );

    let tx = TransactionBuilder::default()
        .input(
            CellInput::new_builder()
                .previous_output(counter_input_op)
                .build(),
        )
        .output(
            CellOutput::new_builder()
                .capacity(DEFAULT_CAPACITY)
                .lock(lock_script.clone())
                .type_(Some(counter_type_script.clone()).pack())
                .build(),
        )
        .output(
            CellOutput::new_builder()
                .capacity(DEFAULT_CAPACITY - 1_000)
                .lock(lock_script)
                .type_(Some(counter_type_script).pack())
                .build(),
        )
        .output_data(encode_u64_le(11).pack())
        .output_data(encode_u64_le(11).pack())
        .build();
    let tx = context.complete_tx(tx);

    let err = context
        .verify_tx(&tx, MAX_CYCLES)
        .expect_err("TC16 should fail with InvalidCellCount (9)");
    assert_script_error(err, &input_type_source(0), 9);
    println!("[TC16] counter_multiple_output_cells PASS | expected error = 9 (Inputs[0].Type)");
}

#[test]
fn tc17_counter_arithmetic_overflow() {
    let (mut context, lock_script, counter_type_script) = setup_counter_env();

    let counter_input_op = create_cell(
        &mut context,
        DEFAULT_CAPACITY,
        lock_script.clone(),
        Some(counter_type_script.clone()),
        encode_u64_le(u64::MAX),
    );

    let tx = TransactionBuilder::default()
        .input(
            CellInput::new_builder()
                .previous_output(counter_input_op)
                .build(),
        )
        .output(
            CellOutput::new_builder()
                .capacity(DEFAULT_CAPACITY - 1_000)
                .lock(lock_script)
                .type_(Some(counter_type_script).pack())
                .build(),
        )
        .output_data(encode_u64_le(0).pack())
        .build();
    let tx = context.complete_tx(tx);

    let err = context
        .verify_tx(&tx, MAX_CYCLES)
        .expect_err("TC17 should fail with ArithmeticOverflow (10)");
    assert_script_error(err, &input_type_source(0), 10);
    println!("[TC17] counter_arithmetic_overflow PASS | expected error = 10 (Inputs[0].Type)");
}
