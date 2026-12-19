use super::*;
use std::{
    fs::File,
    io::{self, BufReader, Read, Write},
    sync::mpsc::{self, Receiver, Sender},
};
use tempfile::TempDir;

const PAGE: usize = 60;
const FORMATS: [&str; 4] = ["", "gif", "jpg", "png"];
struct Face {
    path: PathBuf,
    preview: PathBuf,
    kind: &'static str,
}
struct Catalog {
    db: cfb::CompoundFile<BufReader<File>>,
    faces: Vec<Face>,
}
impl Catalog {
    fn open(path: &Path) -> io::Result<Self> {
        // Keep the original handle read-only even while a selection is being extracted.
        let db = cfb::CompoundFile::open(BufReader::new(File::open(path)?))?;
        let faces = db
            .walk()
            .filter(|e| e.is_stream())
            .filter_map(|e| {
                let path = e.path().to_path_buf();
                let name = e.name();
                let (stem, ext) = name.rsplit_once('.')?;
                let kind = FORMATS[1..]
                    .iter()
                    .copied()
                    .find(|k| k.eq_ignore_ascii_case(ext))?;
                let preview = path.with_file_name(format!("{stem}fix.bmp"));
                Some(Face {
                    path,
                    preview,
                    kind,
                })
            })
            .collect();
        Ok(Self { db, faces })
    }
    fn bytes(&mut self, i: usize, preview: bool) -> io::Result<Vec<u8>> {
        let face = &self.faces[i];
        let path = if preview { &face.preview } else { &face.path };
        let mut stream = self.db.open_stream(path)?;
        let cap = if preview { 2 } else { 64 } * 1024 * 1024;
        if stream.len() == 0 || stream.len() > cap {
            return Err(io::Error::other("表情流大小异常"));
        }
        let mut bytes = vec![0; stream.len() as usize];
        stream.read_exact(&mut bytes)?;
        Ok(bytes)
    }
    fn thumbnail(&mut self, i: usize) -> Option<thumbs::Pixels> {
        self.bytes(i, true)
            .ok()
            .and_then(|b| thumbs::decode(&b, true))
            .or_else(|| {
                self.bytes(i, false)
                    .ok()
                    .and_then(|b| thumbs::decode(&b, false))
            })
    }
    fn extract(&mut self, i: usize, dir: &Path) -> io::Result<PathBuf> {
        let data = self.bytes(i, false)?;
        let kind = self.faces[i].kind;
        let format = image::guess_format(&data).map_err(io::Error::other)?;
        if !matches!(
            (kind, format),
            ("jpg", image::ImageFormat::Jpeg)
                | ("png", image::ImageFormat::Png)
                | ("gif", image::ImageFormat::Gif)
        ) {
            return Err(io::Error::other("图片格式不符"));
        }
        // Never use stream names as local file names.
        let path = dir.join(format!("QQ表情_{:05}.{kind}", i + 1));
        File::create_new(&path)?.write_all(&data)?;
        Ok(path)
    }
}
enum Request {
    Preview(Vec<usize>, thumbs::Sender),
    Extract(Vec<usize>),
}
enum Event {
    Loaded(Vec<&'static str>),
    Progress(usize, usize),
    Staged(TempDir, Vec<PathBuf>),
}
fn worker(path: PathBuf, rx: Receiver<Request>, tx: Sender<io::Result<Event>>) {
    let mut catalog = match Catalog::open(&path) {
        Ok(c) => c,
        Err(e) => {
            let _ = tx.send(Err(e));
            return;
        }
    };
    let kinds = catalog.faces.iter().map(|f| f.kind).collect();
    if tx.send(Ok(Event::Loaded(kinds))).is_err() {
        return;
    }
    for command in rx {
        match command {
            Request::Preview(ids, images) => {
                for (pos, id) in ids.into_iter().enumerate() {
                    if images.send((pos, catalog.thumbnail(id))).is_err() {
                        break;
                    }
                }
            }
            Request::Extract(ids) => {
                let result = (|| {
                    let temp = tempfile::tempdir()?;
                    let mut paths = Vec::new();
                    for (n, &id) in ids.iter().enumerate() {
                        if n % 20 == 0 && tx.send(Ok(Event::Progress(n + 1, ids.len()))).is_err() {
                            return Err(io::Error::other("已取消"));
                        }
                        if let Ok(p) = catalog.extract(id, temp.path()) {
                            paths.push(p);
                        }
                    }
                    Ok(Event::Staged(temp, paths))
                })();
                if tx.send(result).is_err() {
                    return;
                }
            }
        }
    }
}

#[derive(Default)]
pub struct Browser {
    sender: Option<Sender<Request>>,
    events: Option<Receiver<io::Result<Event>>>,
    page: thumbs::Page,
    kinds: Vec<&'static str>,
    selected: HashSet<usize>,
    number: usize,
    filter: usize,
    path: PathBuf,
}
impl Browser {
    fn refresh(&mut self, w: &Gallery) {
        let ids = self
            .kinds
            .iter()
            .enumerate()
            .filter(|(_, k)| self.filter == 0 || **k == FORMATS[self.filter])
            .map(|(i, _)| i)
            .collect::<Vec<_>>();
        let pages = ids.len().div_ceil(PAGE).max(1);
        self.number = self.number.min(pages - 1);
        let slice = ids
            .into_iter()
            .skip(self.number * PAGE)
            .take(PAGE)
            .collect::<Vec<_>>();
        let rows = slice
            .iter()
            .map(|&i| Thumb {
                idx: i as i32,
                label: format!("QQ表情_{:05}", i + 1).into(),
                hint: self.kinds[i].to_uppercase().into(),
                checked: self.selected.contains(&i),
                ..Default::default()
            })
            .collect();
        let tx = self.page.begin(rows);
        w.set_qq_rows(self.page.rows.clone().into());
        w.set_qq_page(self.number as i32 + 1);
        w.set_qq_pages(pages as i32);
        w.set_qq_filter(self.filter as i32);
        w.set_qq_selected(self.selected.len() as i32);
        if let Some(sender) = &self.sender {
            let _ = sender.send(Request::Preview(slice, tx));
        }
    }
    fn mark(&mut self, w: &Gallery) {
        for (i, mut row) in self.page.rows.iter().enumerate() {
            row.checked = self.selected.contains(&(row.idx as usize));
            self.page.rows.set_row_data(i, row);
        }
        w.set_qq_selected(self.selected.len() as i32);
    }
    pub fn reset(&mut self, w: &Gallery) {
        *self = Self::default();
        w.set_qq_rows(Default::default());
        w.set_qq_busy(false);
        w.set_qq_selected(0);
        w.set_qq_page(1);
        w.set_qq_pages(1);
        w.set_qq_filter(0);
        w.set_qq_formats(strings(["全部", "GIF", "JPG", "PNG"].into_iter()));
    }
    pub fn open(&mut self, w: &Gallery, path: PathBuf) {
        self.reset(w);
        self.path = path.clone();
        w.set_toast("".into());
        w.set_panel("qq".into());
        w.set_qq_status("正在只读扫描 QQ 表情库…".into());
        w.set_qq_busy(true);
        let (tx, rx) = mpsc::channel();
        let (send, events) = mpsc::channel();
        self.sender = Some(tx);
        self.events = Some(events);
        std::thread::spawn(move || worker(path, rx, send));
    }
}
impl App {
    pub fn qq_action(&mut self, w: &Gallery, op: &str, i: usize) {
        if w.get_qq_busy() {
            return;
        }
        let b = &mut self.qq;
        match op {
            "choose" => self.queue.pick_qq(w),
            "last" => {
                if let Some(p) = self.store.qq_path() {
                    b.open(w, p.to_owned());
                }
            }
            "filter" if i < 4 => {
                b.filter = i;
                b.number = 0;
                b.refresh(w);
            }
            "next" | "prev" => {
                b.number = if op == "next" {
                    b.number + 1
                } else {
                    b.number.saturating_sub(1)
                };
                b.refresh(w);
            }
            "select" if i < b.kinds.len() => {
                if !b.selected.insert(i) {
                    b.selected.remove(&i);
                }
                b.mark(w);
            }
            "page" => {
                b.selected
                    .extend(b.page.rows.iter().map(|r| r.idx as usize));
                b.mark(w);
            }
            "clear" => {
                b.selected.clear();
                b.mark(w);
            }
            "stage" => {
                if b.selected.is_empty() {
                    self.flash(w, "请先选择 QQ 表情");
                    return;
                }
                let mut ids = b.selected.iter().copied().collect::<Vec<_>>();
                ids.sort_unstable();
                if b.sender
                    .as_ref()
                    .is_some_and(|tx| tx.send(Request::Extract(ids)).is_ok())
                {
                    w.set_qq_busy(true);
                    w.set_qq_status("正在提取原图…".into());
                }
            }
            _ => {}
        }
    }
    pub fn poll_qq(&mut self, w: &Gallery) {
        self.qq.page.poll();
        let Some(rx) = &self.qq.events else { return };
        let event = match rx.try_recv() {
            Err(mpsc::TryRecvError::Empty) => return,
            Err(_) => Err(io::Error::other("读取中断")),
            Ok(e) => e,
        };
        match event {
            Err(_) => {
                self.qq.reset(w);
                w.set_qq_status(
                    "无法读取，请确认选择的是可访问的旧版 QQ CustomFace.db 文件。".into(),
                );
            }
            Ok(Event::Loaded(kinds)) => {
                w.set_qq_busy(false);
                if kinds.is_empty() {
                    w.set_qq_status("此文件中未找到支持的 QQ 表情，请更换数据库。".into());
                    return;
                }
                let remembered = self.store.remember_qq(&self.qq.path).is_ok();
                w.set_qq_status(
                    format!(
                        "{}{}",
                        if remembered {
                            ""
                        } else {
                            "未记住路径 · "
                        },
                        self.qq.path.display()
                    )
                    .into(),
                );
                w.set_qq_formats(strings(
                    ["全部", "GIF", "JPG", "PNG"]
                        .into_iter()
                        .enumerate()
                        .map(|(i, s)| {
                            let count = if i == 0 {
                                kinds.len()
                            } else {
                                kinds.iter().filter(|k| **k == FORMATS[i]).count()
                            };
                            format!("{s} {count}")
                        }),
                ));
                self.qq.kinds = kinds;
                self.qq.refresh(w);
            }
            Ok(Event::Progress(n, total)) => {
                w.set_qq_status(format!("正在提取原图  {n} / {total}").into())
            }
            Ok(Event::Staged(tmp, paths)) => {
                w.set_qq_busy(false);
                let skipped = self.qq.selected.len() - paths.len();
                if paths.is_empty() {
                    w.set_qq_status("所选原图不可用，请重新选择。".into());
                    return;
                }
                w.set_panel("".into());
                self.stage(w, paths);
                if self.queue.drafts.is_empty() {
                    w.set_panel("qq".into());
                    w.set_qq_status("所选图片无法解码，请重新选择。".into());
                    return;
                }
                self.queue.temp = Some(tmp);
                self.qq.reset(w);
                if skipped > 0 {
                    self.flash(w, &format!("已跳过 {skipped} 张不可用的 QQ 表情"));
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::{ImageFormat, Rgba, RgbaImage};
    fn encoded(format: ImageFormat) -> Vec<u8> {
        let mut b = io::Cursor::new(vec![]);
        image::DynamicImage::ImageRgba8(RgbaImage::from_pixel(10, 8, Rgba([255, 0, 255, 255])))
            .to_rgb8()
            .write_to(&mut b, format)
            .unwrap();
        b.into_inner()
    }
    #[test]
    fn reads_nested_qq_streams_keys_bmp_and_skips_corrupt_records() {
        let tmp = tempfile::tempdir().unwrap();
        let path = tmp.path().join("CustomFace.db");
        let img = encoded(ImageFormat::Png);
        {
            let mut db = cfb::create(&path).unwrap();
            db.create_storage("/group").unwrap();
            for (name, bytes) in [
                ("a.PNG", img.clone()),
                ("afix.bmp", encoded(ImageFormat::Bmp)),
                ("b.jpg", encoded(ImageFormat::Jpeg)),
                ("c.gif", b"bad".to_vec()),
                ("header", vec![1, 2, 3]),
            ] {
                db.create_stream(format!("/group/{name}"))
                    .unwrap()
                    .write_all(&bytes)
                    .unwrap();
            }
        }
        let before = std::fs::read(&path).unwrap();
        let mut c = Catalog::open(&path).unwrap();
        assert_eq!(c.faces.len(), 3);
        for i in 0..3 {
            match c.faces[i].kind {
                "gif" => assert!(c.extract(i, tmp.path()).is_err()),
                "png" => {
                    assert_eq!(c.thumbnail(i).unwrap().as_slice()[0].a, 0);
                    let out = c.extract(i, tmp.path()).unwrap();
                    assert_eq!(std::fs::read(out).unwrap(), img);
                }
                _ => {
                    assert!(c.thumbnail(i).is_some());
                    assert!(c.extract(i, tmp.path()).unwrap().is_file());
                }
            }
        }
        drop(c);
        assert_eq!(before, std::fs::read(path).unwrap());
    }
    #[test]
    fn rejects_invalid_database() {
        let tmp = tempfile::NamedTempFile::new().unwrap();
        assert!(Catalog::open(tmp.path()).is_err());
    }
}
