use std::{collections::HashMap, io::Cursor, path::Path, sync::Mutex};

use base64::{Engine as _, engine::general_purpose::STANDARD};
use image::{DynamicImage, ImageFormat, RgbaImage, imageops::crop_imm};
use serde::Serialize;
use tauri::State;
use xcap::Monitor;

#[derive(Default)]
pub struct CaptureStore {
    screens: Mutex<HashMap<u32, ScreenSnapshot>>,
}

struct ScreenSnapshot {
    metadata: ScreenCapture,
    image: RgbaImage,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScreenCapture {
    pub id: u32,
    pub name: String,
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
    pub scale_factor: f32,
    pub is_primary: bool,
    pub image_base64: String,
}

impl CaptureStore {
    pub fn screen_geometry(&self, screen_id: u32) -> Result<(i32, i32, u32, u32, f32), String> {
        let screens = self
            .screens
            .lock()
            .map_err(|error| format!("Capture store is unavailable: {error}"))?;
        let metadata = screens
            .get(&screen_id)
            .ok_or_else(|| format!("No frozen capture exists for monitor {screen_id}"))?
            .metadata
            .clone();

        Ok((
            metadata.x,
            metadata.y,
            metadata.width,
            metadata.height,
            metadata.scale_factor,
        ))
    }
}

#[tauri::command]
pub fn capture_all_screens(state: State<'_, CaptureStore>) -> Result<Vec<ScreenCapture>, String> {
    let monitors =
        Monitor::all().map_err(|error| format!("Could not enumerate displays: {error}"))?;
    let mut snapshots = HashMap::with_capacity(monitors.len());
    let mut captures = Vec::with_capacity(monitors.len());

    for monitor in monitors {
        let id = monitor
            .id()
            .map_err(|error| format!("Could not read display ID: {error}"))?;
        let image = monitor
            .capture_image()
            .map_err(|error| format!("Could not capture display {id}: {error}"))?;
        let metadata = ScreenCapture {
            id,
            name: monitor
                .name()
                .map_err(|error| format!("Could not read display name: {error}"))?,
            x: monitor
                .x()
                .map_err(|error| format!("Could not read display origin: {error}"))?,
            y: monitor
                .y()
                .map_err(|error| format!("Could not read display origin: {error}"))?,
            width: image.width(),
            height: image.height(),
            scale_factor: monitor
                .scale_factor()
                .map_err(|error| format!("Could not read display scale factor: {error}"))?,
            is_primary: monitor
                .is_primary()
                .map_err(|error| format!("Could not determine primary display: {error}"))?,
            image_base64: encode_png(&image)?,
        };
        snapshots.insert(
            id,
            ScreenSnapshot {
                metadata: metadata.clone(),
                image,
            },
        );
        captures.push(metadata);
    }

    let mut stored = state
        .screens
        .lock()
        .map_err(|error| format!("Capture store is unavailable: {error}"))?;
    *stored = snapshots;
    Ok(captures)
}

#[tauri::command]
pub fn get_screen_capture(
    screen_id: u32,
    state: State<'_, CaptureStore>,
) -> Result<ScreenCapture, String> {
    let screens = state
        .screens
        .lock()
        .map_err(|error| format!("Capture store is unavailable: {error}"))?;
    screens
        .get(&screen_id)
        .map(|snapshot| snapshot.metadata.clone())
        .ok_or_else(|| format!("No frozen capture exists for monitor {screen_id}"))
}

#[tauri::command]
pub fn crop_and_save(
    screen_id: u32,
    x: u32,
    y: u32,
    width: u32,
    height: u32,
    output_path: String,
    format: String,
    state: State<'_, CaptureStore>,
) -> Result<String, String> {
    if width == 0 || height == 0 {
        return Err("The selected area must be at least one pixel wide and high".into());
    }

    let image = {
        let screens = state
            .screens
            .lock()
            .map_err(|error| format!("Capture store is unavailable: {error}"))?;
        let snapshot = screens
            .get(&screen_id)
            .ok_or_else(|| format!("No frozen capture exists for monitor {screen_id}"))?;
        validate_crop(
            x,
            y,
            width,
            height,
            snapshot.image.width(),
            snapshot.image.height(),
        )?;
        crop_imm(&snapshot.image, x, y, width, height).to_image()
    };

    let image_format = match format.to_ascii_lowercase().as_str() {
        "png" => ImageFormat::Png,
        "jpg" | "jpeg" => ImageFormat::Jpeg,
        "webp" => ImageFormat::WebP,
        _ => return Err(format!("Unsupported image format: {format}")),
    };
    let output = Path::new(&output_path);
    if let Some(parent) = output
        .parent()
        .filter(|parent| !parent.as_os_str().is_empty())
    {
        std::fs::create_dir_all(parent)
            .map_err(|error| format!("Could not create output directory: {error}"))?;
    }
    let encoded = encode_image(&image, image_format)?;
    std::fs::write(output, encoded).map_err(|error| format!("Could not save capture: {error}"))?;

    Ok(output_path)
}

fn encode_png(image: &RgbaImage) -> Result<String, String> {
    Ok(STANDARD.encode(encode_image(image, ImageFormat::Png)?))
}

fn encode_image(image: &RgbaImage, format: ImageFormat) -> Result<Vec<u8>, String> {
    let mut bytes = Cursor::new(Vec::new());
    let dynamic = DynamicImage::ImageRgba8(image.clone());
    let image = if format == ImageFormat::Jpeg {
        DynamicImage::ImageRgb8(dynamic.to_rgb8())
    } else {
        dynamic
    };
    image
        .write_to(&mut bytes, format)
        .map_err(|error| format!("Could not encode captured image: {error}"))?;
    Ok(bytes.into_inner())
}

fn validate_crop(
    x: u32,
    y: u32,
    width: u32,
    height: u32,
    image_width: u32,
    image_height: u32,
) -> Result<(), String> {
    let right = x
        .checked_add(width)
        .ok_or("Selection exceeds image bounds")?;
    let bottom = y
        .checked_add(height)
        .ok_or("Selection exceeds image bounds")?;
    if right > image_width || bottom > image_height {
        return Err("Selection exceeds image bounds".into());
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::validate_crop;

    #[test]
    fn crop_bounds_allow_edges_and_reject_overflow() {
        assert!(validate_crop(8, 6, 2, 4, 10, 10).is_ok());
        assert!(validate_crop(9, 6, 2, 4, 10, 10).is_err());
        assert!(validate_crop(u32::MAX, 0, 2, 1, 10, 10).is_err());
    }

    #[test]
    fn jpeg_encoding_handles_alpha_capture_buffers() {
        let image = image::RgbaImage::from_pixel(2, 2, image::Rgba([10, 20, 30, 255]));
        let encoded = super::encode_image(&image, image::ImageFormat::Jpeg).unwrap();
        assert_eq!(&encoded[..2], &[0xff, 0xd8]);
    }
}
