//! Live color follow: while an EZ PICKER window is visible, ask CSP for its brush
//! color about twice a second and emit `color-update` only when it changed.
use std::{
    sync::atomic::{AtomicU64, Ordering},
    thread,
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};

use tauri::{AppHandle, Manager, State};

use crate::state::AppState;

static LAST_SEND_MS: AtomicU64 = AtomicU64::new(0);

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

/// Called whenever EZ PICKER sends a color to CSP, so polling stays quiet while you drag.
pub fn note_send() {
    LAST_SEND_MS.store(now_ms(), Ordering::Relaxed);
}

fn any_window_visible(app: &AppHandle) -> bool {
    ["app", "main"].iter().any(|label| {
        app.get_webview_window(label)
            .and_then(|w| w.is_visible().ok())
            .unwrap_or(false)
    })
}

pub fn start(app: AppHandle) {
    thread::spawn(move || {
        crate::debug_log::line("color watcher started");
        let mut last: Option<((u8, u8, u8), u8)> = None;
        let mut pause = Duration::from_millis(500);
        loop {
            thread::sleep(pause);
            pause = Duration::from_millis(500);
            if !any_window_visible(&app) {
                continue;
            }
            if now_ms().saturating_sub(LAST_SEND_MS.load(Ordering::Relaxed)) < 1500 {
                continue;
            }
            let state: State<'_, AppState> = app.state();
            let started = Instant::now();
            let sample = {
                // Never block the UI: skip this tick if something else holds the connection.
                let Ok(mut slot) = state.csp.try_lock() else {
                    continue;
                };
                match slot.as_mut() {
                    Some(conn) if conn.connected => {
                        conn.get_color_rgb().map(|rgb| (rgb, conn.color_index()))
                    }
                    _ => None,
                }
            };
            // A slow or failed answer means CSP is busy: back off so we never hold the lock for long.
            if sample.is_none() || started.elapsed() > Duration::from_millis(400) {
                pause = Duration::from_secs(2);
            }
            if let Some((rgb, idx)) = sample {
                if last != Some((rgb, idx)) {
                    last = Some((rgb, idx));
                    crate::debug_log::line(&format!("watcher: color changed -> {rgb:?} slot {idx}"));
                    crate::commands::emit_color(&app, rgb, idx);
                }
            }
        }
    });
}
