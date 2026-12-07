//! Tiny diagnostic log written beside the app (`ez-debug.log`). Capped so it can't grow without bound.
use std::{
    fs::OpenOptions,
    io::Write,
    sync::Mutex,
    time::{SystemTime, UNIX_EPOCH},
};

static LINES: Mutex<u32> = Mutex::new(0);
const MAX_LINES_PER_RUN: u32 = 800;

pub fn line(msg: &str) {
    let Some(dir) = crate::settings::exe_dir() else {
        return;
    };
    let path = dir.join("ez-debug.log");
    let Ok(mut count) = LINES.lock() else {
        return;
    };
    if *count >= MAX_LINES_PER_RUN {
        return;
    }
    *count += 1;
    // Start a fresh file at the beginning of a run if the old one got large.
    if *count == 1 {
        if let Ok(meta) = std::fs::metadata(&path) {
            if meta.len() > 300_000 {
                let _ = std::fs::remove_file(&path);
            }
        }
    }
    if let Ok(mut f) = OpenOptions::new().create(true).append(true).open(&path) {
        let secs = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_secs())
            .unwrap_or(0);
        let _ = writeln!(f, "[{secs}] {msg}");
    }
}
