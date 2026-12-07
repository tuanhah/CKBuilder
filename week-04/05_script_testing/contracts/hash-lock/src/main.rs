#![no_std]
#![no_main]

mod error;

use alloc::{string::String, vec::Vec};
use blake2b_ref::Blake2bBuilder;
use ckb_std::{
    ckb_constants::Source,
    ckb_types::prelude::Unpack,
    debug, default_alloc, entry,
    high_level::{load_script, load_witness_args},
};
use core::fmt::Write;
use error::Error;

const CKB_HASH_PERSONALIZATION: &[u8] = b"ckb-default-hash";
const HASH_LEN: usize = 32;

entry!(main);
default_alloc!();

fn format_hex(bytes: &[u8]) -> String {
    let mut hex = String::with_capacity(2 + bytes.len() * 2);
    hex.push_str("0x");
    for byte in bytes {
        let _ = write!(&mut hex, "{:02x}", byte);
    }
    hex
}

fn ckb_blake2b_256(data: &[u8]) -> [u8; HASH_LEN] {
    let mut hasher = Blake2bBuilder::new(HASH_LEN)
        .personal(CKB_HASH_PERSONALIZATION)
        .build();
    hasher.update(data);
    let mut hash = [0u8; HASH_LEN];
    hasher.finalize(&mut hash);
    hash
}

fn validate() -> Result<(), Error> {
    let script = load_script().map_err(|err| {
        debug!("Failure reason: load_script syscall failed ({:?})", err);
        Error::SyscallFailed
    })?;

    let args: Vec<u8> = script.args().unpack();
    debug!("Script args length: {} bytes", args.len());

    let expected_hash: [u8; HASH_LEN] = args.as_slice().try_into().map_err(|_| {
        debug!(
            "Validation result: REJECTED — Failure reason: expected 32-byte hash in args, got {} bytes",
            args.len()
        );
        Error::InvalidArgsLength
    })?;
    debug!("Expected hash: {}", format_hex(&expected_hash));

    let witness_args = load_witness_args(0, Source::GroupInput).map_err(|err| {
        let mapped = Error::from_witness_error(err);
        match mapped {
            Error::MissingWitness => {
                debug!("Witness available: false | Validation result: REJECTED — Failure reason: missing witness at GroupInput[0]");
            }
            Error::InvalidWitnessFormat => {
                debug!("Witness available: true | Validation result: REJECTED — Failure reason: malformed WitnessArgs Molecule encoding");
            }
            _ => {
                debug!("Validation result: REJECTED — Failure reason: load_witness_args syscall failed ({:?})", err);
            }
        }
        mapped
    })?;
    debug!("Witness available: true (WitnessArgs decoded)");

    let lock_field = match witness_args.lock().to_opt() {
        Some(bytes) => bytes,
        None => {
            debug!(
                "Preimage length: 0 bytes | Validation result: REJECTED — Failure reason: WitnessArgs.lock is missing"
            );
            return Err(Error::EmptyPreimage);
        }
    };

    let preimage: Vec<u8> = lock_field.unpack();
    debug!("Preimage length: {} bytes", preimage.len());
    if preimage.is_empty() {
        debug!(
            "Validation result: REJECTED — Failure reason: WitnessArgs.lock preimage is empty"
        );
        return Err(Error::EmptyPreimage);
    }

    let computed_hash = ckb_blake2b_256(&preimage);
    debug!("Computed hash: {}", format_hex(&computed_hash));

    if computed_hash != expected_hash {
        debug!("Validation result: REJECTED — Failure reason: computed Blake2b-256 hash does not match script args");
        return Err(Error::HashMismatch);
    }

    debug!("Validation result: ACCEPTED (preimage hash matches script args)");
    Ok(())
}

fn main() -> i8 {
    match validate() {
        Ok(()) => 0,
        Err(err) => err as i8,
    }
}
