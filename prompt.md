# Project Specification: Cross-Platform macOS-Style Screen Capture Tool

Build a fast, lightweight, cross-platform desktop screen capture and annotation utility (inspired by macOS Screenshot / Shottr) that runs natively on Windows and macOS.

## Tech Stack
- **Backend / Native Layer:** Tauri v2 (Rust)
- **Frontend Framework:** Angular v19+ (Standalone Components, Signals for state management)
- **Styling:** Tailwind CSS + DaisyUI
- **Canvas / Annotation Engine:** HTML5 `<canvas>` or Konva.js / Fabric.js (prefer lightweight native Canvas or Konva for crisp vector annotations)

---

## Core Functional Requirements

### 1. System Tray & Global Shortcuts
- Run silently in the background with a system tray icon (`TrayIconBuilder` in Tauri v2) providing quick access to capture modes, preferences, and quit.
- Register global hotkeys (`tauri-plugin-global-shortcut`) modeled after macOS defaults (customizable in settings):
  - **Area Selection Capture:** `Cmd/Ctrl + Shift + 4`
  - **Window / Fullscreen Capture:** `Cmd/Ctrl + Shift + 3`
  - **Open Control HUD:** `Cmd/Ctrl + Shift + 5`

### 2. Capture Workflow (macOS Experience)
- **Screen Freeze & Overlay:** When triggered, immediately capture all active monitors (`xcap` or `scrap` crate), spawn a borderless, transparent, always-on-top fullscreen overlay window spanning the target monitor(s), and render the frozen screenshot as the background.
- **Crosshair & Selection:**
  - Dim the screen slightly (`rgba(0, 0, 0, 0.35)`) while keeping the active selection rectangle at 100% brightness.
  - Display live pixel dimensions (`W × H`) next to the cursor while dragging.
  - Support `Spacebar` while dragging to reposition the selection box, and `Esc` to cancel immediately.
  - Support smart window detection (hovering over OS windows snaps the selection bounds to that window).
- **Floating Control HUD (`Cmd/Ctrl + Shift + 5` mode):**
  - A sleek, centered bottom floating dock styled with DaisyUI (`backdrop-blur`, rounded-2xl, shadow-2xl) offering buttons for: Capture Entire Screen, Capture Selected Window, Capture Selected Portion, Timer Delay (None, 3s, 5s), and Save Location options.

### 3. Floating Thumbnail Preview (Corner Toast)
- Immediately after capturing, close the fullscreen overlay and open a small, borderless, draggable, always-on-top floating preview window in the bottom-right corner for 5 seconds (pauses countdown on hover).
- **Interactions:**
  - **Drag-and-Drop:** Dragging the thumbnail directly into another app (Slack, Chrome, Explorer/Finder) transfers the image file.
  - **Click:** Opens the Quick Annotation Editor.
  - **Swipe / Timeout:** Dismisses and auto-saves to the configured directory (and/or copies to clipboard).

### 4. Quick Annotation Editor
- Opens when clicking the floating thumbnail or choosing "Edit on Capture".
- Minimalist top toolbar built with DaisyUI buttons and color swatches:
  - **Tools:** Rectangle, Circle/Ellipse, Arrow, Freehand Pen, Text callout, Highlighter, Pixelate/Blur (for redacting sensitive info), and Crop.
  - **Controls:** Stroke color picker, stroke thickness, Undo/Redo stack, Copy to Clipboard (`tauri-plugin-clipboard-manager`), Save As (`tauri-plugin-dialog`), and Pin to Screen (keeps the screenshot floating on top as a reference note).

### 5. Settings & Preferences
- Configure default save folder (e.g., `~/Desktop` or `~/Pictures/Screenshots`).
- File naming pattern (e.g., `Screenshot YYYY-MM-DD at HH.MM.SS.png`), image format (`PNG`, `JPG`, `WEBP`).
- Toggle: Auto-copy to clipboard after capture, play shutter sound, show/hide floating thumbnail, launch at system startup (`tauri-plugin-autostart`).

### 6. Platform Permissions & Native Configuration (macOS & Windows)
Ensure the Tauri project includes proper OS-level permission handling and entitlements so screen recording, global shortcuts, and window inspection work without silent failures:

#### macOS (`src-tauri/Info.plist` & `Entitlements.plist`)
- **Screen Recording Permission (`NSScreenCaptureUsageDescription`):**
  - Add `<key>NSScreenCaptureUsageDescription</key>` to `src-tauri/Info.plist` explaining why screen access is required.
  - On startup or before first capture, call `CGPreflightScreenCaptureAccess()` (via `core-graphics` or `objc2` crate). If false, call `CGRequestScreenCaptureAccess()` and show a friendly DaisyUI onboarding modal guiding the user to **System Settings -> Privacy & Security -> Screen & System Audio Recording** with a deep-link button (`x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture`).
- **Accessibility Permission (for Window Snapping / `Cmd+Shift+4` + Spacebar):**
  - If using `AXUIElement` APIs to detect exact window bounds under the cursor, check `AXIsProcessTrustedWithOptions` and prompt for Accessibility permissions (`Privacy_Accessibility`).
- **Hardened Runtime Entitlements (`Entitlements.plist`):**
  - Configure `com.apple.security.app-sandbox` (`false` for direct distribution or configure temporary exceptions) and `com.apple.security.cs.allow-unsigned-executable-memory` if needed by WebKit.
- **Hide Dock Icon (Menu Bar Mode):**
  - Set `LSUIElement` to `true` in `Info.plist` (or toggle dynamically via `app.set_activation_policy(tauri::ActivationPolicy::Accessory)`) so the app behaves like a true macOS menu bar utility.

#### Windows (`src-tauri/tauri.conf.json` & `build.rs` / Manifest)
- **High-DPI Awareness (`PerMonitorV2`):**
  - Ensure `tauri.conf.json` enables per-monitor DPI awareness (`PerMonitorV2`) so multi-monitor setups with mixed scaling (e.g., 100% external monitor + 150% laptop display) map mouse coordinates to physical pixels without offset bugs.
- **Windows Graphics Capture (WGC) / DXGI:**
  - Ensure the `xcap` crate uses Windows Graphics Capture / DXGI Desktop Duplication gracefully and falls back cleanly if a protected (DRM) window is on screen.
- **UIPI / Elevated Window Capture Note:**
  - Handle cases where an administrator-elevated window is focused (global hotkeys or window bounds queries may be blocked by Windows User Interface Privilege Isolation unless running with `uiAccess` or standard user fallback).
- **Tauri v2 Capabilities (`src-tauri/capabilities/default.json`):**
  - Explicitly grant permissions for:
    - `core:window:allow-create`, `core:window:allow-set-fullscreen`, `core:window:allow-set-always-on-top`, `core:window:allow-set-ignore-cursor-events`, `core:window:allow-start-dragging`
    - `global-shortcut:allow-register`, `global-shortcut:allow-unregister`
    - `clipboard-manager:allow-write-image`, `clipboard-manager:allow-read-image`
    - `fs:allow-write-file`, `fs:allow-mkdir`, `fs:allow-exists`
    - `dialog:allow-save`, `dialog:allow-open`
    - `autostart:allow-enable`, `autostart:allow-disable`, `autostart:allow-is-enabled`


---

## Architecture & Implementation Guidelines

### Rust Backend (`src-tauri/`)
Organize commands cleanly into modules:
1. `capture.rs`: Multi-monitor detection, raw RGBA buffer capture, cropping logic, and encoding to PNG/JPG/WEBP in memory. Expose Tauri commands (`capture_all_screens`, `crop_and_save`, `get_window_rects`).
2. `windows.rs`: Manage multi-window lifecycle (`main` settings window, `overlay` fullscreen selection window, `hud` floating toolbar, `preview` corner thumbnail, `editor` annotation window, and `pin` floating reference windows). Ensure proper DPI/scale factor handling across Retina and Windows High-DPI displays.
3. `shortcuts.rs` & `tray.rs`: Global shortcut registration and system tray menu handlers.

### Angular Frontend (`src/app/`)
Use Angular Signals and clean routing (`HashLocationStrategy` or query-param window routing so each Tauri window loads only its required view):
1. `/overlay`: Fullscreen canvas handling mouse selection, live dimension tooltip, and keyboard shortcuts (`Esc`, `Enter`).
2. `/hud`: Compact floating dock component using DaisyUI.
3. `/preview`: Borderless thumbnail card with hover controls, close button, and native file drag start.
4. `/editor`: Full annotation workspace with HTML5 Canvas rendering, non-destructive vector object history (for Undo/Redo), and export actions.
5. `/settings`: Clean tabbed preferences UI using DaisyUI (`tabs`, `toggle`, `select`, `input`).

---

## Step-by-Step Execution Request
Start by:
1. Providing the exact CLI commands to initialize the Tauri v2 + Angular project with Tailwind CSS, DaisyUI, and required Tauri plugins.
2. Listing the required `Cargo.toml` dependencies (`xcap`, `image`, `tauri-plugin-global-shortcut`, `tauri-plugin-clipboard-manager`, `tauri-plugin-dialog`, `tauri-plugin-fs`, `tauri-plugin-autostart`) and `tauri.conf.json` window/security capabilities.
3. Implementing the Rust `capture.rs` and `windows.rs` modules first, ensuring accurate multi-monitor coordinate mapping and DPI scaling on both Windows and macOS.
4. Building the Angular `/overlay` and `/editor` components next.
