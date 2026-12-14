#![no_std]
#![no_main]

mod error;

use ckb_std::{
    ckb_constants::Source,
    default_alloc, entry,
    error::SysError,
    high_level::{load_cell_data, load_cell_lock_hash, load_cell_type, load_script},
    syscalls,
    type_id::check_type_id,
};
use error::Error;
use ticket_molecule::{TICKET_STATUS_USED, TICKET_STATUS_VALID, TicketState};

entry!(main);
default_alloc!();

fn count_cells(source: Source) -> Result<usize, Error> {
    let mut count = 0usize;
    let mut empty = [0u8; 0];
    loop {
        match syscalls::load_cell_data(&mut empty, 0, count, source) {
            Ok(_) | Err(SysError::LengthNotEnough(_)) => {
                count = count.checked_add(1).ok_or(Error::InvalidCellStructure)?;
            }
            Err(SysError::IndexOutOfBound) => return Ok(count),
            Err(_) => return Err(Error::SyscallFailed),
        }
    }
}

fn load_ticket_state(index: usize, source: Source) -> Result<TicketState, Error> {
    let data = load_cell_data(index, source).map_err(|_| Error::SyscallFailed)?;
    TicketState::decode(&data).map_err(|_| Error::MalformedData)
}

/// Checks whether at least one transaction input is unlocked by `organizer_lock_hash`.
fn has_organizer_input(organizer_lock_hash: &[u8; 32]) -> Result<bool, Error> {
    let mut i = 0usize;
    loop {
        match load_cell_lock_hash(i, Source::Input) {
            Ok(hash) => {
                if &hash == organizer_lock_hash {
                    return Ok(true);
                }
                i += 1;
            }
            Err(SysError::IndexOutOfBound) => return Ok(false),
            Err(_) => return Err(Error::SyscallFailed),
        }
    }
}

/// Checks whether a cell whose Type Script args match `spore_id` is present
/// in either CellDeps (read-only proof of live Spore) or Inputs (co-spent Spore).
fn has_bound_spore(spore_id: &[u8; 32]) -> Result<bool, Error> {
    for source in [Source::CellDep, Source::Input] {
        let mut i = 0usize;
        loop {
            match load_cell_type(i, source) {
                Ok(Some(type_script)) => {
                    let args = type_script.args().raw_data();
                    if args.len() == 32 && args.as_ref() == spore_id {
                        return Ok(true);
                    }
                    i += 1;
                }
                Ok(None) => {
                    i += 1;
                }
                Err(SysError::IndexOutOfBound) => break,
                Err(_) => return Err(Error::SyscallFailed),
            }
        }
    }
    Ok(false)
}

fn validate() -> Result<(), Error> {
    // 1. Enforce 32-byte Type ID in script.args for unique ticket state identity
    let script = load_script().map_err(|_| Error::SyscallFailed)?;
    if script.args().raw_data().len() != 32 {
        return Err(Error::TypeIdError);
    }
    check_type_id(0, 32).map_err(|_| Error::TypeIdError)?;

    let group_inputs = count_cells(Source::GroupInput)?;
    let group_outputs = count_cells(Source::GroupOutput)?;

    match (group_inputs, group_outputs) {
        // Creation: 0 -> 1
        (0, 1) => {
            let state = load_ticket_state(0, Source::GroupOutput)?;
            if state.status != TICKET_STATUS_VALID {
                return Err(Error::InvalidStateTransition);
            }
            if state.spore_id == [0u8; 32] || state.organizer_lock_hash == [0u8; 32] {
                return Err(Error::IdentityModified);
            }
            if !has_organizer_input(&state.organizer_lock_hash)? {
                return Err(Error::Unauthorized);
            }
            Ok(())
        }
        // Check-in transition: 1 -> 1 (Valid -> Used)
        (1, 1) => {
            let old = load_ticket_state(0, Source::GroupInput)?;
            let new = load_ticket_state(0, Source::GroupOutput)?;

            // Immutable ticket identity fields
            if new.spore_id != old.spore_id
                || new.organizer_lock_hash != old.organizer_lock_hash
                || new.event_id != old.event_id
            {
                return Err(Error::IdentityModified);
            }

            // Once Used, ticket can never be checked in again or reset to Valid
            if old.status == TICKET_STATUS_USED {
                return Err(Error::DuplicateCheckIn);
            }
            if old.status != TICKET_STATUS_VALID || new.status != TICKET_STATUS_USED {
                return Err(Error::InvalidStateTransition);
            }

            // Explicit authorization: organizer must sign an input in this transaction
            if !has_organizer_input(&old.organizer_lock_hash)? {
                return Err(Error::Unauthorized);
            }

            // Asset binding: the linked Spore cell must be referenced in CellDeps or Inputs
            if !has_bound_spore(&old.spore_id)? {
                return Err(Error::MissingBoundSpore);
            }

            Ok(())
        }
        // Destruction (1 -> 0) or unsupported cell counts are rejected
        _ => Err(Error::InvalidCellStructure),
    }
}

fn main() -> i8 {
    match validate() {
        Ok(()) => 0,
        Err(err) => err as i8,
    }
}
