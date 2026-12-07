#![no_std]
#![no_main]

mod error;

use alloc::string::String;
use ckb_std::{
    ckb_types::prelude::Unpack,
    debug, default_alloc, entry,
    high_level::load_script,
};
use core::fmt::Write;
use error::Error;

const EXPECTED_VALUE: u32 = 2026;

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

fn validate() -> Result<(), Error> {
    let script = load_script().map_err(|err| {
        debug!("Failure reason: load_script syscall failed ({:?})", err);
        Error::LoadScriptFailed
    })?;

    let args: alloc::vec::Vec<u8> = script.args().unpack();
    let args_hex = format_hex(&args);
    debug!("Script args: {} (length: {} bytes)", args_hex, args.len());

    let raw_bytes: [u8; 4] = args.as_slice().try_into().map_err(|_| {
        debug!(
            "Validation result: REJECTED — Failure reason: expected 4 bytes, got {} bytes",
            args.len()
        );
        Error::InvalidArgsLength
    })?;

    let decoded = u32::from_le_bytes(raw_bytes);
    debug!("Decoded u32 (little-endian): {}", decoded);

    if decoded != EXPECTED_VALUE {
        debug!(
            "Validation result: REJECTED — Failure reason: expected {}, got {}",
            EXPECTED_VALUE, decoded
        );
        return Err(Error::InvalidArgsValue);
    }

    debug!("Validation result: ACCEPTED (decoded value matches {})", EXPECTED_VALUE);
    Ok(())
}

fn main() -> i8 {
    match validate() {
        Ok(()) => 0,
        Err(err) => err as i8,
    }
}
