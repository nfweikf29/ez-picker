//! "Pin" flag for the mini popup: while pinned it ignores click-away-to-hide.
use std::sync::atomic::{AtomicBool, Ordering};

static PINNED: AtomicBool = AtomicBool::new(false);

pub fn is_pinned() -> bool {
    PINNED.load(Ordering::Relaxed)
}

#[tauri::command]
pub fn set_palette_pinned(pinned: bool) {
    PINNED.store(pinned, Ordering::Relaxed);
}
