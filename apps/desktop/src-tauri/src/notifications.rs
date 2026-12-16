use crate::error::{AppError, AppResult};
use tauri::AppHandle;
use tauri_plugin_notification::NotificationExt;

/// Sends a native OS notification on macOS or Windows via Tauri's notification plugin.
pub fn send_system_notification(app: &AppHandle, title: &str, body: &str) -> AppResult<()> {
    app.notification()
        .builder()
        .title(title)
        .body(body)
        .show()
        .map_err(|e| AppError::Notification(e.to_string()))
}
