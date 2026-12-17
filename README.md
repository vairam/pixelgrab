# Pixelgrab

Pixelgrab is a Tauri v2 + Angular desktop screen-capture starter with per-monitor frozen captures, a region-selection overlay, and a canvas annotation editor.

## Initialize from scratch

The current checkout is already scaffolded. To create a fresh equivalent Tauri/Angular app:

```powershell
bun create tauri-app pixelgrab --template angular --manager bun
cd pixelgrab
bun install
bun add @tauri-apps/api @tauri-apps/plugin-dialog @tauri-apps/plugin-fs @tauri-apps/plugin-clipboard-manager @tauri-apps/plugin-global-shortcut @tauri-apps/plugin-autostart
bun add -d tailwindcss@3 daisyui@4 postcss autoprefixer
bunx tailwindcss init -p
bun run tauri add global-shortcut
bun run tauri add clipboard-manager
bun run tauri add dialog
bun run tauri add fs
bun run tauri add autostart
```

Install the native screen-capture dependencies from `src-tauri`:

```powershell
cd src-tauri
cargo add xcap@0.4.1 base64@0.22
cargo add image@0.25 --no-default-features --features png,jpeg,webp
cargo add tauri-plugin-global-shortcut@2 tauri-plugin-clipboard-manager@2 tauri-plugin-dialog@2 tauri-plugin-fs@2 tauri-plugin-autostart@2
```

Tailwind and DaisyUI are configured in `tailwind.config.js`, `postcss.config.js`, and `src/styles.css`. Install Bun, the Rust toolchain, and platform build prerequisites before running the commands.

## Native capture API

`capture_all_screens` freezes the output from each active monitor and returns monitor geometry, scale factor, and a PNG preview. `get_screen_capture` reads a frozen monitor snapshot. The overlay supplies a monitor-local rectangle in physical image pixels to `crop_and_save`; the Rust command validates bounds and writes PNG, JPEG, or WebP output. Display errors are returned to the frontend instead of silently substituting an empty image.

Overlay windows are positioned in physical monitor coordinates. macOS display origins are converted from points to physical pixels; capture image dimensions remain in pixels on both platforms. `xcap` reports capture errors directly, including unavailable or protected display content.

## Current UI flow

- The home view captures all monitors and opens a selection overlay on the primary display.
- The overlay supports drag selection, live physical-pixel dimensions, Space-drag repositioning, Enter to edit, and Escape to close.
- The editor supports pen, shapes, arrows, text, highlighter, pixelate/blur redaction, crop, undo/redo, clipboard copy, and Save As.

## Platform notes

Screen-capture authorization, Accessibility-based OS window snapping, tray-menu setup, customizable global shortcut registration, automatic startup preferences, and the floating thumbnail/drag-out workflow still require platform-specific integration. In particular, macOS Screen Recording and Accessibility consent should be requested and explained in a user-facing permission flow; this starter does not claim those permissions are granted. Windows elevated-window capture can be restricted by UIPI, and protected content may be unavailable to capture APIs.
