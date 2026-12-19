use super::*;
use base64::{Engine, engine::general_purpose::STANDARD};
use serde_json::{Value, json};
use std::sync::{Arc, Weak, mpsc};
use ureq::tls::{RootCerts, TlsConfig, TlsProvider};

const PROVIDERS: [&str; 6] = [
    "lmstudio",
    "dashscope",
    "bigmodel",
    "custom",
    "openai",
    "vertex",
];
const OPENAI_URL: &str = "https://api.openai.com/v1";
const PRESETS: [(&str, &str); 6] = [
    ("http://127.0.0.1:1234/v1", "uncategorized"),
    (
        "https://dashscope.aliyuncs.com/compatible-mode/v1",
        "qwen-vl-max-latest",
    ),
    ("https://open.bigmodel.cn/api/paas/v4", "glm-4v-plus"),
    ("http://127.0.0.1:8000/v1", ""),
    (OPENAI_URL, "gpt-5.4-mini"),
    ("", "google/gemini-3.5-flash"),
];
#[derive(serde::Serialize, Deserialize, Clone)]
#[serde(default)]
pub struct Config {
    pub url: String,
    pub model: String,
    pub provider: String,
    pub vertex_project: String,
    pub vertex_location: String,
    pub enabled: bool,
    pub auto_analyze: bool,
    pub max_tags: usize,
    pub max_concurrency: usize,
    pub protected_keys: HashMap<String, String>,
    pub profiles: HashMap<String, (String, String)>,
}
impl Default for Config {
    fn default() -> Self {
        Self {
            url: "http://127.0.0.1:1234/v1".into(),
            model: String::new(),
            provider: "lmstudio".into(),
            vertex_project: String::new(),
            vertex_location: "global".into(),
            enabled: true,
            auto_analyze: false,
            max_tags: 5,
            max_concurrency: 2,
            protected_keys: HashMap::new(),
            profiles: HashMap::new(),
        }
    }
}
impl Config {
    fn requires_key(&self) -> bool {
        matches!(
            self.provider.as_str(),
            "dashscope" | "bigmodel" | "openai" | "vertex"
        )
    }
    fn missing_key(&self) -> bool {
        self.requires_key() && !self.protected_keys.contains_key(&self.scope())
    }
    pub fn automatic(&self) -> bool {
        self.enabled && self.auto_analyze && !self.missing_key()
    }
    fn scope(&self) -> String {
        format!("RuriRuri-Slint/v1/{}/{}", self.provider, self.url)
    }
    pub fn key(&self) -> Result<String, String> {
        let scope = self.scope();
        match self.protected_keys.get(&scope) {
            Some(enc) => secrets::open(enc, &scope),
            None => Ok(String::new()),
        }
    }
    pub fn set_key(&mut self, key: &str) -> Result<(), String> {
        let scope = self.scope();
        if key.is_empty() {
            self.protected_keys.remove(&scope);
        } else {
            let protected = secrets::seal(key, &scope)?;
            self.protected_keys.insert(scope, protected);
        }
        Ok(())
    }
    pub fn validate(&self) -> Result<(), String> {
        if self.provider == "openai" && self.url != OPENAI_URL {
            return Err("OpenAI 凭证仅可用于官方接口".into());
        }
        if self.provider == "vertex"
            && self.url != vertex::endpoint(&self.vertex_project, &self.vertex_location)?
        {
            return Err("Vertex AI 地址与项目或区域不一致".into());
        }
        let uri = self
            .url
            .parse::<ureq::http::Uri>()
            .map_err(|_| "请填写完整接口地址")?;
        let host = uri.host().ok_or("接口缺少主机名")?;
        let local = matches!(host, "127.0.0.1" | "localhost" | "[::1]");
        if uri.query().is_some()
            || self.url.contains(['@', '#'])
            || !(uri.scheme_str() == Some("https") || local && uri.scheme_str() == Some("http"))
        {
            return Err("请使用 HTTPS 或本机 HTTP 地址，不要在地址中填写密钥".into());
        }
        if self.model.is_empty() {
            return Err("请先填写视觉模型名称".into());
        }
        Ok(())
    }
    fn read(&self, w: &Gallery) -> Self {
        let mut next = Self {
            provider: PROVIDERS[w.get_provider().clamp(0, PROVIDERS.len() as i32 - 1) as usize]
                .to_owned(),
            enabled: w.get_ai_enabled(),
            auto_analyze: w.get_ai_auto(),
            max_tags: w.get_limit_tags().clamp(1, 8) as usize,
            max_concurrency: w.get_limit_jobs().clamp(1, 8) as usize,
            url: w
                .get_ai_url()
                .trim()
                .trim_end_matches('/')
                .trim_end_matches("/chat/completions")
                .to_string(),
            model: w.get_ai_model().trim().to_owned(),
            ..self.clone()
        };
        if next.provider == "vertex" {
            next.vertex_project = w.get_vertex_project().trim().to_owned();
            next.vertex_location = w.get_vertex_location().trim().to_ascii_lowercase();
            next.url =
                vertex::endpoint(&next.vertex_project, &next.vertex_location).unwrap_or_default();
            if !next.model.is_empty() && !next.model.contains('/') {
                next.model = format!("google/{}", next.model);
            }
        }
        next.profiles.insert(
            self.provider.clone(),
            (self.url.clone(), self.model.clone()),
        );
        next.profiles.insert(
            next.provider.clone(),
            (next.url.clone(), next.model.clone()),
        );
        next
    }
    fn draft_key(&self, w: &Gallery, session: &Session) -> Result<String, String> {
        if self.provider == "vertex" {
            if let Some(raw) = &session.imported {
                return Ok(raw.clone());
            }
        } else if !w.get_ai_key().trim().is_empty() {
            return Ok(w.get_ai_key().trim().to_string());
        }
        if w.get_clear_key() {
            return Ok(String::new());
        }
        self.key()
    }
    fn select_profile(&self, w: &Gallery) {
        let idx = w.get_provider().clamp(0, PROVIDERS.len() as i32 - 1) as usize;
        let (url, model) = if self.provider == PROVIDERS[idx] {
            (self.url.as_str(), self.model.as_str())
        } else if let Some(p) = self.profiles.get(PROVIDERS[idx]) {
            (p.0.as_str(), p.1.as_str())
        } else {
            PRESETS[idx]
        };
        w.set_vertex_project(self.vertex_project.as_str().into());
        w.set_vertex_location(self.vertex_location.as_str().into());
        w.set_ai_url(
            if PROVIDERS[idx] == "openai" {
                OPENAI_URL
            } else {
                url
            }
            .into(),
        );
        w.set_ai_model(model.into());
        w.set_ai_key("".into());
        w.set_clear_key(false);
        self.refresh_slot(w);
    }
    fn refresh_slot(&self, w: &Gallery) {
        let c = self.read(w);
        w.set_ai_stored(c.protected_keys.contains_key(&c.scope()));
        w.set_ai_required(c.requires_key());
        w.set_ai_status("".into());
    }
}
#[derive(Default)]
pub struct Session {
    picker: Option<mpsc::Receiver<Result<Option<vertex::Import>, String>>>,
    imported: Option<String>,
    batch: Option<Batch>,
    suggestions: Vec<String>,
    pub pending: Option<(mpsc::Receiver<Result<Advice, String>>, Arc<()>)>,
}
impl Session {
    pub fn clear_import(&mut self, w: &Gallery) {
        self.picker = None;
        self.imported = None;
        w.set_google_ready(false);
    }
    pub fn apply_google(&mut self, w: &Gallery, cfg: &Config, imported: vertex::Import) {
        if w.get_vertex_project().trim().is_empty() {
            w.set_vertex_project(imported.project.into());
        }
        self.imported = Some(imported.json);
        w.set_google_ready(true);
        w.set_clear_key(false);
        cfg.refresh_slot(w);
        w.set_ai_status("凭证格式有效，保存后将使用 Windows 加密存储".into());
    }
}
#[derive(Clone)]
pub struct Advice {
    title: String,
    tags: Vec<String>,
}

fn parse(content: &str, vocabulary: &[String], limit: usize) -> Result<Advice, String> {
    let raw = content
        .find('{')
        .zip(content.rfind('}'))
        .and_then(|(a, b)| content.get(a..=b))
        .ok_or("模型没有返回 JSON")?;
    let v: Value = serde_json::from_str(raw).map_err(|_| "模型返回的 JSON 无法解析")?;
    let title = v["title"]
        .as_str()
        .or_else(|| v["name"].as_str())
        .unwrap_or("")
        .replace(
            |c: char| "#《》【】[]（）()\"'“”‘’！!？?。，,.~～…".contains(c),
            "",
        )
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .chars()
        .filter(|c| !c.is_control())
        .take(16)
        .collect::<String>();
    let known = vocabulary
        .iter()
        .map(String::as_str)
        .collect::<HashSet<_>>();
    let mut candidates = Vec::<(String, bool, f64)>::new();
    let mut positions = HashMap::<String, usize>::new();
    for item in v["tags"].as_array().into_iter().flatten() {
        let Some(raw_label) = item
            .as_str()
            .or_else(|| item["tag"].as_str())
            .or_else(|| item["name"].as_str())
            .or_else(|| item["label"].as_str())
        else {
            continue;
        };
        let score = item.get("confidence").or_else(|| item.get("score"));
        let mut confidence = score
            .and_then(|s| s.as_f64().or_else(|| s.as_str()?.parse().ok()))
            .filter(|n| n.is_finite())
            .unwrap_or(0.8);
        if confidence > 1.0 {
            confidence /= 100.0;
        }
        confidence = confidence.clamp(0.0, 1.0);
        for piece in raw_label.split([',', '，', '、', ';', '；']) {
            let tag = piece
                .trim()
                .trim_matches('#')
                .split_whitespace()
                .collect::<Vec<_>>()
                .join(" ")
                .chars()
                .filter(|c| !c.is_control())
                .take(16)
                .collect::<String>();
            if tag.is_empty() {
                continue;
            }
            if let Some(&index) = positions.get(&tag) {
                candidates[index].2 = candidates[index].2.max(confidence);
            } else {
                positions.insert(tag.clone(), candidates.len());
                let existing = known.contains(tag.as_str());
                candidates.push((tag, existing, confidence));
            }
        }
    }
    // Stable ties preserve the order in which the model suggested tags.
    candidates.sort_by(|a, b| b.1.cmp(&a.1).then_with(|| b.2.total_cmp(&a.2)));
    let existing = candidates.partition_point(|(_, known, _)| *known);
    let tags = candidates
        .into_iter()
        .take(limit.clamp(1, 8).min(existing + 2))
        .map(|(tag, _, _)| tag)
        .collect::<Vec<_>>();
    if title.is_empty() && tags.is_empty() {
        return Err("没有可用的名称或标签".into());
    }
    Ok(Advice { title, tags })
}

fn retryable(status: u16, body: &str) -> bool {
    if status >= 500 {
        return true;
    }
    if status != 400 {
        return false;
    }
    let s = body.to_lowercase();
    let normalized = s.replace([' ', '\n', '\t', '\r', '\\'], "");
    (s.contains("engine") || s.contains("predict stream"))
        && normalized.split("\"code\":").skip(1).any(|part| {
            part.get(..3)
                .and_then(|s| s.parse::<u16>().ok())
                .is_some_and(|n| (500..600).contains(&n))
        })
}

fn completion(
    agent: &ureq::Agent,
    url: &str,
    key: &str,
    data: &Value,
    testing: bool,
    alive: &Weak<()>,
) -> Result<Value, String> {
    let attempts = if testing { 1 } else { 3 };
    for attempt in 1..=attempts {
        if alive.strong_count() == 0 {
            return Err("已停止识别".into());
        }
        let mut req = agent.post(url);
        if !key.is_empty() {
            req = req.header("Authorization", format!("Bearer {key}"));
        }
        match req.send_json(data) {
            Ok(mut r) => {
                let status = r.status().as_u16();
                if (300..400).contains(&status) {
                    return Err("请填写最终模型地址，无法自动跳转".into());
                }
                if r.status().is_success() {
                    match r.body_mut().with_config().limit(1024 * 1024).read_json() {
                        Ok(v) => return Ok(v),
                        Err(ureq::Error::Io(_) | ureq::Error::Timeout(_)) if attempt < attempts => {
                        }
                        Err(_) => return Err("无法读取模型响应".into()),
                    }
                } else {
                    let body = if status == 400 {
                        r.body_mut()
                            .with_config()
                            .limit(16 * 1024)
                            .read_to_string()
                            .unwrap_or_default()
                    } else {
                        String::new()
                    };
                    if attempt == attempts || !retryable(status, &body) {
                        return Err(format!(
                            "模型接口返回 HTTP {status}，请检查地址、模型和密钥"
                        ));
                    }
                }
            }
            Err(ureq::Error::Io(_) | ureq::Error::Timeout(_)) if attempt < attempts => {}
            Err(_) => return Err("连接失败，请检查服务地址、网络或超时设置".into()),
        }
        std::thread::sleep(Duration::from_millis(if cfg!(test) {
            5
        } else {
            1500 * attempt
        }));
    }
    Err("请求未完成".into())
}

fn payload(config: &Config, messages: Vec<Value>) -> Value {
    match config.provider.as_str() {
        "openai" => json!({"model":config.model,"max_completion_tokens":2048,"messages":messages}),
        "vertex" => json!({"model":config.model,"max_tokens":4096,"messages":messages}),
        _ => json!({"model":config.model,"temperature":0.2,"max_tokens":500,"messages":messages}),
    }
}

fn request(
    alive: Weak<()>,
    config: Config,
    key: String,
    path: Option<PathBuf>,
    tags: Vec<String>,
) -> Result<Advice, String> {
    config.validate()?;
    if config.requires_key() && key.is_empty() {
        return Err(if config.provider == "vertex" {
            "请先选择 Google 凭证 JSON"
        } else {
            "请先填写此服务的 API 密钥"
        }
        .into());
    }
    let testing = path.is_none();
    let rgb = if let Some(p) = path {
        let mut reader = image::ImageReader::open(p)
            .and_then(|r| r.with_guessed_format())
            .map_err(|_| "无法读取图片")?;
        let mut limits = image::Limits::default();
        limits.max_alloc = Some(160 * 1024 * 1024);
        reader.limits(limits);
        let img = reader.decode().map_err(|_| "无法解码图片")?;
        let mut pixels = img
            .thumbnail(img.width().min(768), img.height().min(768))
            .into_rgba8();
        for p in pixels.pixels_mut() {
            let a = p.0[3] as u32;
            for value in &mut p.0[..3] {
                *value = ((*value as u32 * a + 255 * (255 - a)) / 255) as u8;
            }
        }
        image::DynamicImage::ImageRgba8(pixels).into_rgb8()
    } else {
        image::RgbImage::from_pixel(64, 64, image::Rgb([255, 0, 0]))
    };
    let mut buf = Vec::new();
    image::codecs::jpeg::JpegEncoder::new_with_quality(&mut buf, 85)
        .encode_image(&rgb)
        .map_err(|_| "无法生成识别预览")?;
    let mut messages = Vec::new();
    let text = if testing {
        "只回答图片的主要颜色。".to_owned()
    } else {
        const SYSTEM_PROMPT: &str = r#"你是中文表情包命名与标签助手。
结合画面、图中文字、角色、情绪、动作、场景和网络梗语境判断。
命名规则（title）：
1. 如果图中有明确文字（台词、配文、梗文字），直接提取最核心、最有代表性的短句作为名称，去掉换行、语气标点和署名，保留原句风格；
2. 如果图中没有文字，根据画面角色、情绪、动作或梗点自由生成一个2到8个汉字的生动名称，不受词表限制；
3. 名称不超过16个汉字，不要加书名号、引号或#号。
4. 如果可以识别到角色名，返回标签中包含角色名。
标签规则（tags）：优先使用给定词表中的标签，允许最多两个简短准确的新标签。
标签必须是简短中文词组，不带#号，每个不超过8个汉字。
只返回 JSON：{"title":"名称","tags":[{"tag":"标签","confidence":0.9}]}"#;
        let system = format!("{SYSTEM_PROMPT}\n可选词表：{}", tags.join("、"));
        messages.push(json!({"role":"system", "content":system}));
        format!(
            "请为这张表情包生成一个名称，并返回最多{}个标签。有文字时名称取自图中文字，无文字时自由命名。",
            config.max_tags.clamp(1, 8)
        )
    };
    messages.push(json!({"role":"user","content":[
        {"type":"text","text":text},
        {"type":"image_url","image_url":{"url":format!("data:image/jpeg;base64,{}",STANDARD.encode(buf))}}
    ]}));
    let data = payload(&config, messages);
    let agent = ureq::Agent::config_builder()
        .http_status_as_error(false)
        .max_redirects(0)
        .proxy(None)
        .timeout_global(Some(Duration::from_secs(60)))
        .tls_config(
            TlsConfig::builder()
                .provider(TlsProvider::NativeTls)
                .root_certs(RootCerts::PlatformVerifier)
                .build(),
        )
        .build()
        .new_agent();
    if alive.strong_count() == 0 {
        return Err("已停止识别".into());
    }
    let key = if config.provider == "vertex" {
        vertex::access_token(&agent, &key)?
    } else {
        key
    };
    let result = completion(
        &agent,
        &format!("{}/chat/completions", config.url),
        &key,
        &data,
        testing,
        &alive,
    )?;
    let content = result["choices"][0]["message"]["content"]
        .as_str()
        .ok_or("请使用兼容 Chat Completions 的视觉模型")?;
    if testing {
        if !content.contains('红') && !content.to_lowercase().contains("red") {
            return Err("服务已响应，未正确识别测试图片".into());
        }
        return Ok(Advice {
            title: "".into(),
            tags: vec![],
        });
    }
    parse(content, &tags, config.max_tags)
}

impl App {
    pub fn ai_action(&mut self, w: &Gallery, op: &str) {
        let cfg = self.store.vision();
        match op {
            "settings" => {
                w.set_provider(
                    PROVIDERS
                        .iter()
                        .position(|&s| s == cfg.provider)
                        .unwrap_or(3) as i32,
                );
                w.set_ai_enabled(cfg.enabled);
                w.set_ai_auto(cfg.auto_analyze);
                w.set_limit_tags(cfg.max_tags.clamp(1, 8) as i32);
                w.set_limit_jobs(cfg.max_concurrency.clamp(1, 8) as i32);
                cfg.select_profile(w);
                w.set_ai_status("".into());
                w.set_panel("settings".into());
            }
            "select-provider" => {
                self.ai.clear_import(w);
                self.ai.pending = None;
                w.set_ai_busy(false);
                // Changing the service should not silently opt new imports into a different cloud.
                if matches!(w.get_provider(), 4 | 5)
                    && PROVIDERS[w.get_provider() as usize] != cfg.provider
                {
                    w.set_ai_auto(false);
                }
                cfg.select_profile(w);
            }
            "pick-google"
                if w.get_panel() == "settings"
                    && w.get_provider() == 5
                    && self.ai.picker.is_none() =>
            {
                let owner = frame::hwnd(w.window()) as usize;
                let (tx, rx) = mpsc::channel();
                self.ai.picker = Some(rx);
                std::thread::spawn(move || {
                    let _ = tx.send(vertex::pick(owner));
                });
            }
            "url-changed" => cfg.refresh_slot(w),
            "save-ai" => {
                let mut c = cfg.read(w);
                if let Err(e) = c.validate() {
                    w.set_ai_status(e.into());
                    return;
                }
                let replacement = if c.provider == "vertex" {
                    self.ai.imported.as_deref().unwrap_or("").to_owned()
                } else {
                    w.get_ai_key().trim().to_owned()
                };
                if w.get_clear_key() || !replacement.is_empty() {
                    if let Err(msg) = c.set_key(&replacement) {
                        w.set_ai_status(msg.into());
                        return;
                    }
                }
                let automatic = c.automatic();
                let needs_key = c.missing_key() && c.enabled;
                if self.store.save_vision(c).is_err() {
                    self.flash(w, "配置保存失败");
                    return;
                }
                w.set_automatic(automatic);
                self.action(w, "dismiss");
                self.flash(
                    w,
                    if needs_key {
                        "设置已保存，补充服务凭证后即可识别"
                    } else {
                        "视觉模型设置已保存"
                    },
                );
            }
            "run-batch-ai" if w.get_panel() == "confirm-batch" => {
                self.action(w, "dismiss");
                self.start_batch(w, 0);
            }
            "recognize" | "batch-ai" => {
                if self.queue.scan.is_some() {
                    self.flash(w, "请等待查重完成");
                    return;
                }
                if self.ai.batch.is_some() || self.ai.pending.is_some() {
                    self.flash(w, "正在识别，请稍候");
                    return;
                }
                if !cfg.enabled || cfg.validate().is_err() || cfg.missing_key() {
                    self.ai_action(w, "settings");
                    return;
                }
                let batch = op == "batch-ai";
                if batch {
                    let count = self
                        .queue
                        .drafts
                        .iter()
                        .filter(|d| d.include && d.advice.is_none())
                        .count();
                    if count == 0 {
                        self.flash(w, "勾选项中没有待识别的图片");
                        return;
                    }
                    w.set_pending_count(count as i32);
                } else if let Some(d) = self.queue.drafts.get(self.queue.index) {
                    if let Some(suggestion) = d.advice.clone() {
                        w.set_ai_title(suggestion.title.into());
                        self.ai.suggestions = suggestion.tags;
                        self.mark_ai(w);
                        w.set_panel("advice".into());
                        return;
                    }
                }
                w.set_ai_url(if cfg.provider == "vertex" {
                    format!(
                        "Google Vertex AI  ·  {}  ·  {}",
                        cfg.vertex_project, cfg.vertex_location
                    )
                    .into()
                } else {
                    cfg.url.as_str().into()
                });
                w.set_ai_model(cfg.model.as_str().into());
                w.set_ai_status("".into());
                w.set_panel(if batch { "confirm-batch" } else { "confirm-ai" }.into());
            }
            "test-ai" | "run-ai" => {
                if self.ai.pending.is_some() {
                    return;
                }
                let testing = op == "test-ai";
                let config = if testing { cfg.read(w) } else { cfg.clone() };
                if let Err(e) = config.validate() {
                    w.set_ai_status(e.into());
                    return;
                }
                let vocab = if testing {
                    Vec::new()
                } else {
                    self.vision_vocab()
                };
                let key = match if testing {
                    config.draft_key(w, &self.ai)
                } else {
                    config.key()
                } {
                    Ok(key) => key,
                    Err(msg) => {
                        w.set_ai_status(msg.into());
                        return;
                    }
                };
                let path = if testing {
                    None
                } else if let Some(d) = self.queue.drafts.get(self.queue.index) {
                    Some(d.path.clone())
                } else if let Some(p) = self.file(w.get_current() as usize) {
                    Some(p)
                } else {
                    w.set_ai_status("无法读取图片".into());
                    return;
                };
                let (tx, rx) = mpsc::channel();
                w.set_ai_busy(true);
                w.set_ai_status(
                    if testing {
                        "正在验证视觉能力…"
                    } else {
                        "正在识别当前图片…"
                    }
                    .into(),
                );
                let active = Arc::new(());
                let alive = Arc::downgrade(&active);
                self.ai.pending = Some((rx, active));
                std::thread::spawn(move || {
                    let _ = tx.send(request(alive, config, key, path, vocab));
                });
            }
            "accept-ai" => {
                let title = w.get_ai_title();
                if !title.is_empty() {
                    w.set_name(title);
                    self.suggest(w);
                }
                self.flash(w, "名称已填入，保存后生效");
            }
            _ => {}
        }
    }
    pub fn mark_ai(&self, w: &Gallery) {
        let tags = split_tags(&w.get_keywords());
        let rows = self
            .ai
            .suggestions
            .iter()
            .map(|t| Nav {
                label: t.as_str().into(),
                selected: tags.contains(t),
                ..Default::default()
            })
            .collect::<Vec<_>>();
        w.set_ai_tags(ModelRc::new(VecModel::from(rows)));
    }
    pub fn poll_ai(&mut self, w: &Gallery) {
        if let Some(rx) = &self.ai.picker {
            match rx.try_recv() {
                Err(mpsc::TryRecvError::Empty) => return,
                Ok(Ok(Some(import))) => self.ai.apply_google(w, self.store.vision(), import),
                Ok(Ok(None)) => {}
                Ok(Err(message)) => w.set_ai_status(message.into()),
                _ => w.set_ai_status("无法读取 Google 凭证".into()),
            }
            self.ai.picker = None;
        }
        let Some((rx, _)) = &self.ai.pending else {
            return;
        };
        let result = match rx.try_recv() {
            Ok(r) => r,
            Err(mpsc::TryRecvError::Empty) => return,
            Err(_) => Err("识别任务已结束，请重试".into()),
        };
        self.ai.pending = None;
        w.set_ai_busy(false);
        match result {
            Err(e) => w.set_ai_status(e.into()),
            Ok(_) if w.get_panel() == "settings" => {
                w.set_ai_status("已连接，视觉模型正确识别了测试图片".into())
            }
            Ok(a) => {
                if let Some(d) = self.queue.drafts.get_mut(self.queue.index) {
                    d.advice = Some(a.clone());
                    d.ai_error.clear();
                    self.draft_status(w);
                    let mut tags = split_tags(&w.get_keywords());
                    for t in &a.tags {
                        if !tags.contains(t) && self.frequency.iter().any(|(s, _)| s == t) {
                            tags.push(t.clone())
                        }
                    }
                    w.set_keywords(tags.join("，").into());
                    self.suggest(w);
                }
                w.set_ai_title(a.title.into());
                self.ai.suggestions = a.tags;
                self.mark_ai(w);
                w.set_panel("advice".into());
            }
        }
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn accepts_mixed_labels() {
        let r = parse(
            r##"json {"title":"今天真好","tags":["#猫猫",{"tag":"开心"},"猫猫"]}"##,
            &[],
            5,
        )
        .unwrap();
        assert_eq!(r.tags, vec!["猫猫", "开心"]);
        assert_eq!(r.title, "今天真好");
        assert!(parse("invalid", &[], 5).is_err());
    }
    #[test]
    fn ranks_known_tags_first_and_keeps_at_most_two_new_ones() {
        let known = ["猫".into(), "困".into()];
        let json = r##"{"name":"《睡觉了！》","tags":[{"label":"#猫","score":0.1},
            {"tag":"新词一， 新词二；新词三","confidence":1},
            {"name":"困","score":0.6},{"tag":"猫","confidence":"95"}]}"##;
        let result = parse(json, &known, 8).unwrap();
        assert_eq!(result.title, "睡觉了");
        assert_eq!(result.tags, ["猫", "困", "新词一", "新词二"]);
        assert_eq!(parse(json, &known, 1).unwrap().tags, ["猫"]);
    }
    #[test]
    fn cloud_profiles_pin_destinations_and_select_model_parameters() {
        let mut c = Config {
            provider: "openai".into(),
            url: OPENAI_URL.into(),
            model: PRESETS[4].1.into(),
            auto_analyze: true,
            ..Default::default()
        };
        assert!(c.validate().is_ok() && c.missing_key());
        c.set_key("fake-openai").unwrap();
        assert!(c.automatic());
        let req = payload(&c, vec![]);
        assert!(req.get("max_tokens").is_none() && req.get("temperature").is_none());
        assert!(req["max_completion_tokens"].is_number());
        c.url = "https://example.invalid/v1".into();
        assert!(c.validate().is_err() && c.key().unwrap().is_empty());
        c.provider = "vertex".into();
        assert!(c.validate().is_err());
        c.vertex_project = "my-test".into();
        c.url = vertex::endpoint(&c.vertex_project, "global").unwrap();
        assert!(c.validate().is_ok() && !c.automatic());
        c.set_key("fake-google").unwrap();
        let stored = serde_json::to_string(&c).unwrap();
        assert!(!stored.contains("fake-openai") && !stored.contains("fake-google"));
        let mut copy: Config = serde_json::from_str(&stored).unwrap();
        assert_eq!(copy.key().unwrap(), "fake-google");
        copy.set_key("").unwrap();
        assert!(copy.missing_key());
        copy.provider = "openai".into();
        copy.url = OPENAI_URL.into();
        assert_eq!(copy.key().unwrap(), "fake-openai");
    }
    #[test]
    fn missing_cloud_key_blocks_auto_and_manual_requests() {
        let mut c = Config {
            provider: "dashscope".into(),
            url: "https://example.invalid/v1".into(),
            model: "mock".into(),
            auto_analyze: true,
            ..Config::default()
        };
        assert!(!c.automatic());
        assert!(
            request(
                Arc::downgrade(&Arc::new(())),
                c.clone(),
                String::new(),
                None,
                vec![]
            )
            .err()
            .unwrap()
            .contains("密钥")
        );
        c.set_key("dummy-credential").unwrap();
        assert!(c.automatic());
        let serialized = serde_json::to_string(&c).unwrap();
        assert!(!serialized.contains("dummy-credential"));
        let mut copy: Config = serde_json::from_str(&serialized).unwrap();
        assert_eq!(copy.key().unwrap(), "dummy-credential");
        copy.url.push_str("/other");
        assert!(!copy.automatic());
        assert!(copy.key().unwrap().is_empty());
    }
    #[test]
    fn ignores_legacy_custom_vocab() {
        let config: Config =
            serde_json::from_str(r#"{"vocab":"旧自定义标签","model":"mock"}"#).unwrap();
        assert_eq!(config.model, "mock");
        assert!(serde_json::to_value(config).unwrap().get("vocab").is_none());
    }
    #[test]
    fn retries_only_transient_failures() {
        assert!(retryable(503, ""));
        assert!(retryable(400, r#"{"error":"engine","code": 500}"#));
        assert!(!retryable(400, "bad parameters"));
        assert!(!retryable(401, ""));
        assert!(!retryable(429, ""));
        let agent = ureq::Agent::config_builder()
            .http_status_as_error(false)
            .proxy(None)
            .build()
            .new_agent();
        assert!(
            completion(
                &agent,
                "http://127.0.0.1:1",
                "",
                &json!({}),
                false,
                &Weak::new()
            )
            .unwrap_err()
            .contains("停止")
        );
    }
    #[test]
    fn test_local_vision() {
        use std::{
            io::{BufRead, BufReader, Read, Write},
            net::TcpListener,
        };
        let socket = TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}/v1", socket.local_addr().unwrap());
        let tags: Vec<_> = (0..300).map(|i| format!("标签{i}")).collect();
        let expected = tags.join("、");
        let server = std::thread::spawn(move || {
            for (i, testing) in [true, false, false, false].into_iter().enumerate() {
                let (mut stream, _) = socket.accept().unwrap();
                let mut reader = BufReader::new(&mut stream);
                let mut length = 0;
                let mut start = String::new();
                reader.read_line(&mut start).unwrap();
                assert!(start.starts_with("POST /v1/chat/completions "));
                let mut bearer = false;
                loop {
                    let mut line = String::new();
                    reader.read_line(&mut line).unwrap();
                    if line.trim().is_empty() {
                        break;
                    }
                    if line
                        .trim()
                        .eq_ignore_ascii_case("authorization: bearer local-fixture")
                    {
                        bearer = true;
                    }
                    if let Some(n) = line.to_lowercase().strip_prefix("content-length:") {
                        length = n.trim().parse().unwrap();
                    }
                }
                assert!(bearer);
                let mut data = vec![0; length];
                reader.read_exact(&mut data).unwrap();
                let v: Value = serde_json::from_slice(&data).unwrap();
                let messages = v["messages"].as_array().unwrap();
                let user = messages.last().unwrap();
                assert_eq!(user["role"], "user");
                assert!(
                    user["content"][1]["image_url"]["url"]
                        .as_str()
                        .unwrap()
                        .starts_with("data:image/jpeg;base64,")
                );
                let prompt = user["content"][0]["text"].as_str().unwrap();
                let content = if testing {
                    assert_eq!(messages.len(), 1);
                    assert_eq!(prompt, "只回答图片的主要颜色。");
                    "红色"
                } else {
                    assert_eq!(messages.len(), 2);
                    assert_eq!(messages[0]["role"], "system");
                    let system = messages[0]["content"].as_str().unwrap();
                    assert!(system.starts_with("你是中文表情包命名与标签助手。\n"));
                    assert!(system.contains("允许最多两个简短准确的新标签。"));
                    assert_eq!(system.split_once("\n可选词表：").unwrap().1, expected);
                    assert_eq!(
                        prompt,
                        "请为这张表情包生成一个名称，并返回最多1个标签。有文字时名称取自图中文字，无文字时自由命名。"
                    );
                    r#"{"title":"笑脸","tags":[{"tag":"开心","confidence":0.9},{"tag":"开心呀","confidence":0.8}]}"#
                };
                if i == 1 || i == 2 {
                    write!(
                        stream,
                        "HTTP/1.1 503 Unavailable\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"
                    )
                    .unwrap();
                    continue;
                }
                let response = json!({"choices":[{"message":{"content":content}}]}).to_string();
                write!(stream,"HTTP/1.1 200 OK\r\ncontent-type: application/json\r\ncontent-length: {}\r\nConnection: close\r\n\r\n{}",response.len(),response).unwrap();
            }
        });
        let c = Config {
            url,
            model: "mock".to_owned(),
            max_tags: 1,
            ..Default::default()
        };
        request(
            Arc::downgrade(&Arc::new(())),
            c.clone(),
            "local-fixture".into(),
            None,
            vec![],
        )
        .unwrap();
        let a = request(
            Arc::downgrade(&Arc::new(())),
            c,
            "local-fixture".into(),
            Some("assets/icon.png".into()),
            tags,
        )
        .unwrap();
        assert_eq!(a.title, "笑脸");
        assert_eq!(a.tags, vec!["开心"]);
        server.join().unwrap();
    }
}

struct Batch {
    active: Arc<()>,
    waiting: std::collections::VecDeque<usize>,
    running: usize,
    total: usize,
    done: usize,
    errors: usize,
    send: mpsc::Sender<(usize, Result<Advice, String>)>,
    receive: mpsc::Receiver<(usize, Result<Advice, String>)>,
    settings: Config,
    vocab: Vec<String>,
}

impl App {
    pub(crate) fn vision_vocab(&self) -> Vec<String> {
        self.frequency.iter().map(|(tag, _)| tag.clone()).collect()
    }
    pub fn start_auto(&mut self, w: &Gallery) {
        if self.store.vision().auto_analyze {
            self.start_batch(w, self.queue.auto_from);
        }
    }
    fn start_batch(&mut self, w: &Gallery, from: usize) {
        let cfg = self.store.vision();
        if !cfg.enabled
            || self.queue.scan.is_some()
            || self.ai.batch.is_some()
            || self.ai.pending.is_some()
            || cfg.validate().is_err()
            || self.queue.drafts.is_empty()
        {
            return;
        }
        if cfg.missing_key() {
            self.flash(w, "请在智能标签设置中补充服务凭证，本批未发送");
            return;
        }
        let waiting = self
            .queue
            .drafts
            .iter()
            .enumerate()
            .skip(from)
            .filter_map(|(i, d)| (d.include && d.advice.is_none()).then_some(i))
            .collect::<std::collections::VecDeque<_>>();
        if waiting.is_empty() {
            return;
        }
        let (send, receive) = mpsc::channel();
        let total = waiting.len();
        self.ai.batch = Some(Batch {
            active: Arc::new(()),
            waiting,
            running: 0,
            total,
            done: 0,
            errors: 0,
            send,
            receive,
            settings: cfg.clone(),
            vocab: self.vision_vocab(),
        });
        self.poll_batch(w);
    }
    pub fn stop_auto(&mut self, w: &Gallery) {
        self.ai.batch = None;
        w.set_auto_status("".into());
    }
    pub fn poll_batch(&mut self, w: &Gallery) {
        let Some(mut batch) = self.ai.batch.take() else {
            return;
        };
        while let Ok((idx, result)) = batch.receive.try_recv() {
            batch.done += 1;
            batch.running -= 1;
            let Some(d) = self.queue.drafts.get_mut(idx) else {
                continue;
            };
            match result {
                Err(msg) => {
                    batch.errors += 1;
                    d.ai_error = msg;
                }
                Ok(advice) => {
                    let showing = idx == self.queue.index;
                    let original = d.path.file_stem().unwrap_or_default().to_string_lossy();
                    if !advice.title.is_empty()
                        && d.meme.title == original
                        && (!showing || w.get_name().as_str() == original)
                    {
                        d.meme.title = advice.title.clone();
                        if showing {
                            w.set_name(advice.title.as_str().into());
                        }
                    }
                    let mut tags = if showing {
                        split_tags(&w.get_keywords())
                    } else {
                        d.meme.tags.clone()
                    };
                    for t in &advice.tags {
                        if batch.vocab.contains(t) && !tags.contains(t) {
                            tags.push(t.clone());
                        }
                    }
                    if showing {
                        w.set_keywords(tags.join("，").into());
                    }
                    d.meme.tags = tags;
                    d.ai_error.clear();
                    d.advice = Some(advice);
                }
            }
            self.draft_status(w);
            if idx == self.queue.index {
                self.suggest(w);
            }
        }
        while batch.running < batch.settings.max_concurrency.clamp(1, 8) {
            let Some(i) = batch.waiting.pop_front() else {
                break;
            };
            if !self.queue.drafts[i].include {
                batch.done += 1;
                continue;
            }
            let path = self.queue.drafts[i].path.clone();
            let cfg = batch.settings.clone();
            let vocab = batch.vocab.clone();
            let tx = batch.send.clone();
            let alive = Arc::downgrade(&batch.active);
            batch.running += 1;
            std::thread::spawn(move || {
                let result = std::panic::catch_unwind(|| {
                    cfg.key()
                        .and_then(|k| request(alive, cfg, k, Some(path), vocab))
                })
                .unwrap_or_else(|_| Err("图片识别失败".into()));
                let _ = tx.send((i, result));
            });
        }
        if batch.done == batch.total {
            w.set_auto_status("".into());
            if batch.errors > 0 {
                self.flash(
                    w,
                    &format!("{} 张识别失败，仍可手动编辑或导入", batch.errors),
                );
            }
        } else {
            let text = format!("AI {}/{} · 停止", batch.done, batch.total);
            if w.get_auto_status().as_str() != text {
                w.set_auto_status(text.into());
            }
            self.ai.batch = Some(batch);
        }
    }
}
