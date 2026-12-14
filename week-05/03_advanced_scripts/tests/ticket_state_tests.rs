use ckb_testtool::builtin::ALWAYS_SUCCESS;
use ckb_testtool::ckb_error::Error as CkbError;
use ckb_testtool::ckb_hash::new_blake2b;
use ckb_testtool::ckb_script::{ScriptError, TransactionScriptError};
use ckb_testtool::ckb_types::{
    bytes::Bytes,
    core::{DepType, ScriptHashType, TransactionBuilder},
    packed::{CellDep, CellInput, CellOutput, OutPoint, Script},
    prelude::*,
};
use ckb_testtool::context::Context;
use std::fs;
use std::path::PathBuf;
use ticket_molecule::{TICKET_STATUS_USED, TICKET_STATUS_VALID, TicketState};

const MAX_CYCLES: u64 = 10_000_000;
const CAP_250: u64 = 250 * 100_000_000;
const TICKET_BIN_REL: &str =
    "contracts/ticket-state/target/riscv64imac-unknown-none-elf/release/ticket-state";

fn load_ticket_bin() -> Bytes {
    let path = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join(TICKET_BIN_REL);
    Bytes::from(fs::read(&path).unwrap_or_else(|e| {
        panic!("Failed to read ticket-state binary at {}: {}", path.display(), e)
    }))
}

fn compute_type_id(first_input: &CellInput, output_index: u64) -> [u8; 32] {
    let mut blake2b = new_blake2b();
    blake2b.update(first_input.as_slice());
    blake2b.update(&output_index.to_le_bytes());
    let mut out = [0u8; 32];
    blake2b.finalize(&mut out);
    out
}

fn assert_script_error(err: CkbError, expected_source: &str, expected_code: i8) {
    let tx_err = err
        .root_cause()
        .downcast_ref::<TransactionScriptError>()
        .unwrap_or_else(|| panic!("Expected TransactionScriptError, got: {:?}", err));
    assert_eq!(
        tx_err.originating_script().to_string(),
        expected_source,
        "Unexpected failing script: {:?}",
        tx_err
    );
    match tx_err.script_error() {
        ScriptError::ValidationFailure(_, code) => {
            assert_eq!(*code, expected_code, "Unexpected exit code: {:?}", tx_err);
        }
        other => panic!("Expected ValidationFailure({}), got {:?}", expected_code, other),
    }
}

struct Env {
    ctx: Context,
    ticket_code_op: OutPoint,
    organizer_lock: Script,
    attendee_lock: Script,
    spore_id: [u8; 32],
    spore_cell_op: OutPoint,
}

fn setup_env() -> Env {
    let mut ctx = Context::default();
    let always_success_op = ctx.deploy_cell(ALWAYS_SUCCESS.clone());
    let ticket_code_op = ctx.deploy_cell(load_ticket_bin());

    let organizer_lock = ctx
        .build_script_with_hash_type(
            &always_success_op,
            ScriptHashType::Data2,
            Bytes::from(b"organizer".to_vec()),
        )
        .unwrap();
    let attendee_lock = ctx
        .build_script_with_hash_type(
            &always_success_op,
            ScriptHashType::Data2,
            Bytes::from(b"attendee".to_vec()),
        )
        .unwrap();

    // Mock bound Spore cell (Type Script args = 32-byte spore_id)
    let spore_id = [0x42u8; 32];
    let mock_spore_type = ctx
        .build_script_with_hash_type(
            &always_success_op,
            ScriptHashType::Data2,
            Bytes::from(spore_id.to_vec()),
        )
        .unwrap();
    let spore_cell_op = ctx.create_cell(
        CellOutput::new_builder()
            .capacity(CAP_250)
            .lock(attendee_lock.clone())
            .type_(Some(mock_spore_type).pack())
            .build(),
        Bytes::from(b"mock-spore-data".to_vec()),
    );

    Env {
        ctx,
        ticket_code_op,
        organizer_lock,
        attendee_lock,
        spore_id,
        spore_cell_op,
    }
}

fn make_ticket_type(env: &mut Env, type_id: [u8; 32]) -> Script {
    env.ctx
        .build_script_with_hash_type(
            &env.ticket_code_op,
            ScriptHashType::Data2,
            Bytes::from(type_id.to_vec()),
        )
        .unwrap()
}

fn make_state(env: &Env, status: u8) -> TicketState {
    let mut org_hash = [0u8; 32];
    org_hash.copy_from_slice(env.organizer_lock.calc_script_hash().as_slice());
    TicketState {
        spore_id: env.spore_id,
        organizer_lock_hash: org_hash,
        event_id: 20260501,
        status,
    }
}

#[test]
fn ts01_valid_ticket_creation() {
    let mut env = setup_env();
    let funding_op = env.ctx.create_cell(
        CellOutput::new_builder()
            .capacity(CAP_250 * 2)
            .lock(env.organizer_lock.clone())
            .build(),
        Bytes::new(),
    );
    let first_input = CellInput::new_builder().previous_output(funding_op).build();
    let type_id = compute_type_id(&first_input, 0);
    let ticket_type = make_ticket_type(&mut env, type_id);
    let state = make_state(&env, TICKET_STATUS_VALID);

    let tx = TransactionBuilder::default()
        .input(first_input)
        .output(
            CellOutput::new_builder()
                .capacity(CAP_250)
                .lock(env.organizer_lock.clone())
                .type_(Some(ticket_type).pack())
                .build(),
        )
        .output_data(Bytes::from(state.encode().unwrap().to_vec()).pack())
        .build();
    let tx = env.ctx.complete_tx(tx);

    let cycles = env.ctx.verify_tx(&tx, MAX_CYCLES).expect("valid creation");
    println!("[TS01] valid_ticket_creation PASS | tx_cycles = {}", cycles);
}

#[test]
fn ts02_valid_first_checkin_and_export_debugger_tx() {
    let mut env = setup_env();
    let type_id = [0x99u8; 32];
    let ticket_type = make_ticket_type(&mut env, type_id);
    let old_state = make_state(&env, TICKET_STATUS_VALID);
    let new_state = make_state(&env, TICKET_STATUS_USED);

    let ticket_in_op = env.ctx.create_cell(
        CellOutput::new_builder()
            .capacity(CAP_250)
            .lock(env.organizer_lock.clone())
            .type_(Some(ticket_type.clone()).pack())
            .build(),
        Bytes::from(old_state.encode().unwrap().to_vec()),
    );

    let spore_dep = CellDep::new_builder()
        .out_point(env.spore_cell_op.clone())
        .dep_type(DepType::Code)
        .build();

    let tx = TransactionBuilder::default()
        .input(CellInput::new_builder().previous_output(ticket_in_op).build())
        .cell_dep(spore_dep)
        .output(
            CellOutput::new_builder()
                .capacity(CAP_250 - 1_000)
                .lock(env.organizer_lock.clone())
                .type_(Some(ticket_type).pack())
                .build(),
        )
        .output_data(Bytes::from(new_state.encode().unwrap().to_vec()).pack())
        .build();
    let tx = env.ctx.complete_tx(tx);

    let cycles = env.ctx.verify_tx(&tx, MAX_CYCLES).expect("valid check-in");
    println!("[TS02] valid_first_checkin (Valid -> Used) PASS | tx_cycles = {}", cycles);

    // Export mock transaction JSON for ckb-debugger replay
    let mock_tx = env.ctx.dump_tx(&tx).expect("dump mock tx");
    let json = serde_json::to_string_pretty(&mock_tx).expect("serialize mock tx");
    let out_path = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("results")
        .join("sample_checkin_tx.json");
    fs::write(&out_path, json).expect("write sample_checkin_tx.json");
}

#[test]
fn ts03_reject_duplicate_checkin() {
    let mut env = setup_env();
    let ticket_type = make_ticket_type(&mut env, [0x99u8; 32]);
    let used_state = make_state(&env, TICKET_STATUS_USED);

    let ticket_in_op = env.ctx.create_cell(
        CellOutput::new_builder()
            .capacity(CAP_250)
            .lock(env.organizer_lock.clone())
            .type_(Some(ticket_type.clone()).pack())
            .build(),
        Bytes::from(used_state.encode().unwrap().to_vec()),
    );
    let spore_dep = CellDep::new_builder()
        .out_point(env.spore_cell_op.clone())
        .dep_type(DepType::Code)
        .build();

    let tx = TransactionBuilder::default()
        .input(CellInput::new_builder().previous_output(ticket_in_op).build())
        .cell_dep(spore_dep)
        .output(
            CellOutput::new_builder()
                .capacity(CAP_250 - 1_000)
                .lock(env.organizer_lock.clone())
                .type_(Some(ticket_type).pack())
                .build(),
        )
        .output_data(Bytes::from(used_state.encode().unwrap().to_vec()).pack())
        .build();
    let tx = env.ctx.complete_tx(tx);

    let err = env.ctx.verify_tx(&tx, MAX_CYCLES).expect_err("duplicate check-in must fail");
    assert_script_error(err, "Inputs[0].Type", 7);
    println!("[TS03] reject_duplicate_checkin (Used -> Used) PASS | code = 7");
}

#[test]
fn ts04_reject_reset_used_to_valid() {
    let mut env = setup_env();
    let ticket_type = make_ticket_type(&mut env, [0x99u8; 32]);
    let used_state = make_state(&env, TICKET_STATUS_USED);
    let valid_state = make_state(&env, TICKET_STATUS_VALID);

    let ticket_in_op = env.ctx.create_cell(
        CellOutput::new_builder()
            .capacity(CAP_250)
            .lock(env.organizer_lock.clone())
            .type_(Some(ticket_type.clone()).pack())
            .build(),
        Bytes::from(used_state.encode().unwrap().to_vec()),
    );
    let spore_dep = CellDep::new_builder()
        .out_point(env.spore_cell_op.clone())
        .dep_type(DepType::Code)
        .build();

    let tx = TransactionBuilder::default()
        .input(CellInput::new_builder().previous_output(ticket_in_op).build())
        .cell_dep(spore_dep)
        .output(
            CellOutput::new_builder()
                .capacity(CAP_250 - 1_000)
                .lock(env.organizer_lock.clone())
                .type_(Some(ticket_type).pack())
                .build(),
        )
        .output_data(Bytes::from(valid_state.encode().unwrap().to_vec()).pack())
        .build();
    let tx = env.ctx.complete_tx(tx);

    let err = env.ctx.verify_tx(&tx, MAX_CYCLES).expect_err("reset Used -> Valid must fail");
    assert_script_error(err, "Inputs[0].Type", 7);
    println!("[TS04] reject_reset_used_to_valid PASS | code = 7");
}

#[test]
fn ts05_reject_invalid_initial_status() {
    let mut env = setup_env();
    let funding_op = env.ctx.create_cell(
        CellOutput::new_builder()
            .capacity(CAP_250 * 2)
            .lock(env.organizer_lock.clone())
            .build(),
        Bytes::new(),
    );
    let first_input = CellInput::new_builder().previous_output(funding_op).build();
    let type_id = compute_type_id(&first_input, 0);
    let ticket_type = make_ticket_type(&mut env, type_id);
    let bad_init = make_state(&env, TICKET_STATUS_USED);

    let tx = TransactionBuilder::default()
        .input(first_input)
        .output(
            CellOutput::new_builder()
                .capacity(CAP_250)
                .lock(env.organizer_lock.clone())
                .type_(Some(ticket_type).pack())
                .build(),
        )
        .output_data(Bytes::from(bad_init.encode().unwrap().to_vec()).pack())
        .build();
    let tx = env.ctx.complete_tx(tx);

    let err = env.ctx.verify_tx(&tx, MAX_CYCLES).expect_err("init with Used must fail");
    assert_script_error(err, "Outputs[0].Type", 6);
    println!("[TS05] reject_invalid_initial_status PASS | code = 6");
}

#[test]
fn ts06_reject_unauthorized_checkin() {
    let mut env = setup_env();
    let ticket_type = make_ticket_type(&mut env, [0x99u8; 32]);
    let old_state = make_state(&env, TICKET_STATUS_VALID);
    let new_state = make_state(&env, TICKET_STATUS_USED);

    // Locked by attendee instead of organizer — no organizer input in tx
    let ticket_in_op = env.ctx.create_cell(
        CellOutput::new_builder()
            .capacity(CAP_250)
            .lock(env.attendee_lock.clone())
            .type_(Some(ticket_type.clone()).pack())
            .build(),
        Bytes::from(old_state.encode().unwrap().to_vec()),
    );
    let spore_dep = CellDep::new_builder()
        .out_point(env.spore_cell_op.clone())
        .dep_type(DepType::Code)
        .build();

    let tx = TransactionBuilder::default()
        .input(CellInput::new_builder().previous_output(ticket_in_op).build())
        .cell_dep(spore_dep)
        .output(
            CellOutput::new_builder()
                .capacity(CAP_250 - 1_000)
                .lock(env.attendee_lock.clone())
                .type_(Some(ticket_type).pack())
                .build(),
        )
        .output_data(Bytes::from(new_state.encode().unwrap().to_vec()).pack())
        .build();
    let tx = env.ctx.complete_tx(tx);

    let err = env.ctx.verify_tx(&tx, MAX_CYCLES).expect_err("unauthorized check-in must fail");
    assert_script_error(err, "Inputs[0].Type", 8);
    println!("[TS06] reject_unauthorized_checkin PASS | code = 8");
}

#[test]
fn ts07_reject_malformed_ticket_data() {
    let mut env = setup_env();
    let funding_op = env.ctx.create_cell(
        CellOutput::new_builder()
            .capacity(CAP_250 * 2)
            .lock(env.organizer_lock.clone())
            .build(),
        Bytes::new(),
    );
    let first_input = CellInput::new_builder().previous_output(funding_op).build();
    let type_id = compute_type_id(&first_input, 0);
    let ticket_type = make_ticket_type(&mut env, type_id);

    let tx = TransactionBuilder::default()
        .input(first_input)
        .output(
            CellOutput::new_builder()
                .capacity(CAP_250)
                .lock(env.organizer_lock.clone())
                .type_(Some(ticket_type).pack())
                .build(),
        )
        .output_data(Bytes::from(vec![0xde, 0xad, 0xbe, 0xef]).pack())
        .build();
    let tx = env.ctx.complete_tx(tx);

    let err = env.ctx.verify_tx(&tx, MAX_CYCLES).expect_err("malformed data must fail");
    assert_script_error(err, "Outputs[0].Type", 5);
    println!("[TS07] reject_malformed_ticket_data PASS | code = 5");
}

#[test]
fn ts08_reject_identity_modification() {
    let mut env = setup_env();
    let ticket_type = make_ticket_type(&mut env, [0x99u8; 32]);
    let old_state = make_state(&env, TICKET_STATUS_VALID);
    let mut tampered = make_state(&env, TICKET_STATUS_USED);
    tampered.spore_id = [0x77u8; 32]; // Attempt to rebind to a different Spore!

    let ticket_in_op = env.ctx.create_cell(
        CellOutput::new_builder()
            .capacity(CAP_250)
            .lock(env.organizer_lock.clone())
            .type_(Some(ticket_type.clone()).pack())
            .build(),
        Bytes::from(old_state.encode().unwrap().to_vec()),
    );
    let spore_dep = CellDep::new_builder()
        .out_point(env.spore_cell_op.clone())
        .dep_type(DepType::Code)
        .build();

    let tx = TransactionBuilder::default()
        .input(CellInput::new_builder().previous_output(ticket_in_op).build())
        .cell_dep(spore_dep)
        .output(
            CellOutput::new_builder()
                .capacity(CAP_250 - 1_000)
                .lock(env.organizer_lock.clone())
                .type_(Some(ticket_type).pack())
                .build(),
        )
        .output_data(Bytes::from(tampered.encode().unwrap().to_vec()).pack())
        .build();
    let tx = env.ctx.complete_tx(tx);

    let err = env.ctx.verify_tx(&tx, MAX_CYCLES).expect_err("identity modification must fail");
    assert_script_error(err, "Inputs[0].Type", 9);
    println!("[TS08] reject_identity_modification PASS | code = 9");
}

#[test]
fn ts09_reject_missing_bound_spore() {
    let mut env = setup_env();
    let ticket_type = make_ticket_type(&mut env, [0x99u8; 32]);
    let old_state = make_state(&env, TICKET_STATUS_VALID);
    let new_state = make_state(&env, TICKET_STATUS_USED);

    let ticket_in_op = env.ctx.create_cell(
        CellOutput::new_builder()
            .capacity(CAP_250)
            .lock(env.organizer_lock.clone())
            .type_(Some(ticket_type.clone()).pack())
            .build(),
        Bytes::from(old_state.encode().unwrap().to_vec()),
    );

    // Intentionally omit spore_dep — ticket state cannot check in without bound Spore
    let tx = TransactionBuilder::default()
        .input(CellInput::new_builder().previous_output(ticket_in_op).build())
        .output(
            CellOutput::new_builder()
                .capacity(CAP_250 - 1_000)
                .lock(env.organizer_lock.clone())
                .type_(Some(ticket_type).pack())
                .build(),
        )
        .output_data(Bytes::from(new_state.encode().unwrap().to_vec()).pack())
        .build();
    let tx = env.ctx.complete_tx(tx);

    let err = env.ctx.verify_tx(&tx, MAX_CYCLES).expect_err("missing bound Spore must fail");
    assert_script_error(err, "Inputs[0].Type", 10);
    println!("[TS09] reject_missing_bound_spore PASS | code = 10");
}

#[test]
fn ts10_reject_destruction_and_invalid_type_id() {
    let mut env = setup_env();
    let ticket_type = make_ticket_type(&mut env, [0x99u8; 32]);
    let old_state = make_state(&env, TICKET_STATUS_VALID);

    // Part A: Destruction (1 -> 0) must fail with code 11
    let ticket_in_op = env.ctx.create_cell(
        CellOutput::new_builder()
            .capacity(CAP_250)
            .lock(env.organizer_lock.clone())
            .type_(Some(ticket_type).pack())
            .build(),
        Bytes::from(old_state.encode().unwrap().to_vec()),
    );
    let destroy_tx = TransactionBuilder::default()
        .input(CellInput::new_builder().previous_output(ticket_in_op).build())
        .output(
            CellOutput::new_builder()
                .capacity(CAP_250 - 1_000)
                .lock(env.organizer_lock.clone())
                .build(),
        )
        .output_data(Bytes::new().pack())
        .build();
    let destroy_tx = env.ctx.complete_tx(destroy_tx);
    let err_destroy = env.ctx.verify_tx(&destroy_tx, MAX_CYCLES).expect_err("destruction must fail");
    assert_script_error(err_destroy, "Inputs[0].Type", 11);

    // Part B: Forged Type ID on creation must fail with code 12
    let funding_op = env.ctx.create_cell(
        CellOutput::new_builder()
            .capacity(CAP_250 * 2)
            .lock(env.organizer_lock.clone())
            .build(),
        Bytes::new(),
    );
    let bad_type = make_ticket_type(&mut env, [0x12u8; 32]); // Not hash(input[0] || 0)
    let bad_id_tx = TransactionBuilder::default()
        .input(CellInput::new_builder().previous_output(funding_op).build())
        .output(
            CellOutput::new_builder()
                .capacity(CAP_250)
                .lock(env.organizer_lock.clone())
                .type_(Some(bad_type).pack())
                .build(),
        )
        .output_data(Bytes::from(old_state.encode().unwrap().to_vec()).pack())
        .build();
    let bad_id_tx = env.ctx.complete_tx(bad_id_tx);
    let err_type_id = env.ctx.verify_tx(&bad_id_tx, MAX_CYCLES).expect_err("forged Type ID must fail");
    assert_script_error(err_type_id, "Outputs[0].Type", 12);

    println!("[TS10] reject_destruction (code 11) & forged_type_id (code 12) PASS");
}
