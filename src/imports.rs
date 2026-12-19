use super::*;
use image::{ImageFormat, ImageReader};
use std::{
    ffi::OsString,
    io,
    os::windows::ffi::OsStringExt,
    sync::mpsc,
    time::{SystemTime, UNIX_EPOCH},
};
use windows_sys::Win32::UI::Controls::Dialogs::*;

pub struct Draft {
    pub path: PathBuf,
    pub meme: Meme,
    pub include: bool,
    pub manual: bool,
    pub verdict: String,
    pub advice: Option<vision::Advice>,
    pub ai_error: String,
}
#[derive(Default)]
pub struct Queue {
    pub saving: Option<mpsc::Receiver<io::Result<store::Prepared>>>,
    progress: std::sync::Arc<std::sync::atomic::AtomicUsize>,
    pub drafts: Vec<Draft>,
    pub index: usize,
    pub picking_qq: bool,
    pub picker: Option<mpsc::Receiver<io::Result<Vec<PathBuf>>>>,
    pub generation: usize,
    pub scan: Option<duplicates::Scan>,
    pub page: thumbs::Page,
    pub temp: Option<tempfile::TempDir>,
    pub auto_from: usize,
}
impl Queue {
    pub fn pick_qq(&mut self, w: &Gallery) {
        self.pick(w, true)
    }
    pub fn pick(&mut self, w: &Gallery, qq: bool) {
        if self.picker.is_some() {
            return;
        }
        let handle = frame::hwnd(w.window()) as usize;
        let (tx, rx) = mpsc::channel();
        self.picking_qq = qq;
        self.picker = Some(rx);
        std::thread::spawn(move || {
            let _ = tx.send(choose(handle, qq));
        });
    }
    pub fn key(&self) -> usize {
        usize::MAX - self.generation
    }
}

pub fn choose(owner: usize, qq: bool) -> io::Result<Vec<PathBuf>> {
    let mut data = vec![0u16; 65536];
    let initial_dir = std::env::var_os("USERPROFILE")
        .map(|home| PathBuf::from(home).join("Documents").join("Tencent Files"))
        .filter(|p| qq && p.is_dir())
        .map(|p| {
            use std::os::windows::ffi::OsStrExt;
            p.as_os_str().encode_wide().chain([0]).collect::<Vec<_>>()
        });
    let mut file = OPENFILENAMEW {
        lpstrInitialDir: initial_dir
            .as_ref()
            .map_or(std::ptr::null(), |path| path.as_ptr()),
        lStructSize: std::mem::size_of::<OPENFILENAMEW>() as u32,
        hwndOwner: owner as _,
        lpstrFilter: if qq {
            windows_sys::w!("QQ 表情库 (CustomFace.db)\0*.db\0\0")
        } else {
            windows_sys::w!("图片 (JPG、PNG、GIF、WebP)\0*.jpg;*.jpeg;*.png;*.gif;*.webp\0\0")
        },
        lpstrFile: data.as_mut_ptr(),
        nMaxFile: data.len() as u32,
        lpstrTitle: if qq {
            windows_sys::w!("选择旧版 QQ 的 CustomFace.db")
        } else {
            windows_sys::w!("导入到 RuriRuri 独立版")
        },
        Flags: OFN_EXPLORER
            | (if qq { 0 } else { OFN_ALLOWMULTISELECT })
            | OFN_FILEMUSTEXIST
            | OFN_NOCHANGEDIR
            | OFN_HIDEREADONLY,
        ..Default::default()
    };
    if unsafe { GetOpenFileNameW(&mut file) } == 0 {
        return if unsafe { CommDlgExtendedError() } == 0 {
            Ok(vec![])
        } else {
            Err(io::Error::other("文件选择失败"))
        };
    }
    let mut paths = data
        .split(|x| *x == 0)
        .take_while(|s| !s.is_empty())
        .map(|s| PathBuf::from(OsString::from_wide(s)));
    let Some(first) = paths.next() else {
        return Ok(vec![]);
    };
    let mut rest = paths.map(|p| first.join(p)).collect::<Vec<_>>();
    if rest.is_empty() {
        rest.push(first)
    }
    Ok(rest)
}

fn info(path: &Path) -> io::Result<(&'static str, u32, u32)> {
    let reader = ImageReader::open(path)?.with_guessed_format()?;
    let kind = match reader.format() {
        Some(ImageFormat::Png) => "png",
        Some(ImageFormat::Gif) => "gif",
        Some(ImageFormat::Jpeg) => "jpg",
        Some(ImageFormat::WebP) => "webp",
        _ => return Err(io::Error::other("不支持的图片格式")),
    };
    let (w, h) = reader.into_dimensions().map_err(io::Error::other)?;
    if w == 0 || h == 0 || w > 12000 || h > 12000 || w as u64 * h as u64 > 32_000_000 {
        return Err(io::Error::other("图片尺寸超限"));
    }
    Ok((kind, w, h))
}
pub fn validate(path: &Path, m: &Meme) -> io::Result<()> {
    if info(path)? != (m.kind.as_str(), m.width, m.height) {
        return Err(io::Error::other("图片已发生变化"));
    }
    let mut input = ImageReader::open(path)?.with_guessed_format()?;
    let mut limits = image::Limits::default();
    limits.max_alloc = Some(160 * 1024 * 1024);
    input.limits(limits);
    input.decode().map_err(io::Error::other)?;
    Ok(())
}
impl Draft {
    pub fn new(path: PathBuf, category: String, seq: usize) -> io::Result<Self> {
        let (kind, width, height) = info(&path)?;
        let size = path.metadata()?.len();
        let title = path
            .file_stem()
            .unwrap_or_default()
            .to_string_lossy()
            .to_string();
        let n = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_nanos();
        let meme = Meme {
            id: format!("slint-{n}-{seq}"),
            title,
            kind: kind.to_string(),
            category,
            width,
            height,
            file_size: format!("{:.1} KB", size as f64 / 1024.),
            ..Default::default()
        };
        Ok(Self {
            path,
            meme,
            include: true,
            manual: false,
            verdict: String::new(),
            advice: None,
            ai_error: String::new(),
        })
    }
}

const PAGE: usize = 7;
impl Queue {
    pub fn sync_rows(&self) {
        for (k, mut row) in self.page.rows.iter().enumerate() {
            let Some(d) = self.drafts.get(row.idx as usize) else {
                continue;
            };
            row.checked = d.include;
            row.label = d.meme.title.as_str().into();
            row.hint = if !d.ai_error.is_empty() {
                "识别失败"
            } else if !d.verdict.is_empty() {
                &d.verdict
            } else if d.advice.is_some() {
                "AI 建议"
            } else {
                &d.meme.kind
            }
            .into();
            self.page.rows.set_row_data(k, row);
        }
    }
    fn thumbnails(&mut self, w: &Gallery) {
        let start = self.index / PAGE * PAGE;
        let paths = self
            .drafts
            .iter()
            .skip(start)
            .take(PAGE)
            .map(|d| d.path.clone())
            .collect::<Vec<_>>();
        let tx = self.page.begin(
            (0..paths.len())
                .map(|i| Thumb {
                    idx: (start + i) as i32,
                    ..Default::default()
                })
                .collect(),
        );
        w.set_draft_rows(self.page.rows.clone().into());
        std::thread::spawn(move || {
            for (k, p) in paths.into_iter().enumerate() {
                let pixels = std::fs::File::open(&p).ok().and_then(|file| {
                    use std::io::Read;
                    let mut data = Vec::new();
                    file.take(32 * 1024 * 1024).read_to_end(&mut data).ok()?;
                    thumbs::decode(&data, false)
                });
                if tx.send((k, pixels)).is_err() {
                    break;
                }
            }
        });
    }
}

impl App {
    fn remember_draft(&mut self, w: &Gallery) -> bool {
        let d = &self.queue.drafts[self.queue.index];
        let Some(fields) = self.fields(w, &d.meme) else {
            self.flash(w, "表情名称不能为空");
            return false;
        };
        fields.apply(&mut self.queue.drafts[self.queue.index].meme);
        true
    }
    pub fn draft_click(&mut self, w: &Gallery, i: usize, op: &str) {
        if i >= self.queue.drafts.len() {
            return;
        }
        match op {
            "goto" => {
                if self.remember_draft(w) {
                    self.show_draft(w, i);
                }
            }
            "toggle" if self.queue.scan.is_none() => {
                let d = &mut self.queue.drafts[i];
                d.include = !d.include;
                d.manual = true;
                self.draft_status(w);
            }
            "remove" => {
                if !w.get_auto_status().is_empty() {
                    self.flash(w, "请先停止识别，再移出图片");
                    return;
                }
                if i != self.queue.index && !self.remember_draft(w) {
                    return;
                }
                self.queue.drafts.remove(i);
                let n = self.queue.drafts.len();
                if n == 0 {
                    self.close(w);
                    return;
                }
                let idx = self
                    .queue
                    .index
                    .saturating_sub(usize::from(i < self.queue.index))
                    .min(n - 1);
                self.queue.auto_from = if self.queue.scan.is_some() {
                    self.queue
                        .auto_from
                        .saturating_sub(usize::from(i < self.queue.auto_from))
                } else {
                    n
                };
                self.queue.page = Default::default();
                self.check_batch(w);
                self.show_draft(w, idx);
            }
            _ => {}
        }
    }
    pub fn stage(&mut self, w: &Gallery, paths: Vec<PathBuf>) {
        let old = self.queue.drafts.len();
        if old == 0
            && !w.get_detail()
            && !w.get_zoom()
            && matches!(w.get_panel().as_str(), "" | "source" | "qq")
            && paths.len() == 1
            && paths[0]
                .extension()
                .is_some_and(|x| x.eq_ignore_ascii_case("db"))
        {
            self.qq.open(w, paths[0].clone());
            return;
        }
        if w.get_panel() == "source" {
            w.set_panel("".into());
        }
        if !w.get_panel().is_empty()
            || (w.get_detail() && old == 0)
            || w.get_zoom()
            || paths.is_empty()
        {
            return;
        }
        let category = self
            .lib
            .editable()
            .find(|c| c.id == self.lib.categories[self.category].id)
            .or_else(|| self.lib.editable().next())
            .map(|c| c.id.clone())
            .unwrap_or_default();
        if !w.get_auto_status().is_empty() {
            self.flash(w, "请先停止识别，再追加图片");
            return;
        }
        if old > 0 && !self.remember_draft(w) {
            return;
        }
        let mut seen = self
            .queue
            .drafts
            .iter()
            .map(|d| d.path.clone())
            .collect::<HashSet<_>>();
        let count = paths.len();
        let added: Vec<_> = paths
            .into_iter()
            .filter(|p| seen.insert(p.clone()))
            .enumerate()
            .filter_map(|(i, p)| Draft::new(p, category.clone(), i).ok())
            .collect();
        let n = added.len();
        if n == 0 {
            self.flash(
                w,
                if old == 0 {
                    "请选择有效的 JPG、PNG、GIF 或 WebP 图片"
                } else {
                    "没有可追加的新图片，已跳过重复路径或无效文件"
                },
            );
            return;
        }
        if n < count {
            self.flash(w, &format!("已跳过 {} 个重复路径或不支持的文件", count - n))
        }
        if self.queue.scan.is_none() {
            self.queue.auto_from = old;
        }
        if n == count {
            w.set_toast("".into());
        }
        self.queue.drafts.extend(added);
        self.queue.page = Default::default();
        self.check_batch(w);
        self.show_draft(w, old);
    }
    pub fn show_draft(&mut self, w: &Gallery, i: usize) {
        if self.queue.page.rows.row_count() == 0 || self.queue.index / PAGE != i / PAGE {
            self.queue.index = i;
            self.queue.thumbnails(w);
        }
        self.queue.index = i;
        self.queue.generation += 1;
        let m = &self.queue.drafts[i].meme;
        w.set_import_count(self.queue.drafts.len() as i32);
        w.set_import_index(i as i32);
        self.draft_status(w);
        self.fill_editor(w, m);
        w.set_preview(Image::default());
        w.set_detail(true);
        self.big_ready = false;
        self.request(w);
    }
    pub fn step_draft(&mut self, w: &Gallery, op: &str) {
        let i = self.queue.index;
        if op == "save" && !w.get_auto_status().is_empty() {
            self.flash(w, "正在识别，完成后可导入，或点击上方停止");
            return;
        }
        if self.queue.scan.is_some() && matches!(op, "skip" | "save" | "toggle-all") {
            self.flash(w, "正在查重，请稍候");
            return;
        }
        if op == "toggle-all" {
            let include = !self.queue.drafts.iter().all(|d| d.include);
            for d in &mut self.queue.drafts {
                d.include = include;
                d.manual = true;
            }
            self.draft_status(w);
            return;
        }
        if op == "skip" {
            self.queue.drafts[i].include = !self.queue.drafts[i].include;
            self.queue.drafts[i].manual = true;
            self.draft_status(w);
            return;
        }
        if !self.remember_draft(w) {
            return;
        }
        let n = self.queue.drafts.len();
        if op == "prev" {
            self.show_draft(w, (i + n - 1) % n);
            return;
        }
        if op == "next" {
            self.show_draft(w, (i + 1) % n);
            return;
        }
        let n = w.get_import_selected();
        if n == 0 {
            self.flash(w, "请勾选要导入的图片");
            return;
        }
        let Some(root) = self.store.root().map(Path::to_owned) else {
            return;
        };
        let items = self
            .queue
            .drafts
            .iter()
            .filter(|d| d.include)
            .map(|d| (d.path.clone(), d.meme.clone()))
            .collect::<Vec<_>>();
        let (tx, rx) = mpsc::channel();
        self.queue.saving = Some(rx);
        self.queue.progress = Default::default();
        let progress = self.queue.progress.clone();
        w.set_saved_count(0);
        w.set_panel("saving".into());
        std::thread::spawn(move || {
            let _ = tx.send(store::Prepared::copy(&root, items.into_iter(), |n| {
                progress.store(n, std::sync::atomic::Ordering::Relaxed)
            }));
        });
    }
    pub fn poll_save(&mut self, w: &Gallery) {
        let Some(rx) = &self.queue.saving else {
            return;
        };
        let result = match rx.try_recv() {
            Err(mpsc::TryRecvError::Empty) => {
                w.set_saved_count(
                    self.queue
                        .progress
                        .load(std::sync::atomic::Ordering::Relaxed) as i32,
                );
                return;
            }
            Err(_) => Err(io::Error::other("复制任务中断")),
            Ok(result) => result,
        };
        self.queue.saving = None;
        w.set_panel("".into());
        if result
            .and_then(|batch| batch.finish(&mut self.store, &mut self.lib))
            .is_err()
        {
            self.flash(w, "导入未完成，请检查源文件和独立库目录");
            return;
        }
        let n = w.get_import_selected();
        self.after_insert(w);
        self.flash(w, &format!("已导入 {n} 张表情到独立版"));
    }
    pub fn after_insert(&mut self, w: &Gallery) {
        self.visible.set_vec(vec![]);
        self.loader = Loader::new();
        self.close(w);
        self.picked.clear();
        w.set_batch(false);
        w.set_picked(0);
        self.counts(w);
        self.action(w, "reset");
    }
}
