use ckb_std::error::SysError;

#[repr(i8)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Error {
    InvalidArgsLength = 5,
    InvalidArgsValue = 6,
    LoadScriptFailed = 7,
}

impl From<SysError> for Error {
    fn from(_err: SysError) -> Self {
        Error::LoadScriptFailed
    }
}
