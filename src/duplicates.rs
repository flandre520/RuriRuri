use super::*;
use sha2::{Digest, Sha256};
use std::{fs, io::Read, sync::mpsc, time::UNIX_EPOCH};

#[derive(Deserialize)]
struct Index {
    records: Vec<Record>,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Record {
    image_file: String,
    sha256: String,
    dhash: Option<String>,
    mtime_ms: f64,
    size: u64,
}
#[derive(Default, Debug)]
pub struct Verdict {
    pub message: String,
    pub exact: bool,
}
pub struct Scan {
    results: mpsc::Receiver<Vec<Verdict>>,
    // Dropping the active scan invalidates the worker on cancel or queue edits.
    _active: std::sync::Arc<()>,
}
type Entry = (PathBuf, String);

#[derive(Deserialize, serde::Serialize)]
struct Fingerprint {
    size: u64,
    modified_ns: u64,
    sha256: String,
    visual: Option<u64>,
}
type Cache = HashMap<PathBuf, Fingerprint>;
fn save_cache(path: &Path, records: &Cache) -> std::io::Result<()> {
    let mut tmp = tempfile::NamedTempFile::new_in(path.parent().unwrap())?;
    serde_json::to_writer(&mut tmp, records)?;
    tmp.as_file().sync_all()?;
    tmp.persist(path)?;
    Ok(())
}

fn digest(path: &Path) -> Option<String> {
    let mut input = fs::File::open(path).ok()?;
    let mut sha = Sha256::new();
    let mut chunk = [0u8; 32768];
    loop {
        let n = input.read(&mut chunk).ok()?;
        if n == 0 {
            break;
        }
        sha.update(&chunk[..n]);
    }
    Some(format!("{:x}", sha.finalize()))
}

fn visual(path: &Path) -> Option<u64> {
    let mut reader = image::ImageReader::open(path)
        .ok()?
        .with_guessed_format()
        .ok()?;
    let mut limits = image::Limits::default();
    limits.max_alloc = Some(160 * 1024 * 1024);
    reader.limits(limits);
    let pixels = reader
        .decode()
        .ok()?
        .resize_exact(9, 8, image::imageops::FilterType::Triangle)
        .into_rgba8();
    let gray = |x, y| {
        let [r, g, b, a] = pixels.get_pixel(x, y).0;
        let rgb = r as u32 + g as u32 + b as u32;
        (rgb * a as u32 + 765 * (255 - a as u32) + 382) / 765
    };
    // Flat images of any hue yield the same dHash, so only compare their bytes.
    let (mut dark, mut light) = (255, 0);
    for y in 0..8 {
        for x in 0..9 {
            let v = gray(x, y);
            dark = dark.min(v);
            light = light.max(v);
        }
    }
    if light - dark < 8 {
        return None;
    }
    let mut bits = 0;
    for y in 0..8 {
        for x in 0..8 {
            bits = (bits << 1) | u64::from(gray(x, y) > gray(x + 1, y))
        }
    }
    Some(bits)
}

#[cfg(test)]
fn inspect(base: &Path, library: Vec<Entry>, batch: Vec<Entry>) -> Vec<Verdict> {
    inspect_until_cancelled(base, library, batch, None, || false)
}
fn inspect_until_cancelled(
    base: &Path,
    library: Vec<Entry>,
    batch: Vec<Entry>,
    cache_file: Option<&Path>,
    cancelled: impl Fn() -> bool,
) -> Vec<Verdict> {
    if cancelled() {
        return vec![];
    }
    let mut old: Cache = cache_file
        .and_then(|p| fs::read(p).ok())
        .and_then(|data| serde_json::from_slice(&data).ok())
        .unwrap_or_default();
    let mut next = Cache::with_capacity(library.len());
    let mut dirty = false;
    let index = || {
        base.parent()
            .and_then(|p| fs::read(p.join("image-index.json")).ok())
            .and_then(|data| serde_json::from_slice::<Index>(&data).ok())
    };
    let mut records: Option<HashMap<String, Record>> = None;
    let load_records = || {
        index()
            .into_iter()
            .flat_map(|i| i.records)
            .map(|mut r| (std::mem::take(&mut r.image_file), r))
            .collect::<HashMap<_, _>>()
    };
    let sizes: HashSet<_> = batch
        .iter()
        .filter_map(|(p, _)| p.metadata().ok().map(|m| m.len()))
        .collect();
    let mut exact = HashMap::<String, String>::new();
    let mut similar = Vec::<(u64, String)>::new();
    for (path, name) in library {
        if cancelled() {
            return vec![];
        }
        let Ok(meta) = path.metadata() else { continue };
        let modified = meta
            .modified()
            .ok()
            .and_then(|t| t.duration_since(UNIX_EPOCH).ok());
        let modified_ns = modified.map_or(0, |v| v.as_nanos() as u64);
        let finger = if let Some(f) = old
            .remove(&path)
            .filter(|f| modified_ns != 0 && f.modified_ns == modified_ns && f.size == meta.len())
        {
            f
        } else {
            dirty = true;
            let electron = if path.parent() == Some(base) {
                let records = records.get_or_insert_with(load_records);
                path.file_name()
                    .and_then(|s| s.to_str())
                    .and_then(|s| records.get(s))
                    .filter(|r| {
                        meta.len() == r.size
                            && modified
                                .is_some_and(|d| (d.as_secs_f64() * 1000. - r.mtime_ms).abs() < 1.)
                    })
            } else {
                None
            };
            let Some(sha256) = electron.map(|r| r.sha256.clone()).or_else(|| digest(&path)) else {
                continue;
            };
            let visual = electron
                .and_then(|r| r.dhash.as_ref())
                .and_then(|s| u64::from_str_radix(s, 16).ok())
                .or_else(|| visual(&path));
            Fingerprint {
                size: meta.len(),
                modified_ns,
                sha256,
                visual,
            }
        };
        let title = format!("库内 · {name}");
        if sizes.contains(&finger.size) {
            exact.insert(finger.sha256.clone(), title.clone());
        }
        if let Some(bits) = finger.visual {
            similar.push((bits, title));
        }
        next.insert(path, finger);
    }
    if !cancelled()
        && (dirty || !old.is_empty())
        && let Some(path) = cache_file
    {
        // This is a derived cache. A write failure must not block the import.
        let _ = save_cache(path, &next);
    }
    drop(next);
    drop(records);
    let mut results = vec![];
    for (i, (path, name)) in batch.into_iter().enumerate() {
        if cancelled() {
            return vec![];
        }
        let Some(sha) = digest(&path) else {
            results.push(Verdict {
                message: "无法读取原文件".into(),
                exact: true,
            });
            continue;
        };
        let bits = visual(&path);
        let mut v = Verdict::default();
        if let Some(found) = exact.get(&sha) {
            v.message = format!("完全重复 · {found}");
            v.exact = true;
        } else if let Some(b) = bits
            && let Some((dist, found)) = similar
                .iter()
                .map(|(other, s)| ((other ^ b).count_ones(), s))
                .min_by_key(|p| p.0)
            && dist <= 8
        {
            v.message = format!("疑似相似 · {found}");
        }
        let label = format!("本批第 {} 张 · {name}", i + 1);
        exact.entry(sha).or_insert_with(|| label.clone());
        if let Some(b) = bits {
            similar.push((b, label));
        }
        results.push(v);
    }
    results
}

impl App {
    pub fn check_batch(&mut self, w: &Gallery) {
        let base = self.dir.clone();
        let cache = self
            .store
            .root()
            .map(|root| root.join("fingerprints-v1.json"));
        let library = self
            .lib
            .memes
            .iter()
            .enumerate()
            .filter(|(_, m)| !m.trashed)
            .filter_map(|(i, m)| self.file(i).map(|p| (p, m.title.clone())))
            .collect();
        let batch = self
            .queue
            .drafts
            .iter()
            .map(|d| (d.path.clone(), d.meme.title.clone()))
            .collect();
        let (tx, rx) = mpsc::channel();
        let active = std::sync::Arc::new(());
        let worker = std::sync::Arc::downgrade(&active);
        self.queue.scan = Some(Scan {
            results: rx,
            _active: active,
        });
        w.set_scanning(true);
        std::thread::spawn(move || {
            let _ = tx.send(inspect_until_cancelled(
                &base,
                library,
                batch,
                cache.as_deref(),
                || worker.strong_count() == 0,
            ));
        });
    }
    pub fn poll_duplicates(&mut self, w: &Gallery) {
        let Some(rx) = &self.queue.scan else { return };
        let results = match rx.results.try_recv() {
            Ok(result) => result,
            Err(mpsc::TryRecvError::Empty) => return,
            Err(_) => {
                self.close(w);
                self.flash(w, "查重失败，请重新选择文件");
                return;
            }
        };
        self.queue.scan = None;
        w.set_scanning(false);
        let mut skipped = 0;
        for (draft, v) in self.queue.drafts.iter_mut().zip(results) {
            if !draft.manual {
                draft.include = !v.exact;
            }
            if !draft.include && !draft.manual {
                skipped += 1;
            }
            draft.verdict = v.message;
        }
        self.draft_status(w);
        self.start_auto(w);
        if skipped > 0 {
            self.flash(w, &format!("默认跳过 {skipped} 张，可逐张重新勾选"));
        }
    }
    pub fn draft_status(&self, w: &Gallery) {
        self.queue.sync_rows();
        let current = &self.queue.drafts[self.queue.index];
        w.set_include(current.include);
        w.set_import_selected(self.queue.drafts.iter().filter(|d| d.include).count() as i32);
        w.set_has_advice(current.advice.is_some());
        w.set_match_info(
            if current.ai_error.is_empty() {
                current.verdict.as_str()
            } else {
                current.ai_error.as_str()
            }
            .into(),
        );
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn cache_repairs_bad_json_rechecks_changed_files_and_drops_deleted_items() {
        let dir = tempfile::tempdir().unwrap();
        let cache = dir.path().join("index.json");
        let image = dir.path().join("one.png");
        let copy = dir.path().join("two.png");
        fs::write(&cache, b"bad").unwrap();
        image::RgbImage::from_fn(25, 25, |x, _| image::Rgb([(240 - x * 8) as u8, 1, 2]))
            .save(&image)
            .unwrap();
        fs::copy(&image, &copy).unwrap();
        let scan = |entries| {
            inspect_until_cancelled(
                dir.path(),
                entries,
                vec![(copy.clone(), "two".into())],
                Some(&cache),
                || false,
            )
        };
        let entry = vec![(image.clone(), "one".to_owned())];
        assert!(scan(entry.clone())[0].exact);
        let data: Cache = serde_json::from_slice(&fs::read(&cache).unwrap()).unwrap();
        assert!(data[&image].visual.is_some());
        assert!(scan(entry.clone())[0].exact);
        image::RgbImage::new(6, 8).save(&image).unwrap();
        assert!(!scan(entry)[0].exact);
        scan(vec![]);
        assert_eq!(fs::read(&cache).unwrap(), b"{}");
    }
    #[test]
    fn flat_images_only_match_by_content() {
        let temp = tempfile::tempdir().unwrap();
        let a = temp.path().join("a.png");
        let b = temp.path().join("b.png");
        image::RgbImage::from_pixel(25, 25, image::Rgb([0, 255, 0]))
            .save(&a)
            .unwrap();
        image::RgbImage::from_pixel(25, 25, image::Rgb([255, 0, 0]))
            .save(&b)
            .unwrap();
        let res = inspect(
            &temp.path().join("memes"),
            vec![],
            vec![(a.clone(), "a".into()), (b, "b".into()), (a, "a".into())],
        );
        assert!(res[1].message.is_empty());
        assert!(res[2].exact);
    }
    #[test]
    fn matches_bytes_and_visuals() {
        let tmp = tempfile::tempdir().unwrap();
        let base = tmp.path().join("memes");
        let make = |s: &str, level| {
            let p = tmp.path().join(s);
            image::RgbImage::from_fn(24, 24, |x, y| {
                image::Rgb([(255 - 7 * x) as u8, level, y as u8])
            })
            .save(&p)
            .unwrap();
            (p, s.to_owned())
        };
        let a = make("a.png", 1);
        let b = make("b.png", 100);
        let res = inspect(&base, vec![a.clone()], vec![a, b.clone(), b]);
        assert!(res[0].exact && res[0].message.contains("库内"));
        assert!(!res[1].exact && res[1].message.contains("相似"));
        assert!(res[2].exact && res[2].message.contains("本批"));
    }
}
