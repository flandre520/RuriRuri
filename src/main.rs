#![windows_subsystem = "windows"]
mod bench;
mod clipboard;
mod duplicates;
mod frame;
mod imports;
mod qq;
mod secrets;
mod store;
mod tag_manager;
mod thumbs;
mod update;
mod vertex;
mod vision;
mod workshop;
use store::{Changes, Fields, Store};
mod media;
use media::{Job, Key, Loader};
use serde::Deserialize;
use slint::{
    ComponentHandle, Image, Model, ModelRc, SharedString, Timer, TimerMode, VecModel,
    winit_030::WinitWindowAccessor,
};
use std::{
    cell::RefCell,
    collections::{HashMap, HashSet},
    path::{Path, PathBuf},
    rc::Rc,
    time::{Duration, Instant},
};
slint::include_modules!();

#[derive(Clone, serde::Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
struct Meme {
    #[serde(skip)]
    trashed: bool,
    id: String,
    title: String,
    caption: Option<String>,
    tags: Vec<String>,
    category: String,
    width: u32,
    height: u32,
    file_size: String,
    image_file: Option<String>,
    svg_type: Option<String>,
    bg_tone: Option<String>,
    is_favorite: bool,
    usage_count: i32,
    #[serde(rename = "type")]
    kind: String,
}
const TRASH: &str = "slint-trash";
fn system(id: &str) -> bool {
    matches!(id, "all" | "recent" | "gif" | "fav" | TRASH)
}
#[derive(Clone, serde::Serialize, Deserialize)]
struct Category {
    id: String,
    name: String,
    icon: String,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Library {
    memes: Vec<Meme>,
    categories: Vec<Category>,
    recent_ids: Vec<String>,
}
impl Library {
    fn load(root: &Path) -> Result<Self, Box<dyn std::error::Error>> {
        match std::fs::read(root.join("library.json")) {
            Ok(bytes) => {
                let lib: Self = serde_json::from_slice(&bytes)?;
                if lib.categories.is_empty() {
                    return Err("图库缺少表情分类".into());
                }
                Ok(lib)
            }
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
                let categories = [
                    ("all", "全部表情", "Smile"),
                    ("fav", "常用收藏", "Star"),
                    ("recent", "最近使用", "History"),
                    ("work", "打工日常", "Folder"),
                    ("pets", "萌宠治愈", "Cat"),
                    ("humor", "抽象搞怪", "Laugh"),
                    ("chat", "聊天破冰", "MessageCircleHeart"),
                    ("gif", "动图专区", "Film"),
                    ("anime", "二次元ACG", "Sparkles"),
                ]
                .into_iter()
                .map(|(id, name, icon)| Category {
                    id: id.into(),
                    name: name.into(),
                    icon: icon.into(),
                })
                .collect();
                Ok(Self {
                    memes: vec![],
                    categories,
                    recent_ids: vec![],
                })
            }
            Err(e) => Err(e.into()),
        }
    }
    fn in_category(&self, m: &Meme, id: &str) -> bool {
        if m.trashed || id == TRASH {
            return m.trashed && id == TRASH;
        }
        match id {
            "all" => true,
            "fav" => m.is_favorite,
            "gif" => m.kind == "gif",
            "recent" => self.recent_ids.contains(&m.id),
            _ => m.category == id,
        }
    }
    // Count only pairs involving current tags, without storing the whole pair matrix.
    fn tag_suggestions<'a>(
        &self,
        frequency: &'a [(String, i32)],
        title: &str,
        active: &[String],
        query: &str,
    ) -> Vec<&'a str> {
        let q = query.trim().trim_start_matches('#').trim().to_lowercase();
        let selected = active
            .iter()
            .map(|t| t.to_lowercase())
            .collect::<HashSet<_>>();
        let mut pairs = HashMap::<&str, usize>::new();
        if q.is_empty() && !active.is_empty() {
            for meme in self.memes.iter().filter(|m| !m.trashed) {
                let hits = meme.tags.iter().filter(|t| active.contains(t)).count();
                if hits > 0 {
                    for t in &meme.tags {
                        *pairs.entry(t).or_default() += hits;
                    }
                }
            }
        }
        let mut ranked = frequency
            .iter()
            .filter_map(|(tag, count)| {
                let normalized = tag.to_lowercase();
                if selected.contains(&normalized) || !normalized.contains(&q) {
                    return None;
                }
                let mut score = (*count as f64).ln_1p();
                if q.is_empty() {
                    score += pairs.get(tag.as_str()).copied().unwrap_or_default() as f64;
                    if title.contains(tag) {
                        score += 50.0;
                    }
                }
                Some((tag.as_str(), score))
            })
            .collect::<Vec<_>>();
        ranked.sort_by(|a, b| b.1.total_cmp(&a.1));
        ranked.into_iter().take(6).map(|(tag, _)| tag).collect()
    }
    fn editable(&self) -> impl Iterator<Item = &Category> {
        self.categories.iter().filter(|c| !system(&c.id))
    }
}
struct Tile {
    idx: usize,
    x: f32,
    y: f32,
    w: f32,
    h: f32,
}
struct App {
    lib: Library,
    dir: PathBuf,
    store: Store,
    queue: imports::Queue,
    qq: qq::Browser,
    ai: vision::Session,
    updates: update::Session,
    loader: Loader,
    category: usize,
    filter: Vec<String>,
    frequency: Vec<(String, i32)>,
    tag_manager: tag_manager::Manager,
    layout: Vec<Tile>,
    size: (f32, f32),
    visible: Rc<VecModel<Card>>,
    picked: HashSet<usize>,
    notice: Instant,
    decoded: usize,
    gif_frames: usize,
    errors: usize,
    big_ready: bool,
}
fn strings(it: impl Iterator<Item = impl Into<SharedString>>) -> ModelRc<SharedString> {
    ModelRc::new(VecModel::from(it.map(Into::into).collect::<Vec<_>>()))
}
fn split_tags(s: &str) -> Vec<String> {
    let mut tags = vec![];
    for word in s.split([',', '，', '、', ';', '；']) {
        let t = word.trim().trim_matches('#').trim().to_owned();
        if !t.is_empty() && !tags.contains(&t) {
            tags.push(t);
        }
    }
    tags
}
fn toggle(tags: &mut Vec<String>, s: String) {
    if s.is_empty() {
        tags.clear()
    } else if tags.contains(&s) {
        tags.retain(|x| *x != s)
    } else {
        tags.push(s)
    }
}
impl App {
    fn file(&self, idx: usize) -> Option<PathBuf> {
        let f = self.lib.memes[idx].image_file.as_ref()?;
        if f.contains(['/', '\\', ':']) || Path::new(f).file_name()?.to_str()? != f {
            return None;
        }
        Some(self.store.image_path(&self.dir, &self.lib.memes[idx], f))
    }
    fn flash(&mut self, w: &Gallery, s: &str) {
        self.notice = Instant::now() + Duration::from_millis(2400);
        w.set_toast(s.into());
    }
    fn counts(&mut self, w: &Gallery) {
        w.set_total(self.lib.memes.iter().filter(|m| !m.trashed).count() as i32);
        w.set_choices(strings(self.lib.editable().map(|c| c.name.as_str())));
        w.set_organize_options(strings(
            std::iter::once("保持原分类").chain(self.lib.editable().map(|c| c.name.as_str())),
        ));
        let mut freq = HashMap::<&str, i32>::new();
        for m in self.lib.memes.iter().filter(|m| !m.trashed) {
            for tag in &m.tags {
                *freq.entry(tag).or_default() += 1;
            }
        }
        self.filter.retain(|t| freq.contains_key(t.as_str()));
        w.set_library_tag_count(freq.len() as i32);
        self.frequency = freq.into_iter().map(|(s, n)| (s.to_owned(), n)).collect();
        self.frequency
            .sort_by(|a, b| b.1.cmp(&a.1).then(a.0.cmp(&b.0)));
        self.nav(w);
    }
    fn nav(&self, w: &Gallery) {
        let mut cats = vec![];
        for (i, c) in self.lib.categories.iter().enumerate() {
            let amount = self
                .lib
                .memes
                .iter()
                .filter(|m| self.lib.in_category(m, &c.id))
                .count() as i32;
            cats.push(Nav {
                label: c.name.as_str().into(),
                symbol: c.icon.as_str().into(),
                amount,
                editable: !system(&c.id),
                selected: self.category == i,
            });
        }
        w.set_in_trash(self.lib.categories[self.category].id == TRASH);
        w.set_categories(ModelRc::new(VecModel::from(cats)));
        w.set_heading(self.lib.categories[self.category].name.as_str().into());
        self.tag_list(w);
    }
    fn tag_list(&self, w: &Gallery) {
        let q = w
            .get_tag_query()
            .trim()
            .trim_start_matches('#')
            .to_lowercase();
        let tags = self
            .frequency
            .iter()
            .filter(|(t, _)| t.to_lowercase().contains(&q))
            .map(|(t, n)| Nav {
                label: t.as_str().into(),
                amount: *n,
                selected: self.filter.contains(t),
                ..Default::default()
            })
            .collect::<Vec<_>>();
        w.set_tags(ModelRc::new(VecModel::from(tags)));
        w.set_selected_tags(
            self.filter
                .iter()
                .map(|t| format!("#{t}"))
                .collect::<Vec<_>>()
                .join("  ")
                .into(),
        );
    }
    fn layout(&mut self, w: &Gallery, reset: bool) {
        let (width, height) = (w.get_area_w(), w.get_area_h());
        self.size = (width, height);
        let cols = w.get_columns() as usize;
        let wide = ((width - 16. * (cols + 1) as f32) / cols as f32)
            .floor()
            .max(80.);
        let mut bottom = vec![16.0f32; cols];
        let query = w.get_query().trim().to_lowercase();
        let fmt = ["", "gif", "jpg", "png"][w.get_format() as usize];
        let cat = &self.lib.categories[self.category].id;
        let mut matches = self
            .lib
            .memes
            .iter()
            .enumerate()
            .filter(|(_, m)| {
                if (!fmt.is_empty() && m.kind != fmt)
                    || !self.lib.in_category(m, cat)
                    || !self.filter.iter().all(|t| m.tags.contains(t))
                {
                    return false;
                }
                query.is_empty()
                    || m.tags.iter().any(|t| {
                        t.to_lowercase()
                            .contains(query.strip_prefix('#').unwrap_or(&query))
                    })
                    || (!query.starts_with('#')
                        && (m.title.to_lowercase().contains(&query)
                            || m.caption
                                .as_deref()
                                .unwrap_or("")
                                .to_lowercase()
                                .contains(&query)))
            })
            .collect::<Vec<_>>();
        if cat == "recent" {
            matches.sort_by_key(|(_, m)| self.lib.recent_ids.iter().position(|id| id == &m.id));
        }
        self.layout.clear();
        for (idx, m) in matches {
            let col = (0..cols)
                .min_by(|&a, &b| bottom[a].total_cmp(&bottom[b]))
                .unwrap();
            let h = 76.
                + ((wide - 16.) * (m.height as f32 / m.width.max(1) as f32).clamp(0.4, 2.4))
                    .round();
            self.layout.push(Tile {
                idx,
                x: 16. + col as f32 * (wide + 16.),
                y: bottom[col],
                w: wide,
                h,
            });
            bottom[col] += h + 16.;
        }
        if !self.picked.is_empty() {
            let shown = self.layout.iter().map(|t| t.idx).collect::<HashSet<_>>();
            self.picked.retain(|idx| shown.contains(idx));
            w.set_picked(self.picked.len() as i32);
        }
        w.set_count(self.layout.len() as i32);
        w.set_limit((bottom.into_iter().fold(0., f32::max) - height).max(0.));
        self.scroll(w, if reset { 0. } else { w.get_offset() }, true);
    }
    fn scroll(&self, w: &Gallery, y: f32, force: bool) {
        let y = y.round().clamp(0., w.get_limit());
        if !force && y == w.get_offset() {
            return;
        }
        w.set_offset(y);
        // Tiles are ordered by top edge. Keep only a small margin of decoded images.
        let start = self
            .layout
            .partition_point(|t| t.y < y - (self.size.0 * 0.8 + 160.));
        let view = self.layout[start..]
            .iter()
            .take_while(|t| t.y < y + self.size.1 + 64.)
            .filter(|t| t.y + t.h > y - 64.)
            .collect::<Vec<_>>();
        if !force
            && view.len() == self.visible.row_count()
            && view
                .iter()
                .zip(self.visible.iter())
                .all(|(t, c)| t.idx == c.idx as usize)
        {
            return;
        }
        let old = self
            .visible
            .iter()
            .map(|c| (c.idx as usize, c))
            .collect::<HashMap<_, _>>();
        let mut rows = vec![];
        for t in view {
            let m = &self.lib.memes[t.idx];
            let prev = old.get(&t.idx);
            rows.push(Card {
                idx: t.idx as i32,
                left: t.x,
                top: t.y,
                wide: t.w,
                tall: t.h,
                photo: prev.map(|c| c.photo.clone()).unwrap_or_default(),
                ready: m.art() >= 0 || prev.is_some_and(|c| c.ready),
                art: m.art(),
                tone: m.tone(),
                title: m.title.as_str().into(),
                caption: m.caption.as_deref().unwrap_or_default().into(),
                kind: m.kind.to_uppercase().into(),
                used: m.usage_count,
                fav: m.is_favorite,
                tags: strings(m.tags.iter().take(3).map(String::as_str)),
                extra: m.tags.len().saturating_sub(3) as i32,
                selected: self.picked.contains(&t.idx),
            });
        }
        self.visible.set_vec(rows);
        self.request(w);
    }
    fn request(&self, w: &Gallery) {
        let mut jobs = vec![];
        let big = w.get_detail() || w.get_zoom();
        if let Some(item) = self.queue.drafts.get(self.queue.index) {
            jobs.push(Job {
                key: Key {
                    idx: self.queue.key(),
                    big: true,
                },
                path: item.path.clone(),
                animated: item.meme.kind == "gif",
                loaded: self.big_ready,
            });
        } else if big && w.get_art_index() >= 0 {
            // Template artwork is drawn directly by Slint.
        } else if big {
            let idx = w.get_current() as usize;
            if let Some(path) = self.file(idx) {
                jobs.push(Job {
                    key: Key { idx, big: true },
                    path,
                    animated: self.lib.memes[idx].kind == "gif",
                    loaded: self.big_ready,
                });
            }
        } else {
            for card in self.visible.iter() {
                let idx = card.idx as usize;
                if let Some(path) = self.file(idx) {
                    jobs.push(Job {
                        key: Key { idx, big: false },
                        path,
                        animated: self.lib.memes[idx].kind == "gif",
                        loaded: card.ready,
                    });
                }
            }
        }
        let _ = self.loader.requests.send(jobs);
    }
    fn poll(&mut self, w: &Gallery) {
        self.updates.poll(w);
        self.poll_save(w);
        self.poll_ai(w);
        self.poll_batch(w);
        self.poll_duplicates(w);
        self.queue.page.poll();
        self.poll_qq(w);
        if let Some(rx) = &self.queue.picker
            && let Ok(result) = rx.try_recv()
        {
            self.queue.picker = None;
            match result {
                Ok(paths) if self.queue.picking_qq => {
                    if let Some(path) = paths.into_iter().next() {
                        self.qq.open(w, path);
                    }
                }
                Ok(paths) => self.stage(w, paths),
                Err(_) => self.flash(w, "无法打开文件选择窗口"),
            }
        }
        if self.size != (w.get_area_w(), w.get_area_h()) {
            self.layout(w, false);
        }
        if Instant::now() > self.notice && !w.get_toast().is_empty() {
            w.set_toast("".into());
        }
        for _ in 0..8 {
            let Ok(u) = self.loader.updates.try_recv() else {
                break;
            };
            let Some(buf) = u.pixels else {
                self.errors += 1;
                continue;
            };
            if u.gif {
                self.gif_frames += 1;
            }
            if u.key.big {
                let wanted = if self.queue.drafts.is_empty() {
                    w.get_current() as usize
                } else {
                    self.queue.key()
                };
                if (w.get_detail() || w.get_zoom()) && wanted == u.key.idx {
                    w.set_preview(Image::from_rgba8(buf));
                    self.big_ready = true;
                }
            } else if let Some((pos, mut c)) = self
                .visible
                .iter()
                .enumerate()
                .find(|(_, c)| c.idx == u.key.idx as i32)
            {
                if !c.ready {
                    self.decoded += 1;
                }
                c.ready = true;
                c.photo = Image::from_rgba8(buf);
                self.visible.set_row_data(pos, c);
            }
        }
    }
    fn suggest(&self, w: &Gallery) {
        let query = w.get_tag_input();
        w.set_tag_chips(strings(split_tags(&w.get_keywords()).into_iter()));
        let tags = self.lib.tag_suggestions(
            &self.frequency,
            &w.get_name(),
            &split_tags(&w.get_keywords()),
            &query,
        );
        w.set_suggestions(strings(tags.into_iter()));
    }
    fn select_tag(&mut self, w: &Gallery, tag: String) {
        toggle(&mut self.filter, tag);
        self.tag_list(w);
        self.search_tags(w);
        self.layout(w, true);
    }
    fn search_tags(&self, w: &Gallery) {
        let query = w.get_query();
        let Some(term) = query.trim().strip_prefix('#') else {
            w.set_matches(Default::default());
            return;
        };
        let term = term.trim().to_lowercase();
        w.set_matches(strings(
            self.frequency
                .iter()
                .map(|(tag, _)| tag.as_str())
                .filter(|tag| {
                    !self.filter.iter().any(|t| t == tag) && tag.to_lowercase().contains(&term)
                })
                .take(8),
        ));
    }
    fn fill_editor(&self, w: &Gallery, m: &Meme) {
        w.set_art_index(m.art());
        w.set_tone(m.tone());
        w.set_art_motion(m.kind == "gif");
        w.set_name(m.title.as_str().into());
        w.set_caption(m.caption.as_deref().unwrap_or("").into());
        w.set_keywords(m.tags.join("，").into());
        w.set_choice(
            self.lib
                .editable()
                .position(|c| c.id == m.category)
                .map_or(-1, |n| n as i32),
        );
        let mut info = format!(
            "{}    ·    {} × {}    ·    {}",
            m.kind.to_uppercase(),
            m.width,
            m.height,
            m.file_size
        );
        if w.get_import_count() == 0 {
            info.push_str(&format!("    ·    使用 {} 次", m.usage_count));
        }
        w.set_info(info.into());
        w.set_tag_input("".into());
        self.suggest(w);
    }
    fn fields(&self, w: &Gallery, m: &Meme) -> Option<Fields> {
        let title = w.get_name().trim().to_owned();
        if title.is_empty() {
            return None;
        }
        let category = self
            .lib
            .editable()
            .nth(w.get_choice() as usize)
            .map(|c| c.id.clone())
            .unwrap_or_else(|| m.category.clone());
        Some(Fields {
            title,
            caption: w.get_caption().to_string(),
            tags: split_tags(&w.get_keywords()),
            category,
        })
    }
    fn change(&mut self, w: &Gallery, indices: &[usize], change: Changes) -> bool {
        if self.store.change(&mut self.lib, indices, change).is_err() {
            self.flash(w, "无法保存到独立库，请检查磁盘空间和写入权限");
            return false;
        }
        true
    }
    fn item(&mut self, w: &Gallery, idx: usize, op: &str) {
        match op {
            "star" => {
                let favorite = Some(!self.lib.memes[idx].is_favorite);
                if !self.change(
                    w,
                    &[idx],
                    Changes {
                        favorite,
                        ..Default::default()
                    },
                ) {
                    return;
                }
                self.nav(w);
                self.layout(w, false);
            }
            "open" if w.get_batch() => {
                if !self.picked.insert(idx) {
                    self.picked.remove(&idx);
                }
                w.set_picked(self.picked.len() as i32);
                self.scroll(w, w.get_offset(), true);
            }
            "open" | "zoom" => {
                let m = &self.lib.memes[idx];
                w.set_current(idx as i32);
                self.fill_editor(w, m);
                w.set_preview(
                    self.visible
                        .iter()
                        .find(|c| c.idx == idx as i32)
                        .map(|c| c.photo)
                        .unwrap_or_default(),
                );
                w.set_detail(op == "open");
                w.set_zoom(op == "zoom");
                self.big_ready = false;
                self.request(w);
            }
            "markdown" => {
                let m = &self.lib.memes[idx];
                let md = format!("![{}](meme://{})", m.title, m.id);
                let result = clipboard_win::set_clipboard_string(&md);
                self.flash(
                    w,
                    if result.is_ok() {
                        "已复制 Markdown 引用"
                    } else {
                        "无法写入剪贴板"
                    },
                );
            }
            "copy" if self.lib.memes[idx].art() >= 0 => self.copy_art(w, idx),
            "copy" => {
                if let Some(path) = self.file(idx)
                    && let Some(result) = clipboard::copy_image(&path)
                {
                    self.copied(w, idx, result);
                } else {
                    self.flash(w, "复制失败，请确认文件存在或剪贴板可用");
                }
            }
            _ => {}
        }
    }
    fn copied(&mut self, w: &Gallery, idx: usize, result: &str) {
        if !self.change(
            w,
            &[idx],
            Changes {
                uses: 1,
                ..Default::default()
            },
        ) {
            self.flash(w, "已复制，未能保存最近使用记录");
            return;
        }
        self.nav(w);
        self.layout(w, false);
        self.flash(w, result);
    }
    fn close(&mut self, w: &Gallery) {
        w.set_creating(false);
        w.set_art_index(-1);
        self.stop_auto(w);
        w.set_has_advice(false);
        self.queue.scan = None;
        w.set_scanning(false);
        self.queue.drafts.clear();
        self.queue.page = Default::default();
        w.set_draft_rows(Default::default());
        self.queue.temp = None;
        self.queue.auto_from = 0;
        w.set_import_count(0);
        w.set_zoom(false);
        w.set_detail(false);
        w.set_preview(Image::default());
        self.big_ready = false;
        self.request(w);
    }
    fn category_dialog(&self, w: &Gallery, i: i32) {
        let name = self
            .lib
            .categories
            .get(i as usize)
            .map(|c| c.name.as_str())
            .unwrap_or_default();
        w.set_category_name(name.into());
        w.set_edit_index(i);
        w.set_panel("category".into());
    }
    fn action(&mut self, w: &Gallery, op: &str) {
        if self.queue.saving.is_some() || w.get_update_state() == "installing" {
            return;
        }
        if w.get_panel() == "updates" {
            match op {
                "escape" | "dismiss" => self.updates.dismiss(w),
                "check-update" => self.updates.check(w),
                "install-update" => self.updates.download(w),
                "toggle-update" => {
                    if self
                        .store
                        .set_check_on_start(!w.get_check_on_start())
                        .is_err()
                    {
                        self.flash(w, "无法保存启动检查设置");
                    }
                    w.set_check_on_start(self.store.check_on_start());
                }
                _ => {}
            }
            return;
        }
        match op {
            "updates"
                if w.get_panel().is_empty()
                    && !w.get_detail()
                    && !w.get_zoom()
                    && self.queue.drafts.is_empty()
                    && self.queue.picker.is_none() =>
            {
                self.updates.open(w)
            }
            "compose" => self.compose(w),
            "save" if w.get_creating() => self.save_template(w),
            "escape" | "dismiss" if w.get_panel() == "tag-manager" => {
                self.manage_tags(w, "back", "")
            }
            "escape" | "dismiss" if !w.get_panel().is_empty() => {
                if w.get_panel() == "qq" {
                    self.qq.reset(w);
                }
                w.set_panel("".into());
                w.set_ai_key("".into());
                w.set_ai_busy(false);
                self.ai.pending = None;
                self.ai.clear_import(w);
            }
            "remove-memes" | "restore-memes" => {
                let single = w.get_detail() && self.queue.drafts.is_empty();
                if !single && self.picked.is_empty() {
                    self.flash(w, "请先选择表情");
                    return;
                }
                let remove = op == "remove-memes";
                if remove && w.get_panel() != "remove-memes" {
                    w.set_panel("remove-memes".into());
                    return;
                }
                let indices = if single {
                    vec![w.get_current() as usize]
                } else {
                    self.picked.iter().copied().collect()
                };
                if self
                    .store
                    .set_trashed(&mut self.lib, &indices, remove)
                    .is_err()
                {
                    self.flash(w, "未能保存，表情保持不变");
                    return;
                }
                w.set_panel("".into());
                if single {
                    self.close(w);
                }
                self.picked.clear();
                w.set_batch(false);
                w.set_picked(0);
                self.counts(w);
                self.layout(w, false);
                self.flash(
                    w,
                    &format!(
                        "已{} {} 张表情",
                        if remove { "移至回收站" } else { "恢复" },
                        indices.len()
                    ),
                );
            }
            "filter" => {
                self.search_tags(w);
                self.layout(w, true);
            }
            "select-all" | "clear-selection" if w.get_batch() => {
                self.picked.clear();
                if op == "select-all" {
                    self.picked.extend(self.layout.iter().map(|t| t.idx));
                }
                w.set_picked(self.picked.len() as i32);
                self.scroll(w, w.get_offset(), true);
            }
            "columns" => self.layout(w, false),
            "tags" => self.tag_list(w),
            "reset" => {
                w.set_format(0);
                w.set_query("".into());
                w.set_matches(Default::default());
                w.set_tag_query("".into());
                self.category = 0;
                self.filter.clear();
                self.nav(w);
                self.layout(w, true);
            }
            "organize" => {
                let importing = !self.queue.drafts.is_empty();
                if importing && self.queue.scan.is_some() {
                    self.flash(w, "请等待查重完成");
                    return;
                }
                if (importing && w.get_import_selected() == 0)
                    || (!importing && self.picked.is_empty())
                {
                    self.flash(w, "请先勾选图片");
                    return;
                }
                w.set_organize_choice(0);
                w.set_organize_tags("".into());
                w.set_panel("organize".into());
            }
            "apply-organize" => {
                let id = usize::try_from(w.get_organize_choice() - 1)
                    .ok()
                    .and_then(|i| self.lib.editable().nth(i))
                    .map(|c| c.id.clone());
                let tags = split_tags(&w.get_organize_tags());
                if id.is_none() && tags.is_empty() {
                    self.flash(w, "请选择分类或填写要追加的标签");
                    return;
                }
                if !self.queue.drafts.is_empty() {
                    let i = self.queue.index;
                    let Some(f) = self.fields(w, &self.queue.drafts[i].meme) else {
                        self.flash(w, "表情名称不能为空");
                        return;
                    };
                    f.apply(&mut self.queue.drafts[i].meme);
                    for d in self.queue.drafts.iter_mut().filter(|d| d.include) {
                        if let Some(id) = &id {
                            d.meme.category = id.clone();
                        }
                        for tag in &tags {
                            if !d.meme.tags.contains(tag) {
                                d.meme.tags.push(tag.clone())
                            }
                        }
                    }
                    self.fill_editor(w, &self.queue.drafts[i].meme);
                    self.flash(w, "已应用到勾选项，确认导入后保存");
                } else {
                    if self
                        .store
                        .organize(&mut self.lib, &self.picked, id.as_deref(), &tags)
                        .is_err()
                    {
                        self.flash(w, "批量保存失败，原数据已保留");
                        return;
                    }
                    self.counts(w);
                    self.action(w, "batch");
                    self.flash(w, "已更新所选表情");
                }
                w.set_panel("".into());
            }
            "batch" | "add-stars" => {
                if op == "add-stars" {
                    if self.picked.is_empty() {
                        self.flash(w, "请先选择表情");
                        return;
                    }
                    let ids = self.picked.iter().copied().collect::<Vec<_>>();
                    if !self.change(
                        w,
                        &ids,
                        Changes {
                            favorite: Some(true),
                            ..Default::default()
                        },
                    ) {
                        return;
                    }
                    self.nav(w);
                    self.flash(w, "已收藏所选表情");
                }
                self.picked.clear();
                w.set_picked(0);
                w.set_batch(!w.get_batch());
                self.layout(w, false);
            }
            "escape" if w.get_zoom() && w.get_detail() => w.set_zoom(false),
            "escape" if !w.get_zoom() && !w.get_detail() => {
                if w.get_batch() {
                    self.action(w, "batch")
                } else {
                    self.action(w, "reset")
                }
            }
            "close" | "escape" => self.close(w),
            "save" | "prev" | "next" | "skip" | "toggle-all" if !self.queue.drafts.is_empty() => {
                self.step_draft(w, op)
            }
            "save" => {
                let idx = w.get_current() as usize;
                let Some(fields) = self.fields(w, &self.lib.memes[idx]) else {
                    self.flash(w, "表情名称不能为空");
                    return;
                };
                if !self.change(
                    w,
                    &[idx],
                    Changes {
                        fields: Some(fields),
                        style: workshop::Style::read(w),
                        ..Default::default()
                    },
                ) {
                    return;
                }
                self.close(w);
                self.counts(w);
                self.layout(w, false);
                self.flash(w, "已保存到独立版 · 原图库保持不变");
            }
            "suggest" => self.suggest(w),
            "append" => {
                w.set_keywords(
                    split_tags(&format!("{},{}", w.get_keywords(), w.get_tag_input()))
                        .join("，")
                        .into(),
                );
                w.set_tag_input("".into());
                self.suggest(w);
            }
            "help" => w.set_panel("help".into()),
            "toggle-ai-tag" => {
                let mut tags = split_tags(&w.get_keywords());
                toggle(&mut tags, w.get_tag_input().to_string());
                w.set_keywords(tags.join("，").into());
                w.set_tag_input("".into());
                self.suggest(w);
                self.mark_ai(w);
            }
            "stop-auto" => {
                self.stop_auto(w);
                self.flash(w, "已停止后续识别，已发送的请求无法撤回");
            }
            "select-provider" | "url-changed" | "pick-google" | "settings" | "recognize"
            | "test-ai" | "batch-ai" | "run-batch-ai" | "save-ai" | "accept-ai" | "run-ai" => {
                self.ai_action(w, op)
            }
            "source" => {
                w.set_has_qq_path(self.store.qq_path().is_some());
                w.set_panel("source".into());
            }
            "import" => {
                if !w.get_auto_status().is_empty() {
                    self.flash(w, "请先停止识别，再追加图片");
                    return;
                }
                w.set_panel("".into());
                self.queue.pick(w, false);
            }
            "new" => self.category_dialog(w, -1),
            "cat-save" | "cat-delete" => {
                let i = usize::try_from(w.get_edit_index()).ok();
                let label = w.get_category_name();
                match self.store.category(
                    &mut self.lib,
                    i,
                    (op == "cat-save").then_some(label.as_str()),
                ) {
                    Ok(index) => {
                        self.category = index;
                        w.set_panel("".into());
                        self.filter.clear();
                        w.set_query("".into());
                        w.set_matches(Default::default());
                        w.set_format(0);
                        self.counts(w);
                        self.layout(w, true);
                        self.flash(w, "分类已更新");
                    }
                    Err(msg) => self.flash(w, msg),
                }
            }
            _ => {}
        }
    }
}

fn run() -> Result<(), Box<dyn std::error::Error>> {
    let args = std::env::args().collect::<Vec<_>>();
    let test = args.iter().any(|s| s == "--benchmark");
    let empty = args.iter().any(|s| s == "--check-empty");
    let check = empty || args.iter().any(|s| s == "--check-ui");
    let restarted = !check && !test && update::finish_restart();
    let root = PathBuf::from(std::env::var_os("APPDATA").ok_or("找不到 AppData")?).join("RuriRuri");
    let sandbox = if check {
        Some(tempfile::tempdir()?)
    } else {
        None
    };
    let root = if empty {
        sandbox.as_ref().unwrap().path().join("absent")
    } else {
        root
    };
    let mut lib = Library::load(&root)?;
    let local = if let Some(dir) = &sandbox {
        Some(dir.path().join("local"))
    } else if test {
        None
    } else {
        Some(
            PathBuf::from(std::env::var_os("LOCALAPPDATA").ok_or("找不到本地数据目录")?)
                .join("RuriRuri-Slint"),
        )
    };
    let store = Store::open(local, &mut lib)?;
    lib.categories.push(Category {
        id: TRASH.into(),
        name: "回收站".into(),
        icon: "Trash".into(),
    });
    let mut backend = slint::BackendSelector::new()
        .backend_name("winit".into())
        .renderer_name("software".into());
    if test || check {
        backend = backend.with_winit_window_attributes_hook(|attrs| {
            attrs.with_active(false).with_position(
                slint::winit_030::winit::dpi::PhysicalPosition::new(-6000, -4000),
            )
        });
    }
    backend.select()?;
    let ui = Gallery::new()?;
    workshop::setup(&ui);
    let guard = ui.as_weak();
    ui.window().on_close_requested(move || {
        if guard
            .upgrade()
            .is_some_and(|w| w.get_panel() == "saving" || w.get_update_state() == "installing")
        {
            slint::CloseRequestResponse::KeepWindowShown
        } else {
            slint::CloseRequestResponse::HideWindow
        }
    });
    let mut a = App {
        lib,
        dir: root.join("memes"),
        store,
        queue: imports::Queue::default(),
        qq: Default::default(),
        ai: vision::Session::default(),
        updates: update::Session::new(&ui)?,
        loader: Loader::new(),
        category: 0,
        filter: vec![],
        frequency: vec![],
        tag_manager: Default::default(),
        layout: vec![],
        size: (0., 0.),
        visible: Rc::new(VecModel::default()),
        picked: HashSet::new(),
        notice: Instant::now(),
        decoded: 0,
        gif_frames: 0,
        errors: 0,
        big_ready: false,
    };
    ui.set_automatic(a.store.vision().automatic());
    ui.set_check_on_start(a.store.check_on_start());
    if !test && !check && !restarted && a.store.check_on_start() {
        a.updates.check(&ui);
    }
    ui.set_cards(a.visible.clone().into());
    a.counts(&ui);
    let app = Rc::new(RefCell::new(a));
    macro_rules! bind {
        ($event:ident, |$a:ident,$w:ident $(,$arg:ident)*| $body:expr) => {{
            let state=app.clone();let weak=ui.as_weak();
            ui.$event(move |$($arg),*|{
                let $w=&weak.unwrap();
                let $a=&mut *state.borrow_mut();
                $body
            });
        }};
    }
    bind!(on_choose_template, |a, w, i| a
        .select_template(w, i as usize));
    bind!(on_remove_chip, |a, w, t| {
        w.set_keywords(
            split_tags(&w.get_keywords())
                .into_iter()
                .filter(|s| s.as_str() != t.as_str())
                .collect::<Vec<_>>()
                .join("，")
                .into(),
        );
        a.suggest(w);
    });
    bind!(on_qq_action, |a, w, s, i| a.qq_action(w, &s, i as usize));
    bind!(on_draft_click, |a, w, i, s| a
        .draft_click(w, i as usize, &s));
    bind!(on_manage_tags, |a, w, op, value| a
        .manage_tags(w, &op, &value));
    bind!(on_manage, |a, w, i| a.category_dialog(w, i));
    bind!(on_select_cat, |a, w, i| {
        if w.get_in_trash() || a.lib.categories[i as usize].id == TRASH {
            w.set_query("".into());
            w.set_format(0);
            w.set_matches(Default::default());
            a.filter.clear();
            a.picked.clear();
            w.set_picked(0);
            w.set_batch(false);
        }
        a.category = i as usize;
        a.nav(w);
        a.layout(w, true)
    });
    bind!(on_tag, |a, w, s| a.select_tag(w, s.to_string()));
    bind!(on_action, |a, w, s| a.action(w, &s));
    bind!(on_item, |a, w, i, s| a.item(w, i as usize, &s));
    bind!(
        on_scroll_to,
        |a, w, y| if !w.get_detail() && !w.get_zoom() && w.get_panel().is_empty() {
            a.scroll(w, y, false)
        }
    );
    let weak = ui.as_weak();
    ui.on_window_action(move |s| {
        let w = weak.unwrap();
        match s.as_str() {
            "drag" => {
                w.window().with_winit_window(|win| {
                    let _ = win.drag_window();
                });
            }
            "resize" => {
                w.window().with_winit_window(|win| {
                    let _ = win.drag_resize_window(
                        slint::winit_030::winit::window::ResizeDirection::SouthEast,
                    );
                });
            }
            "maximize" => w.window().set_maximized(!w.window().is_maximized()),
            "minimize" => w.window().set_minimized(true),
            "quit" if w.get_panel() != "saving" && w.get_update_state() != "installing" => {
                let _ = slint::quit_event_loop();
            }
            _ => {}
        }
    });
    let drops = Rc::new(RefCell::new(Vec::new()));
    {
        let pending = drops.clone();
        ui.window().on_winit_window_event(move |_, ev| {
            use slint::winit_030::{EventResult, winit::event::WindowEvent};
            if let WindowEvent::DroppedFile(path) = ev {
                pending.borrow_mut().push(path.clone());
            }
            if (test || check) && matches!(ev, WindowEvent::RedrawRequested) {
                bench::DRAWS.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
            }
            EventResult::Propagate
        });
    }
    ui.show()?;
    ui.window().set_size(slint::LogicalSize::new(1280., 820.));
    if test || check {
        ui.window()
            .set_position(slint::PhysicalPosition::new(-6000, -4000));
    } else {
        use windows_sys::Win32::{
            Foundation::RECT,
            UI::WindowsAndMessaging::{SPI_GETWORKAREA, SystemParametersInfoW},
        };
        let mut r = RECT::default();
        if unsafe { SystemParametersInfoW(SPI_GETWORKAREA, 0, (&raw mut r).cast(), 0) } != 0 {
            let scale = ui.window().scale_factor();
            let width = ((r.right - r.left) as f32 / scale - 32.).clamp(1000., 1280.);
            let height = ((r.bottom - r.top) as f32 / scale - 32.).clamp(650., 820.);
            ui.window().set_size(slint::LogicalSize::new(width, height));
            ui.window().set_position(slint::PhysicalPosition::new(
                r.left + (r.right - r.left - (width * scale) as i32).max(0) / 2,
                r.top + (r.bottom - r.top - (height * scale) as i32).max(0) / 2,
            ));
        }
    }
    let mut frame = frame::Frame::default();
    frame.update(ui.window());
    app.borrow_mut().layout(&ui, true);
    let weak = ui.as_weak();
    let timer = Timer::default();
    let mut suite = (!empty && (test || check)).then(|| bench::Suite::new(check));
    let mut empty_step = 0;
    timer.start(TimerMode::Repeated, Duration::from_millis(16), move || {
        let w = weak.unwrap();
        let mut a = app.borrow_mut();
        frame.update(w.window());
        if !drops.borrow().is_empty() {
            a.stage(&w, drops.take());
        }
        a.poll(&w);
        if empty {
            empty_step += 1;
            match empty_step {
                8 => {
                    assert_eq!(w.get_total(), 0);
                    a.action(&w, "compose");
                }
                16 => {
                    assert!(w.get_creating());
                    a.action(&w, "save");
                    assert_eq!(w.get_count(), 1);
                }
                24 => {
                    assert_eq!(a.lib.memes[0].art(), 0);
                    slint::quit_event_loop().unwrap();
                }
                _ => {}
            }
        }
        if let Some(b) = suite.as_mut() {
            b.tick(&mut a, &w);
        }
    });
    slint::run_event_loop()?;
    Ok(())
}
fn main() {
    if let Err(e) = run() {
        if std::env::args()
            .any(|s| matches!(s.as_str(), "--check-empty" | "--check-ui" | "--benchmark"))
        {
            eprintln!("{e}");
            std::process::exit(1);
        }
        let text = format!("无法启动 RuriRuri 独立版。\n{e}\0")
            .encode_utf16()
            .collect::<Vec<_>>();
        unsafe {
            windows_sys::Win32::UI::WindowsAndMessaging::MessageBoxW(
                std::ptr::null_mut(),
                text.as_ptr(),
                windows_sys::w!("RuriRuri · Slint"),
                0x10,
            );
        }
        std::process::exit(1);
    }
}

#[cfg(test)]
mod recommendation_tests {
    use super::*;
    #[test]
    fn recommendations_use_title_and_shared_tags_and_search_excludes_selected() {
        let library = Library {
            memes: vec![Meme {
                tags: vec!["猫".into(), "睡觉".into()],
                ..Default::default()
            }],
            categories: vec![],
            recent_ids: vec![],
        };
        let tags = vec![
            ("猫".into(), 5),
            ("喵喵".into(), 3),
            ("睡觉".into(), 1),
            ("困".into(), 1),
        ];
        let active = vec!["猫".to_string()];
        assert_eq!(
            library.tag_suggestions(&tags, "好困", &active, ""),
            ["困", "睡觉", "喵喵"]
        );
        assert_eq!(
            library.tag_suggestions(&tags, "好困", &active, "#觉"),
            ["睡觉"]
        );
        assert!(
            library
                .tag_suggestions(&tags, "好困", &active, "猫")
                .is_empty()
        );
    }
}
