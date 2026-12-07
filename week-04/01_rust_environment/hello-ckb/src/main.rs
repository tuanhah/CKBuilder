#![no_std]
#![no_main]

use ckb_std::{debug, default_alloc, entry};

entry!(main);
default_alloc!();

fn main() -> i8 {
    debug!("Hello CKB from Rust! (CKBuilder Week 04 - Exercise 01)");
    0
}
