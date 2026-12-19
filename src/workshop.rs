use super::*;
use resvg::{tiny_skia, usvg};

struct Template {
    id: &'static str,
    label: &'static str,
    caption: &'static str,
    svg: &'static str,
}
macro_rules! template {
    ($id:literal, $label:literal,$caption:literal) => {
        Template {
            id: $id,
            label: $label,
            caption: $caption,
            svg: include_str!(concat!("../assets/workshop/", $id, ".svg")),
        }
    };
}
const TEMPLATES: &[Template] = &[
    template!("capybara_bath", "水豚泡汤", "心平气和 享受当下"),
    template!("cat_crying", "破防小猫", "这班是一天也不想上了"),
    template!("shiba_shock", "震惊柴犬", "我直接好家伙！"),
    template!("sloth_coffee", "咖啡树懒", "早起等于直接失智"),
    template!("duck_thumbsup", "点赞黄鸭", "稳如老狗 绝对妥当"),
    template!("panda_bamboo", "干饭熊猫", "没有什么是一顿饭解决不了的"),
    template!("tea_pepe", "淡定品茶", "看戏吃瓜 悠闲自在"),
    template!("keyboard_warrior", "疯狂对线", "按键已冒火 重构就现在"),
    template!("hamster_confused", "迷茫仓鼠", "我是谁？我在哪？"),
    template!("heart_cat", "比心萌猫", "超级喜欢你 ❤"),
    template!("seal_nodding", "点头海豹", "嗯嗯，收到啦"),
];
const TONES: [(&str, &str, &str); 5] = [
    ("teal", "#f0fdfa", "#cff8e9"),
    ("warm-amber", "#fffbeb", "#ffebcd"),
    ("mint", "#ecfdf5", "#ccfbf1"),
    ("peach", "#fff1f2", "#fef3e2"),
    ("warm-cream", "#faf7f2", "#f3ede2"),
];
#[derive(Clone, serde::Serialize, Deserialize)]
pub struct Style {
    template: String,
    tone: String,
    animated: bool,
}
impl Style {
    pub fn read(w: &Gallery) -> Option<Self> {
        Some(Self {
            template: TEMPLATES.get(w.get_art_index() as usize)?.id.into(),
            tone: TONES.get(w.get_tone() as usize)?.0.into(),
            animated: w.get_art_motion(),
        })
    }
    pub fn apply(&self, m: &mut Meme) {
        m.svg_type = Some(self.template.clone());
        m.bg_tone = Some(self.tone.clone());
        m.kind = if self.animated { "gif" } else { "png" }.into();
        m.file_size = "工坊模板".into();
    }
}
impl Meme {
    pub fn art(&self) -> i32 {
        if self.image_file.is_some() {
            return -1;
        }
        TEMPLATES
            .iter()
            .position(|t| Some(t.id) == self.svg_type.as_deref())
            .map_or(-1, |i| i as i32)
    }
    pub fn tone(&self) -> i32 {
        TONES
            .iter()
            .position(|t| Some(t.0) == self.bg_tone.as_deref())
            .unwrap_or(4) as i32
    }
    fn description(&self) -> String {
        let tail = self
            .caption
            .as_deref()
            .filter(|s| !s.is_empty())
            .map(|s| format!(" - {s}"))
            .unwrap_or_default();
        format!("[表情包: {}{tail}]", self.title)
    }
}

pub fn setup(w: &Gallery) {
    w.set_template_names(strings(TEMPLATES.iter().map(|t| t.label)));
    w.set_art_index(-1);
}
impl App {
    pub fn compose(&mut self, w: &Gallery) {
        w.set_panel("".into());
        let category = self
            .lib
            .categories
            .get(self.category)
            .filter(|c| !system(&c.id))
            .or_else(|| self.lib.editable().find(|c| c.id == "pets"))
            .or_else(|| self.lib.editable().next());
        let Some(category) = category else {
            self.flash(w, "请先新建一个分类");
            return;
        };
        self.fill_editor(
            w,
            &Meme {
                category: category.id.clone(),
                tags: vec!["自制".into()],
                ..Default::default()
            },
        );
        w.set_creating(true);
        w.set_art_motion(true);
        w.set_tone(1);
        self.select_template(w, 0);
        w.set_detail(true);
        self.request(w);
    }
    pub fn select_template(&self, w: &Gallery, i: usize) {
        if let Some(t) = TEMPLATES.get(i) {
            let old = TEMPLATES.get(w.get_art_index() as usize);
            if w.get_name().is_empty()
                || old.is_some_and(|o| w.get_name().as_str() == format!("自制{}梗图", o.label))
            {
                w.set_name(format!("自制{}梗图", t.label).into());
            }
            if w.get_caption().is_empty() || old.is_some_and(|o| w.get_caption() == o.caption) {
                w.set_caption(t.caption.into());
            }
            w.set_art_index(i as i32);
            self.suggest(w);
        }
    }
    pub fn save_template(&mut self, w: &Gallery) {
        let Some(style) = Style::read(w) else { return };
        let stamp = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap_or_default()
            .as_nanos();
        let mut m = Meme {
            id: format!("studio-{stamp}"),
            width: 360,
            height: 396,
            is_favorite: true,
            ..Default::default()
        };
        let Some(fields) = self.fields(w, &m) else {
            self.flash(w, "请输入表情名称");
            return;
        };
        fields.apply(&mut m);
        style.apply(&mut m);
        if m.tags.is_empty() {
            m.tags.push("自制".into());
        }
        if self.store.insert(&mut self.lib, vec![m]).is_err() {
            self.flash(w, "未能保存，请检查磁盘空间");
            return;
        }
        self.after_insert(w);
        self.flash(w, "新表情已保存并加入收藏");
    }
    pub fn copy_art(&mut self, w: &Gallery, idx: usize) {
        let mut m = self.lib.memes[idx].clone();
        if w.get_detail() {
            if let Some(fields) = self.fields(w, &m) {
                fields.apply(&mut m);
            }
            if let Some(style) = Style::read(w) {
                style.apply(&mut m);
            }
        }
        if w.get_zoom() {
            let ok = clipboard_win::set_clipboard_string(&m.description()).is_ok();
            self.flash(
                w,
                if ok {
                    "已复制表情描述"
                } else {
                    "剪贴板不可用"
                },
            );
            return;
        }
        if render(&m).is_some_and(|pixels| clipboard::copy_png(&pixels)) {
            self.copied(w, idx, "已复制工坊表情 · PNG");
        } else {
            self.flash(w, "图片复制失败，请检查剪贴板");
        }
    }
}

// Only rasterize at copy time. All SVG shapes come from the bundled template assets.
fn render(m: &Meme) -> Option<image::RgbaImage> {
    let template = TEMPLATES.get(m.art() as usize)?;
    let (_, a, b) = TONES[m.tone() as usize];
    let body = template.svg.split_once('>')?.1.rsplit_once("</svg>")?.0;
    let caption = m.caption.as_deref().unwrap_or_default();
    let text = caption
        .chars()
        .filter(|c| !c.is_control())
        .take(36)
        .collect::<String>()
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;");
    let size = (324 / caption.chars().count().max(1)).clamp(9, 24);
    let y = if text.is_empty() { 39 } else { 11 };
    let svg = format!(
        r##"<svg xmlns="http://www.w3.org/2000/svg" width="720" height="792" viewBox="0 0 360 396" font-family="Microsoft YaHei">
        <defs><linearGradient id="g" x2="1" y2="1"><stop stop-color="{a}"/><stop offset="1" stop-color="{b}"/></linearGradient></defs>
        <rect width="360" height="396" fill="url(#g)"/>
        <g transform="translate(20 {y}) scale(1.6)">{body}</g>
        <text x="180" y="358" font-size="{size}" font-weight="bold" fill="#292524" text-anchor="middle">{text}</text>
    </svg>"##
    );
    let mut options = usvg::Options::default();
    let fonts = PathBuf::from(std::env::var_os("WINDIR")?).join("Fonts");
    for f in ["msyhbd.ttc", "msyh.ttc", "seguisym.ttf"] {
        let _ = options.fontdb_mut().load_font_file(fonts.join(f));
    }
    let tree = usvg::Tree::from_str(&svg, &options).ok()?;
    let mut pixmap = tiny_skia::Pixmap::new(720, 792)?;
    resvg::render(
        &tree,
        tiny_skia::Transform::identity(),
        &mut pixmap.as_mut(),
    );
    image::RgbaImage::from_raw(720, 792, pixmap.take())
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn renders_original_templates_and_escapes_user_caption() {
        for (i, t) in TEMPLATES.iter().enumerate() {
            let mut m = Meme {
                svg_type: Some(t.id.into()),
                caption: Some("摸鱼<&>测试".into()),
                ..Default::default()
            };
            assert_eq!(m.art(), i as i32);
            let image = render(&m).unwrap();
            assert!(image.pixels().filter(|p| p.0[0] < 160).count() > 600);
            assert!(image.rows().skip(668).flatten().any(|p| p.0[0] < 100));
            m.image_file = Some("real.png".into());
            assert_eq!(m.art(), -1);
        }
    }
}
