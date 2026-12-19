use super::*;
use slint::{Rgba8Pixel, SharedPixelBuffer};
use std::sync::mpsc::{self, Receiver, SyncSender};
pub type Pixels = SharedPixelBuffer<Rgba8Pixel>;
pub type Sender = SyncSender<(usize, Option<Pixels>)>;

pub fn decode(bytes: &[u8], key_magenta: bool) -> Option<Pixels> {
    let mut reader = image::ImageReader::new(std::io::Cursor::new(bytes))
        .with_guessed_format()
        .ok()?;
    let mut limits = image::Limits::default();
    limits.max_alloc = Some(64 * 1024 * 1024);
    limits.max_image_width = Some(12000);
    limits.max_image_height = Some(12000);
    reader.limits(limits);
    let mut pixels = reader.decode().ok()?.thumbnail(128, 112).into_rgba8();
    if key_magenta && bytes.starts_with(b"BM") {
        for p in pixels.pixels_mut() {
            let [r, g, b, _] = p.0;
            let distance = (255 - r).max(g).max(255 - b);
            p.0[3] = (u16::from(distance.saturating_sub(40).min(50)) * 255 / 50) as u8;
        }
    }
    Some(Pixels::clone_from_slice(
        pixels.as_raw(),
        pixels.width(),
        pixels.height(),
    ))
}

#[derive(Default)]
pub struct Page {
    pub rows: Rc<VecModel<Thumb>>,
    rx: Option<Receiver<(usize, Option<Pixels>)>>,
}
impl Page {
    pub fn begin(&mut self, rows: Vec<Thumb>) -> Sender {
        let (tx, rx) = mpsc::sync_channel(3);
        self.rx = Some(rx);
        self.rows.set_vec(rows);
        tx
    }
    pub fn poll(&mut self) {
        let Some(rx) = &self.rx else { return };
        for _ in 0..10 {
            let (pos, pixels) = match rx.try_recv() {
                Ok(v) => v,
                Err(mpsc::TryRecvError::Empty) => break,
                Err(_) => {
                    self.rx = None;
                    break;
                }
            };
            if let Some(mut row) = self.rows.row_data(pos) {
                row.photo = pixels.map(Image::from_rgba8).unwrap_or_default();
                row.loaded = true;
                self.rows.set_row_data(pos, row);
            }
        }
    }
}
