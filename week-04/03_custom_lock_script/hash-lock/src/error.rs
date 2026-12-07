use ckb_std::error::SysError;

#[repr(i8)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Error {
    InvalidArgsLength = 5,
    MissingWitness = 6,
    EmptyPreimage = 7,
    InvalidWitnessFormat = 8,
    HashMismatch = 9,
    SyscallFailed = 10,
}

impl Error {
    pub fn from_witness_error(err: SysError) -> Self {
        match err {
            SysError::IndexOutOfBound => Error::MissingWitness,
            SysError::Encoding => Error::InvalidWitnessFormat,
            _ => Error::SyscallFailed,
        }
    }
}

impl From<SysError> for Error {
    fn from(_err: SysError) -> Self {
        Error::SyscallFailed
    }
}
