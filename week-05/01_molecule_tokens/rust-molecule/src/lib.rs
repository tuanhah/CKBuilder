#![no_std]

//! Minimal Molecule table encoder/decoder for `TicketState` (schema/ticket.mol).
//! Wire format (standard Molecule table, 4 fields, total_size = 93 bytes):
//!   [0..4]   total_size (u32 LE = 93)
//!   [4..8]   offset_0 = 20 (spore_id: [u8; 32])
//!   [8..12]  offset_1 = 52 (organizer_lock_hash: [u8; 32])
//!   [12..16] offset_2 = 84 (event_id: u64 LE)
//!   [16..20] offset_3 = 92 (status: u8, 0 = Valid, 1 = Used)
//!   [20..52] spore_id
//!   [52..84] organizer_lock_hash
//!   [84..92] event_id
//!   [92..93] status

pub const TICKET_STATUS_VALID: u8 = 0;
pub const TICKET_STATUS_USED: u8 = 1;

pub const HEADER_SIZE: usize = 20;
pub const TICKET_STATE_BYTES: usize = 93;

const OFFSET_SPORE_ID: u32 = 20;
const OFFSET_ORGANIZER: u32 = 52;
const OFFSET_EVENT_ID: u32 = 84;
const OFFSET_STATUS: u32 = 92;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CodecError {
    InvalidLength,
    InvalidTotalSize,
    InvalidOffsets,
    InvalidStatus,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct TicketState {
    pub spore_id: [u8; 32],
    pub organizer_lock_hash: [u8; 32],
    pub event_id: u64,
    pub status: u8,
}

impl TicketState {
    pub fn encode(&self) -> Result<[u8; TICKET_STATE_BYTES], CodecError> {
        if self.status != TICKET_STATUS_VALID && self.status != TICKET_STATUS_USED {
            return Err(CodecError::InvalidStatus);
        }

        let mut out = [0u8; TICKET_STATE_BYTES];
        out[0..4].copy_from_slice(&(TICKET_STATE_BYTES as u32).to_le_bytes());
        out[4..8].copy_from_slice(&OFFSET_SPORE_ID.to_le_bytes());
        out[8..12].copy_from_slice(&OFFSET_ORGANIZER.to_le_bytes());
        out[12..16].copy_from_slice(&OFFSET_EVENT_ID.to_le_bytes());
        out[16..20].copy_from_slice(&OFFSET_STATUS.to_le_bytes());
        out[20..52].copy_from_slice(&self.spore_id);
        out[52..84].copy_from_slice(&self.organizer_lock_hash);
        out[84..92].copy_from_slice(&self.event_id.to_le_bytes());
        out[92] = self.status;
        Ok(out)
    }

    pub fn decode(bytes: &[u8]) -> Result<Self, CodecError> {
        if bytes.len() != TICKET_STATE_BYTES {
            return Err(CodecError::InvalidLength);
        }

        let total_size = u32::from_le_bytes(bytes[0..4].try_into().unwrap());
        if total_size as usize != TICKET_STATE_BYTES {
            return Err(CodecError::InvalidTotalSize);
        }

        let o0 = u32::from_le_bytes(bytes[4..8].try_into().unwrap());
        let o1 = u32::from_le_bytes(bytes[8..12].try_into().unwrap());
        let o2 = u32::from_le_bytes(bytes[12..16].try_into().unwrap());
        let o3 = u32::from_le_bytes(bytes[16..20].try_into().unwrap());
        if o0 != OFFSET_SPORE_ID
            || o1 != OFFSET_ORGANIZER
            || o2 != OFFSET_EVENT_ID
            || o3 != OFFSET_STATUS
        {
            return Err(CodecError::InvalidOffsets);
        }

        let status = bytes[92];
        if status != TICKET_STATUS_VALID && status != TICKET_STATUS_USED {
            return Err(CodecError::InvalidStatus);
        }

        let mut spore_id = [0u8; 32];
        spore_id.copy_from_slice(&bytes[20..52]);

        let mut organizer_lock_hash = [0u8; 32];
        organizer_lock_hash.copy_from_slice(&bytes[52..84]);

        let event_id = u64::from_le_bytes(bytes[84..92].try_into().unwrap());

        Ok(Self {
            spore_id,
            organizer_lock_hash,
            event_id,
            status,
        })
    }
}

#[cfg(test)]
mod tests {
    extern crate std;
    use super::*;
    use std::format;
    use std::string::String;

    fn to_hex(bytes: &[u8]) -> String {
        let mut s = String::from("0x");
        for b in bytes {
            s.push_str(&format!("{:02x}", b));
        }
        s
    }

    #[test]
    fn round_trip_valid_and_used() {
        let sample = TicketState {
            spore_id: [0x11; 32],
            organizer_lock_hash: [0x22; 32],
            event_id: 20260501,
            status: TICKET_STATUS_VALID,
        };
        let encoded = sample.encode().expect("encode valid");
        assert_eq!(encoded.len(), TICKET_STATE_BYTES);
        let decoded = TicketState::decode(&encoded).expect("decode valid");
        assert_eq!(decoded, sample);

        // Print deterministic hex vector for TypeScript cross-language verification
        std::println!("RUST_VECTOR_HEX={}", to_hex(&encoded));

        let used = TicketState {
            status: TICKET_STATUS_USED,
            ..sample
        };
        let encoded_used = used.encode().expect("encode used");
        assert_eq!(TicketState::decode(&encoded_used).expect("decode used"), used);
    }

    #[test]
    fn rejects_malformed_data() {
        let sample = TicketState {
            spore_id: [0xaa; 32],
            organizer_lock_hash: [0xbb; 32],
            event_id: 42,
            status: TICKET_STATUS_VALID,
        };
        let valid = sample.encode().unwrap();

        // Truncated bytes
        assert_eq!(TicketState::decode(&valid[..40]), Err(CodecError::InvalidLength));

        // Corrupt total_size header
        let mut bad_total = valid;
        bad_total[0..4].copy_from_slice(&100u32.to_le_bytes());
        assert_eq!(TicketState::decode(&bad_total), Err(CodecError::InvalidTotalSize));

        // Corrupt field offset
        let mut bad_offset = valid;
        bad_offset[8..12].copy_from_slice(&40u32.to_le_bytes());
        assert_eq!(TicketState::decode(&bad_offset), Err(CodecError::InvalidOffsets));

        // Invalid status enum value
        let mut bad_status = valid;
        bad_status[92] = 2;
        assert_eq!(TicketState::decode(&bad_status), Err(CodecError::InvalidStatus));
    }
}
