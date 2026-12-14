use ckb_std::error::SysError;

#[repr(i8)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Error {
    MalformedData = 5,
    InvalidStateTransition = 6,
    DuplicateCheckIn = 7,
    Unauthorized = 8,
    IdentityModified = 9,
    MissingBoundSpore = 10,
    InvalidCellStructure = 11,
    TypeIdError = 12,
    SyscallFailed = 13,
}

impl From<SysError> for Error {
    fn from(_err: SysError) -> Self {
        Error::SyscallFailed
    }
}
