use image::{
    AnimationDecoder, ImageDecoder, ImageReader, RgbaImage, codecs::gif::GifDecoder,
    imageops::FilterType,
};
use slint::{Rgba8Pixel, SharedPixelBuffer};
use std::{
    collections::HashMap,
    fs::File,
    io::BufReader,
    path::PathBuf,
    sync::mpsc::{Receiver, Sender, channel, sync_channel},
    time::{Duration, Instant},
};

#[derive(Clone, Copy, Hash, PartialEq, Eq)]
pub struct Key {
    pub idx: usize,
    pub big: bool,
}

pub struct Job {
    pub key: Key,
    pub path: PathBuf,
    pub animated: bool,
    pub loaded: bool,
}
pub struct Update {
    pub key: Key,
    pub pixels: Option<SharedPixelBuffer<Rgba8Pixel>>,
    pub gif: bool,
}
pub struct Loader {
    pub requests: Sender<Vec<Job>>,
    pub updates: Receiver<Update>,
}

fn scaled(pixels: RgbaImage, big: bool) -> SharedPixelBuffer<Rgba8Pixel> {
    let (w, h) = pixels.dimensions();
    let (max_w, max_h) = if big { (1920., 1440.) } else { (384., 640.) };
    let scale = (max_w / w as f32).min(max_h / h as f32);
    let pixels = if scale < 1. {
        image::imageops::resize(
            &pixels,
            ((w as f32 * scale).round() as u32).max(1),
            ((h as f32 * scale).round() as u32).max(1),
            FilterType::Triangle,
        )
    } else {
        pixels
    };
    SharedPixelBuffer::clone_from_slice(pixels.as_raw(), pixels.width(), pixels.height())
}
fn still(job: &Job) -> Option<SharedPixelBuffer<Rgba8Pixel>> {
    let mut reader = ImageReader::open(&job.path)
        .ok()?
        .with_guessed_format()
        .ok()?;
    let mut limits = image::Limits::default();
    limits.max_alloc = Some(160 * 1024 * 1024);
    limits.max_image_width = Some(12000);
    limits.max_image_height = Some(12000);
    reader.limits(limits);
    Some(scaled(reader.decode().ok()?.into_rgba8(), job.key.big))
}
struct Player {
    frames: image::Frames<'static>,
    due: Instant,
}
fn player(job: &Job) -> Option<Player> {
    let dec = GifDecoder::new(BufReader::new(File::open(&job.path).ok()?)).ok()?;
    let (w, h) = dec.dimensions();
    if w as u64 * h as u64 > 8_000_000 {
        return None;
    }
    Some(Player {
        frames: dec.into_frames(),
        due: Instant::now(),
    })
}
impl Loader {
    pub fn new() -> Self {
        let (requests, rx) = channel::<Vec<Job>>();
        // Back pressure also bounds queued decoded frames when rendering stalls.
        let (tx, updates) = sync_channel(4);
        std::thread::spawn(move || {
            let mut jobs = vec![];
            let mut players = HashMap::<Key, Player>::new();
            let mut incoming = rx.recv().ok();
            loop {
                if let Some(mut next) = incoming.take() {
                    while let Ok(newer) = rx.try_recv() {
                        next = newer;
                    }
                    // Some files in the library are GIFs with a .jpg suffix.
                    for j in &mut next {
                        j.animated = players.contains_key(&j.key)
                            || j.animated
                            || (ImageReader::open(&j.path)
                                .and_then(|r| r.with_guessed_format())
                                .is_ok_and(|r| r.format() == Some(image::ImageFormat::Gif)));
                    }
                    players.retain(|k, _| next.iter().any(|j| j.animated && j.key == *k));
                    jobs = next;
                }
                let now = Instant::now();
                let mut wait = Duration::from_secs(2);
                // Load first frames before advancing any animations.
                let mut next = jobs
                    .iter()
                    .position(|j| !j.loaded && !players.contains_key(&j.key));
                if next.is_none() {
                    for (pos, j) in jobs.iter().enumerate().filter(|(_, j)| j.animated) {
                        let delay = players
                            .get(&j.key)
                            .map_or(Duration::ZERO, |p| p.due.saturating_duration_since(now));
                        if delay.is_zero() {
                            next = Some(pos);
                            break;
                        }
                        wait = wait.min(delay);
                    }
                }
                if let Some(pos) = next {
                    let j = &mut jobs[pos];
                    let key = j.key;
                    let mut pixels = None;
                    if j.animated {
                        let mut frame = players.get_mut(&key).and_then(|p| p.frames.next());
                        if frame.is_none()
                            && let Some(mut p) = player(j)
                        {
                            frame = p.frames.next();
                            players.insert(key, p);
                        }
                        if let Some(Ok(frame)) = frame {
                            let (n, d) = frame.delay().numer_denom_ms();
                            let delay = Duration::from_millis((n / d.max(1)).max(25) as u64);
                            pixels = Some(scaled(frame.into_buffer(), key.big));
                            players.get_mut(&key).unwrap().due = Instant::now() + delay;
                        } else {
                            j.animated = false;
                            players.remove(&key);
                        }
                    }
                    if !j.animated {
                        pixels = still(j);
                    }
                    j.loaded = true;
                    if tx
                        .send(Update {
                            key,
                            pixels,
                            gif: j.animated,
                        })
                        .is_err()
                    {
                        break;
                    }
                    if j.animated {
                        jobs.rotate_left(pos + 1);
                    }
                    incoming = rx.try_recv().ok();
                } else {
                    match rx.recv_timeout(wait) {
                        Ok(n) => incoming = Some(n),
                        Err(std::sync::mpsc::RecvTimeoutError::Disconnected) => break,
                        Err(_) => {}
                    }
                }
            }
        });
        Self { requests, updates }
    }
}
