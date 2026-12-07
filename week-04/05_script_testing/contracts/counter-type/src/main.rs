#![no_std]
#![no_main]

mod error;

use ckb_std::{
    ckb_constants::Source,
    debug, default_alloc, entry,
    error::SysError,
    high_level::load_cell_data,
    syscalls,
};
use error::Error;

const COUNTER_BYTES: usize = 8;

entry!(main);
default_alloc!();

fn count_group_cells(source: Source) -> Result<usize, Error> {
    let mut count = 0usize;
    let mut empty = [0u8; 0];
    loop {
        match syscalls::load_cell_data(&mut empty, 0, count, source) {
            Ok(_) | Err(SysError::LengthNotEnough(_)) => {
                count = count.checked_add(1).ok_or(Error::ArithmeticOverflow)?;
            }
            Err(SysError::IndexOutOfBound) => return Ok(count),
            Err(err) => {
                debug!("Failure reason: syscall error while counting group cells ({:?})", err);
                return Err(Error::SyscallFailed);
            }
        }
    }
}

fn load_counter_value(index: usize, source: Source, label: &str) -> Result<u64, Error> {
    let data = load_cell_data(index, source).map_err(|err| {
        debug!("Failure reason: failed to load {} cell data ({:?})", label, err);
        Error::SyscallFailed
    })?;

    debug!("{} data length: {} bytes", label, data.len());

    let raw: [u8; COUNTER_BYTES] = data.as_slice().try_into().map_err(|_| {
        debug!(
            "Validation result: REJECTED — Failure reason: {} data must be 8 bytes, got {} bytes",
            label,
            data.len()
        );
        Error::InvalidDataLength
    })?;

    Ok(u64::from_le_bytes(raw))
}

fn validate() -> Result<(), Error> {
    let group_inputs = count_group_cells(Source::GroupInput)?;
    let group_outputs = count_group_cells(Source::GroupOutput)?;
    debug!(
        "Type group cell counts — GroupInput: {}, GroupOutput: {}",
        group_inputs, group_outputs
    );

    match (group_inputs, group_outputs) {
        (0, 1) => {
            debug!("Detected operation: Initialization");
            let new_value = load_counter_value(0, Source::GroupOutput, "Output")?;
            debug!("New counter value: {}", new_value);

            if new_value != 0 {
                debug!(
                    "Validation result: REJECTED — Failure reason: initialization value must be 0, got {}",
                    new_value
                );
                return Err(Error::InvalidInitialization);
            }

            debug!("Validation result: ACCEPTED (counter initialized to 0)");
            Ok(())
        }
        (1, 1) => {
            debug!("Detected operation: Update");
            let old_value = load_counter_value(0, Source::GroupInput, "Input")?;
            let new_value = load_counter_value(0, Source::GroupOutput, "Output")?;
            debug!("Previous counter value: {}", old_value);
            debug!("New counter value: {}", new_value);

            let expected = match old_value.checked_add(1) {
                Some(next) => next,
                None => {
                    debug!(
                        "Validation result: REJECTED — Failure reason: arithmetic overflow incrementing u64::MAX ({})",
                        old_value
                    );
                    return Err(Error::ArithmeticOverflow);
                }
            };
            debug!("Expected next value: {}", expected);

            if new_value != expected {
                debug!(
                    "Validation result: REJECTED — Failure reason: invalid state transition from {} to {} (expected {})",
                    old_value, new_value, expected
                );
                return Err(Error::InvalidIncrement);
            }

            debug!(
                "Validation result: ACCEPTED (counter incremented from {} to {})",
                old_value, new_value
            );
            Ok(())
        }
        (1, 0) => {
            debug!("Detected operation: Destruction");
            if let Ok(old_value) = load_counter_value(0, Source::GroupInput, "Input") {
                debug!("Previous counter value: {}", old_value);
            }
            debug!("Validation result: REJECTED — Failure reason: counter destruction is not allowed");
            Err(Error::CounterDestruction)
        }
        _ => {
            debug!("Detected operation: Invalid group structure");
            debug!(
                "Validation result: REJECTED — Failure reason: unsupported group cell counts (inputs={}, outputs={})",
                group_inputs, group_outputs
            );
            Err(Error::InvalidCellCount)
        }
    }
}

fn main() -> i8 {
    match validate() {
        Ok(()) => 0,
        Err(err) => err as i8,
    }
}
