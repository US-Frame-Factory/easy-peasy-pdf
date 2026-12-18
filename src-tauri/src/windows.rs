//! More than one window: tabs dragged out of a window open in a new one (or move to the
//! window they are dropped on). Each window tells us which files it has: opening a file
//! that another window has switches to that window, and windows that share a file keep
//! each other's markups up to date (events between the pages).

use std::collections::HashMap;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;
use tauri::{Emitter, Manager, PhysicalPosition, PhysicalSize, WebviewUrl, WebviewWindowBuilder};

#[derive(Default)]
pub struct Windows {
    /// Window label -> paths of the files it has open.
    files: Mutex<HashMap<String, Vec<String>>>,
    /// Window label -> tabs handed to it, picked up when its page starts.
    handoffs: Mutex<HashMap<String, String>>,
    seq: AtomicU64,
}

fn same_path(a: &str, b: &str) -> bool {
    // Windows paths are case-insensitive.
    a.replace('/', "\\").eq_ignore_ascii_case(&b.replace('/', "\\"))
}

impl Windows {
    pub fn forget(&self, label: &str) {
        self.files.lock().unwrap().remove(label);
        self.handoffs.lock().unwrap().remove(label);
    }
}

/// The window that gets files opened from Explorer while the app runs: the focused one,
/// else the main window, else any.
pub fn target_window(app: &tauri::AppHandle) -> Option<tauri::WebviewWindow> {
    let all = app.webview_windows();
    all.values()
        .find(|w| w.is_focused().unwrap_or(false))
        .cloned()
        .or_else(|| all.get("main").cloned())
        .or_else(|| all.values().next().cloned())
}

fn show(w: &tauri::WebviewWindow) {
    let _ = w.unminimize();
    let _ = w.show();
    let _ = w.set_focus();
}

#[tauri::command]
pub fn set_window_paths(window: tauri::Window, state: tauri::State<'_, Windows>, paths: Vec<String>) {
    state.files.lock().unwrap().insert(window.label().to_string(), paths);
}

/// Label of another window that has this file open.
#[tauri::command]
pub fn window_with_path(window: tauri::Window, state: tauri::State<'_, Windows>, path: String) -> Option<String> {
    let me = window.label();
    state
        .files
        .lock()
        .unwrap()
        .iter()
        .find(|(label, paths)| label.as_str() != me && paths.iter().any(|p| same_path(p, &path)))
        .map(|(label, _)| label.clone())
}

/// Brings another window forward and shows the file's tab there.
#[tauri::command]
pub fn focus_path(app: tauri::AppHandle, label: String, path: String) {
    if let Some(w) = app.get_webview_window(&label) {
        let _ = app.emit_to(&label, "focus-path", path);
        show(&w);
    }
}

/// The other window under a point on the screen (physical pixels), if any.
#[tauri::command]
pub fn window_at(app: tauri::AppHandle, window: tauri::Window, x: f64, y: f64) -> Option<String> {
    let me = window.label().to_string();
    for (label, w) in app.webview_windows() {
        if label == me || w.is_minimized().unwrap_or(false) || !w.is_visible().unwrap_or(true) {
            continue;
        }
        let (Ok(pos), Ok(size)) = (w.outer_position(), w.outer_size()) else { continue };
        let (x0, y0) = (pos.x as f64, pos.y as f64);
        if x >= x0 && x < x0 + size.width as f64 && y >= y0 && y < y0 + size.height as f64 {
            return Some(label);
        }
    }
    None
}

/// Opens a new window with the given tabs (JSON from the page), at a screen point
/// (physical pixels), the same size as the window they came from.
#[tauri::command]
pub async fn tear_off(
    app: tauri::AppHandle,
    window: tauri::Window,
    state: tauri::State<'_, Windows>,
    payload: String,
    x: f64,
    y: f64,
) -> Result<String, String> {
    let label = format!("win{}", state.seq.fetch_add(1, Ordering::SeqCst) + 1);
    state.handoffs.lock().unwrap().insert(label.clone(), payload);
    let size = window.outer_size().unwrap_or(PhysicalSize::new(1400, 900));
    let built = WebviewWindowBuilder::new(&app, &label, WebviewUrl::App("index.html".into()))
        .title("Quick Fast PDF")
        .min_inner_size(640.0, 400.0)
        .zoom_hotkeys_enabled(false)
        .visible(false)
        .build();
    let w = match built {
        Ok(w) => w,
        Err(e) => {
            state.handoffs.lock().unwrap().remove(&label);
            return Err(e.to_string());
        }
    };
    let _ = w.set_size(size);
    // Put the new window's tab bar under the pointer.
    let _ = w.set_position(PhysicalPosition::new((x - 80.0).round() as i32, (y - 18.0).round() as i32));
    show(&w);
    Ok(label)
}

/// Moves tabs into an existing window.
#[tauri::command]
pub fn send_tabs(app: tauri::AppHandle, label: String, payload: String) -> Result<(), String> {
    let w = app.get_webview_window(&label).ok_or("that window was closed")?;
    app.emit_to(&label, "receive-tabs", payload).map_err(|e| e.to_string())?;
    show(&w);
    Ok(())
}

/// Tabs handed to this window when it was opened (once).
#[tauri::command]
pub fn take_handoff(window: tauri::Window, state: tauri::State<'_, Windows>) -> Option<String> {
    state.handoffs.lock().unwrap().remove(window.label())
}
