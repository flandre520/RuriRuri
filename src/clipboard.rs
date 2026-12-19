use clipboard_win::{Clipboard, formats::CF_DIB, raw};
use image::{ExtendedColorType, ImageReader, codecs::bmp::BmpEncoder};
use std::path::Path;

fn first_frame_bmp(path: &Path) -> Option<Vec<u8>> {
    let mut reader = ImageReader::open(path).ok()?.with_guessed_format().ok()?;
    let mut limits = image::Limits::default();
    limits.max_alloc = Some(48 * 1024 * 1024);
    limits.max_image_width = Some(12000);
    limits.max_image_height = Some(12000);
    reader.limits(limits);
    let decoder = reader.into_decoder().ok()?;
    let (w, h) = image::ImageDecoder::dimensions(&decoder);
    // Preserve file copy for very large images without allocating another full-size frame.
    if u64::from(w) * u64::from(h) > 4_194_304 {
        return None;
    }
    let pixels = image::DynamicImage::from_decoder(decoder)
        .ok()?
        .into_rgba8();
    let mut bmp = Vec::new();
    BmpEncoder::new(&mut bmp)
        .encode(&pixels, w, h, ExtendedColorType::Rgba8)
        .ok()?;
    Some(bmp)
}

pub fn copy_image(path: &Path) -> Option<&'static str> {
    if !path.is_file() {
        return None;
    }
    let bmp = first_frame_bmp(path);
    let file = path.to_str()?;
    // Decode before locking the clipboard. Both formats belong to a single copy.
    let _clipboard = Clipboard::new_attempts(10).ok()?;
    raw::empty().ok()?;
    let copied_file = raw::set_file_list(&[file]).is_ok();
    // CF_DIB starts at the DIB header, after the 14-byte BITMAPFILEHEADER.
    let copied_bitmap = bmp
        .as_ref()
        .and_then(|b| b.get(14..))
        .is_some_and(|dib| raw::set_without_clear(CF_DIB, dib).is_ok());
    match (copied_file, copied_bitmap) {
        (true, true) => Some("已复制原文件和图片 · Ctrl + V 粘贴"),
        (true, false) => Some("已复制原文件 · Ctrl + V 粘贴"),
        (false, true) => Some("已复制静态图片 · Ctrl + V 粘贴"),
        _ => None,
    }
}

pub fn copy_png(image: &image::RgbaImage) -> bool {
    use image::ImageEncoder;
    let mut png = Vec::new();
    let mut bmp = Vec::new();
    if image::codecs::png::PngEncoder::new(&mut png)
        .write_image(
            image,
            image.width(),
            image.height(),
            ExtendedColorType::Rgba8,
        )
        .is_err()
        || BmpEncoder::new(&mut bmp)
            .encode(
                image,
                image.width(),
                image.height(),
                ExtendedColorType::Rgba8,
            )
            .is_err()
    {
        return false;
    }
    let Ok(_clipboard) = Clipboard::new_attempts(10) else {
        return false;
    };
    if raw::empty().is_err() {
        return false;
    }
    let png_ok = clipboard_win::register_format("PNG")
        .is_some_and(|format| raw::set_without_clear(format.get(), &png).is_ok());
    raw::set_without_clear(CF_DIB, &bmp[14..]).is_ok() || png_ok
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::{Frame, Rgba, RgbaImage, codecs::gif::GifEncoder};
    #[test]
    fn bitmap_is_first_frame_even_with_incorrect_suffix() {
        let temp = tempfile::tempdir().unwrap();
        let p = temp.path().join("动图.jpg");
        let make = |n| RgbaImage::from_pixel(3, 2, Rgba([n, 10, 20, 255]));
        {
            let mut encoder = GifEncoder::new(std::fs::File::create(&p).unwrap());
            for n in [70, 150] {
                encoder.encode_frame(Frame::new(make(n))).unwrap();
            }
        }
        let bmp = first_frame_bmp(&p).unwrap();
        assert_eq!(&bmp[14..18], &108u32.to_le_bytes());
        assert_eq!(
            image::load_from_memory(&bmp).unwrap().into_rgba8(),
            make(70)
        );
        std::fs::write(&p, b"bad image").unwrap();
        assert!(first_frame_bmp(&p).is_none());
    }
}
