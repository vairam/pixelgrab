use tauri::{
    AppHandle, Manager, PhysicalPosition, PhysicalSize, State, WebviewUrl, WebviewWindow,
    webview::WebviewWindowBuilder,
};

use crate::capture::CaptureStore;

#[tauri::command]
pub async fn create_overlay_window(
    app: AppHandle,
    screen_id: u32,
    state: State<'_, CaptureStore>,
) -> Result<(), String> {
    let label = format!("overlay-{screen_id}");
    if app.get_webview_window(&label).is_some() {
        return Err(format!("Capture overlay {screen_id} is already open"));
    }

    let (x, y, width, height, scale_factor) = state.screen_geometry(screen_id)?;
    if !scale_factor.is_finite() || scale_factor <= 0.0 {
        return Err(format!("Invalid scale factor for display {screen_id}"));
    }

    // macOS reports screen origins in points while capture dimensions are pixels.
    #[cfg(target_os = "macos")]
    let (x, y) = (
        (x as f32 * scale_factor).round() as i32,
        (y as f32 * scale_factor).round() as i32,
    );

    let window = WebviewWindowBuilder::new(
        &app,
        label,
        WebviewUrl::App(format!("index.html#/overlay/{screen_id}").into()),
    )
    .title("Pixelgrab Capture")
    .transparent(true)
    .decorations(false)
    .always_on_top(true)
    .skip_taskbar(true)
    .resizable(false)
    .focused(true)
    .build()
    .map_err(|error| format!("Could not open capture overlay: {error}"))?;

    window
        .set_size(PhysicalSize::new(width, height))
        .map_err(|error| format!("Could not size capture overlay: {error}"))?;
    window
        .set_position(PhysicalPosition::new(x, y))
        .map_err(|error| format!("Could not position capture overlay: {error}"))?;
    window
        .set_focus()
        .map_err(|error| format!("Could not focus capture overlay: {error}"))?;

    Ok(())
}

#[tauri::command]
pub fn close_capture_window(window: WebviewWindow) -> Result<(), String> {
    window
        .close()
        .map_err(|error| format!("Could not close capture window: {error}"))
}
