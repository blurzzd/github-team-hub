use crate::error::{AppError, AppResult};
use crate::notifications::send_system_notification;
use crate::oauth::{
    bind_loopback_listener, generate_pkce_pair, wait_for_loopback_callback, OAuthCallbackResult,
    PkcePair,
};
use crate::storage::{
    clear_session_keyring, load_session_keyring, load_settings_from_dir, save_session_keyring,
    save_settings_to_dir, DesktopSettings, StoredSession,
};
use serde::Serialize;
use std::collections::HashMap;
use std::sync::Arc;
use tauri::{AppHandle, Manager, State};
use tauri_plugin_opener::OpenerExt;
use tokio::net::TcpListener;
use tokio::sync::Mutex;

#[derive(Default)]
pub struct PendingOAuthState {
    pub listeners: Arc<Mutex<HashMap<String, TcpListener>>>,
}

#[derive(Debug, Serialize)]
pub struct PreparedOAuthSession {
    pub session_id: String,
    pub redirect_uri: String,
    pub pkce: PkcePair,
}

#[derive(Debug, Serialize)]
pub struct DesktopAppInfo {
    pub name: String,
    pub version: String,
    pub os: String,
    pub arch: String,
}

/// Prepares a local PKCE S256 pair and binds a localhost loopback OAuth listener.
#[tauri::command]
pub async fn prepare_github_oauth(
    state: State<'_, PendingOAuthState>,
) -> AppResult<PreparedOAuthSession> {
    let pkce = generate_pkce_pair();
    let (listener, redirect_uri) = bind_loopback_listener().await?;
    let session_id = format!("oauth-{}", pkce.code_challenge.chars().take(12).collect::<String>());
    state
        .listeners
        .lock()
        .await
        .insert(session_id.clone(), listener);

    Ok(PreparedOAuthSession {
        session_id,
        redirect_uri,
        pkce,
    })
}

/// Waits for the browser OAuth callback on the previously prepared loopback listener.
#[tauri::command]
pub async fn await_github_oauth_callback(
    session_id: String,
    timeout_secs: Option<u64>,
    state: State<'_, PendingOAuthState>,
) -> AppResult<OAuthCallbackResult> {
    let listener = state
        .listeners
        .lock()
        .await
        .remove(&session_id)
        .ok_or_else(|| AppError::OAuth("No active OAuth listener for session".to_string()))?;

    wait_for_loopback_callback(listener, timeout_secs.unwrap_or(180)).await
}

#[tauri::command]
pub fn save_session(session: StoredSession) -> AppResult<()> {
    save_session_keyring(&session)
}

#[tauri::command]
pub fn load_session() -> AppResult<Option<StoredSession>> {
    load_session_keyring()
}

#[tauri::command]
pub fn clear_session() -> AppResult<()> {
    clear_session_keyring()
}

#[tauri::command]
pub fn get_settings(app: AppHandle) -> AppResult<DesktopSettings> {
    let dir = app
        .path()
        .app_config_dir()
        .map_err(|e| AppError::Storage(e.to_string()))?;
    load_settings_from_dir(&dir)
}

#[tauri::command]
pub fn save_settings(app: AppHandle, settings: DesktopSettings) -> AppResult<()> {
    let dir = app
        .path()
        .app_config_dir()
        .map_err(|e| AppError::Storage(e.to_string()))?;
    save_settings_to_dir(&dir, &settings)
}

#[tauri::command]
pub fn send_native_notification(app: AppHandle, title: String, body: String) -> AppResult<()> {
    send_system_notification(&app, &title, &body)
}

#[tauri::command]
pub fn open_external_url(app: AppHandle, url: String) -> AppResult<()> {
    let parsed = url::Url::parse(&url).map_err(|e| AppError::ExternalUrl(e.to_string()))?;
    if parsed.scheme() != "https" && parsed.scheme() != "http" {
        return Err(AppError::ExternalUrl(
            "Only http and https URLs are allowed".to_string(),
        ));
    }
    app.opener()
        .open_url(parsed.as_str(), None::<&str>)
        .map_err(|e| AppError::ExternalUrl(e.to_string()))
}

#[tauri::command]
pub fn get_app_info() -> DesktopAppInfo {
    DesktopAppInfo {
        name: "GitHub Team Hub".to_string(),
        version: env!("CARGO_PKG_VERSION").to_string(),
        os: std::env::consts::OS.to_string(),
        arch: std::env::consts::ARCH.to_string(),
    }
}
