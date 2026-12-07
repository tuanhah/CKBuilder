use ckb_std::error::SysError;

#[repr(i8)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Error {
    InvalidDataLength = 5,
    InvalidIncrement = 6,
    InvalidInitialization = 7,
    CounterDestruction = 8,
    InvalidCellCount = 9,
    ArithmeticOverflow = 10,
    SyscallFailed = 11,
}

impl From<SysError> for Error {
    fn from(_err: SysError) -> Self {
        Error::SyscallFailed
    }
}
