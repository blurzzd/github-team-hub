use serde::Serialize;
use thiserror::Error;

/// Structured error type serialized across the Tauri IPC boundary.
#[derive(Debug, Error)]
pub enum AppError {
    #[error("Secure storage error: {0}")]
    Storage(String),

    #[error("OAuth flow error: {0}")]
    OAuth(String),

    #[error("Notification error: {0}")]
    Notification(String),

    #[error("Invalid URL or external open failed: {0}")]
    ExternalUrl(String),

    #[error("I/O error: {0}")]
    Io(#[from] std::io::Error),

    #[error("Serialization error: {0}")]
    Serde(#[from] serde_json::Error),
}

impl Serialize for AppError {
    fn serialize<S>(&self, serializer: S) -> Result<S::Ok, S::Error>
    where
        S: serde::Serializer,
    {
        serializer.serialize_str(&self.to_string())
    }
}

pub type AppResult<T> = Result<T, AppError>;
