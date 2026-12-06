//! EZ PICKER full window: show/hide helpers and the "close = hide to tray" behavior.
use tauri::{AppHandle, Manager, WindowEvent};

pub fn show(app: &AppHandle) {
    if let Some(win) = app.get_webview_window("app") {
        let _ = win.unminimize();
        let _ = win.show();
        let _ = win.set_focus();
    }
}

/// Closing the window hides it instead, so the tray menu can bring it back.
pub fn install(app: &AppHandle) {
    if let Some(win) = app.get_webview_window("app") {
        let win_clone = win.clone();
        win.on_window_event(move |event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                let _ = win_clone.hide();
            }
        });
    }
}

#[tauri::command]
pub fn open_ez_picker(app: AppHandle) {
    show(&app);
}
