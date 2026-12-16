use crate::error::{AppError, AppResult};
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};

const KEYRING_SERVICE: &str = "com.githubteamhub.desktop";
const SESSION_KEYRING_USER: &str = "session_token_bundle";

/// Stored desktop session bundle (never contains GitHub client secrets or Supabase service keys).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct StoredSession {
    pub access_token: String,
    pub supabase_access_token: String,
    pub expires_at: i64,
    pub user_id: String,
}

/// Persisted local desktop preferences.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct DesktopSettings {
    pub theme: String,
    pub native_notifications: bool,
    pub launch_at_login: bool,
    pub active_workspace_id: Option<String>,
    pub compact_mode: bool,
}

impl Default for DesktopSettings {
    fn default() -> Self {
        Self {
            theme: "dark".to_string(),
            native_notifications: true,
            launch_at_login: false,
            active_workspace_id: None,
            compact_mode: false,
        }
    }
}

/// Saves the authenticated session into the OS keychain (macOS Keychain / Windows Credential Manager).
pub fn save_session_keyring(session: &StoredSession) -> AppResult<()> {
    let payload = serde_json::to_string(session)?;
    let entry = keyring::Entry::new(KEYRING_SERVICE, SESSION_KEYRING_USER)
        .map_err(|e| AppError::Storage(e.to_string()))?;
    entry
        .set_password(&payload)
        .map_err(|e| AppError::Storage(e.to_string()))
}

/// Loads the authenticated session from the OS keychain, returning `Ok(None)` if not present.
pub fn load_session_keyring() -> AppResult<Option<StoredSession>> {
    let entry = keyring::Entry::new(KEYRING_SERVICE, SESSION_KEYRING_USER)
        .map_err(|e| AppError::Storage(e.to_string()))?;
    match entry.get_password() {
        Ok(raw) => {
            let parsed: StoredSession = serde_json::from_str(&raw)?;
            Ok(Some(parsed))
        }
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(e) => Err(AppError::Storage(e.to_string())),
    }
}

/// Deletes the authenticated session from the OS keychain.
pub fn clear_session_keyring() -> AppResult<()> {
    let entry = keyring::Entry::new(KEYRING_SERVICE, SESSION_KEYRING_USER)
        .map_err(|e| AppError::Storage(e.to_string()))?;
    match entry.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(AppError::Storage(e.to_string())),
    }
}

/// Reads desktop settings JSON from the given config directory.
pub fn load_settings_from_dir(dir: &Path) -> AppResult<DesktopSettings> {
    let path = settings_file_path(dir);
    if !path.exists() {
        return Ok(DesktopSettings::default());
    }
    let contents = fs::read_to_string(path)?;
    let settings: DesktopSettings = serde_json::from_str(&contents)?;
    Ok(settings)
}

/// Persists desktop settings JSON atomically into the given config directory.
pub fn save_settings_to_dir(dir: &Path, settings: &DesktopSettings) -> AppResult<()> {
    fs::create_dir_all(dir)?;
    let path = settings_file_path(dir);
    let tmp_path = dir.join("settings.json.tmp");
    let contents = serde_json::to_string_pretty(settings)?;
    fs::write(&tmp_path, contents)?;
    fs::rename(&tmp_path, &path)?;
    Ok(())
}

fn settings_file_path(dir: &Path) -> PathBuf {
    dir.join("settings.json")
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[test]
    fn settings_roundtrip_and_default() {
        let dir = tempdir().expect("tempdir");
        let default_settings = load_settings_from_dir(dir.path()).expect("default");
        assert_eq!(default_settings, DesktopSettings::default());

        let updated = DesktopSettings {
            theme: "light".to_string(),
            native_notifications: false,
            launch_at_login: true,
            active_workspace_id: Some("ws-123".to_string()),
            compact_mode: true,
        };
        save_settings_to_dir(dir.path(), &updated).expect("save");
        let loaded = load_settings_from_dir(dir.path()).expect("load");
        assert_eq!(loaded, updated);
    }

    #[test]
    fn stored_session_serialization() {
        let session = StoredSession {
            access_token: "jwt-abc".to_string(),
            supabase_access_token: "sb-xyz".to_string(),
            expires_at: 1_900_000_000,
            user_id: "user-1".to_string(),
        };
        let raw = serde_json::to_string(&session).expect("serialize");
        let decoded: StoredSession = serde_json::from_str(&raw).expect("deserialize");
        assert_eq!(decoded, session);
    }
}
