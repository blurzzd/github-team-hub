pub mod commands;
pub mod error;
pub mod notifications;
pub mod oauth;
pub mod storage;

use commands::PendingOAuthState;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_deep_link::init())
        .manage(PendingOAuthState::default())
        .invoke_handler(tauri::generate_handler![
            commands::prepare_github_oauth,
            commands::await_github_oauth_callback,
            commands::save_session,
            commands::load_session,
            commands::clear_session,
            commands::get_settings,
            commands::save_settings,
            commands::send_native_notification,
            commands::open_external_url,
            commands::get_app_info,
        ])
        .run(tauri::generate_context!())
        .expect("error while running GitHub Team Hub desktop application");
}
