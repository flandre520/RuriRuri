use super::*;

use std::sync::atomic::{AtomicUsize, Ordering};
pub static DRAWS: AtomicUsize = AtomicUsize::new(0);
fn pointer(w: &Gallery, click: bool) {
    use slint::platform::{PointerEventButton, WindowEvent};
    let weak = w.as_weak();
    Timer::single_shot(Duration::from_millis(1), move || {
        let w = weak.unwrap();
        let position = slint::LogicalPosition::new(360., 200.);
        if click {
            let button = PointerEventButton::Left;
            w.window()
                .dispatch_event(WindowEvent::PointerMoved { position });
            w.window()
                .dispatch_event(WindowEvent::PointerPressed { position, button });
            w.window()
                .dispatch_event(WindowEvent::PointerReleased { position, button });
        } else {
            w.window().dispatch_event(WindowEvent::PointerScrolled {
                position,
                delta_x: 0.,
                delta_y: -1000.,
            });
        }
    });
}
use std::io::Write;
use windows_sys::Win32::System::{
    ProcessStatus::{GetProcessMemoryInfo, PROCESS_MEMORY_COUNTERS_EX2},
    Threading::GetCurrentProcess,
};

fn memory() -> (f64, f64, f64) {
    let mut m = PROCESS_MEMORY_COUNTERS_EX2::default();
    let len = std::mem::size_of_val(&m) as u32;
    let ok = unsafe { GetProcessMemoryInfo(GetCurrentProcess(), (&raw mut m).cast(), len) };
    assert_ne!(ok, 0);
    let mib = |x: usize| x as f64 / 1048576.;
    (
        mib(m.PrivateWorkingSetSize),
        mib(m.WorkingSetSize),
        mib(m.PrivateUsage),
    )
}

pub struct Suite {
    start: Instant,
    deadline: Instant,
    step: i32,
    peak: f64,
    check: bool,
    log: std::fs::File,
    fixtures: Option<tempfile::TempDir>,
}
impl Suite {
    pub fn new(check: bool) -> Self {
        let mut log =
            std::fs::File::create(if check { "check.csv" } else { "benchmark.csv" }).unwrap();
        writeln!(log,"phase,elapsed_ms,scroll_px,items,ready,tiles,loaded,gif_frames,errors,private_ws_mib,ws_mib,commit_mib,sampled_max_private_mib,width,height,scale,draws,detail,preview_ready").unwrap();
        let start = Instant::now();
        Self {
            start,
            deadline: start + Duration::from_millis(2500),
            step: 0,
            peak: 0.,
            check,
            log,
            fixtures: None,
        }
    }
    pub fn tick(&mut self, a: &mut App, w: &Gallery) {
        let (p, ws, c) = memory();
        self.peak = self.peak.max(p);
        if Instant::now() < self.deadline {
            return;
        }
        if self.check && w.get_scanning() && self.start.elapsed().as_secs() < 120 {
            self.deadline = Instant::now() + Duration::from_millis(100);
            return;
        }
        let phase = match self.step {
            0 => "start".to_string(),
            19 => "idle".into(),
            20 => "gif_grid".into(),
            21 => "preview".into(),
            22 => "return".into(),
            i => format!("scroll{i}"),
        };
        let sz = w.window().size();
        writeln!(
            self.log,
            "{phase},{},{},{},{},{},{},{},{},{p:.2},{ws:.2},{c:.2},{:.2},{},{},{},{},{},{}",
            self.start.elapsed().as_millis(),
            w.get_offset(),
            w.get_count(),
            a.visible.iter().filter(|t| t.ready).count(),
            a.visible.row_count(),
            a.decoded,
            a.gif_frames,
            a.errors,
            self.peak,
            sz.width,
            sz.height,
            w.window().scale_factor(),
            DRAWS.load(Ordering::Relaxed),
            w.get_detail(),
            a.big_ready
        )
        .unwrap();
        if self.check {
            if std::env::args().any(|arg| arg == "--snapshots") {
                match self.step {
                    11 => snapshot(w, "workshop", 1056, 590),
                    12 => snapshot(w, "single-import", 844, 590),
                    13 => snapshot(w, "multi-import", 1056, 590),
                    14 => snapshot(w, "single-duplicate", 844, 590),
                    15 => snapshot(w, "openai", 456, 572),
                    16 => snapshot(w, "vertex", 456, 572),
                    17 => snapshot(w, "tag-manager", 800, 572),
                    18 => snapshot(w, "tag-review", 800, 572),
                    19 => snapshot(w, "tag-all", 800, 572),
                    3 => snapshot(w, "imports", 1056, 590),
                    7 => snapshot(w, "qq", 896, 606),
                    9 => snapshot(w, "append", 1056, 590),
                    _ => {}
                }
            }
            // UI checks use a fresh temporary store and synthetic import files.
            match self.step {
                0 => {
                    frame::verify(w.window());
                    assert!(a.decoded > 0 && DRAWS.load(Ordering::Relaxed) > 0);
                    pointer(w, true);
                }
                1 => {
                    assert!(w.get_detail() && a.big_ready);
                    let idx = w.get_current() as usize;
                    let unique = "__slint_local_check_091812__";
                    w.set_name(unique.into());
                    w.set_tag_input("原型测试标签".into());
                    a.action(w, "append");
                    a.action(w, "save");
                    assert!(
                        !w.get_detail()
                            && a.lib.memes[idx].tags.iter().any(|t| t == "原型测试标签")
                    );
                    w.set_query(unique.into());
                    a.action(w, "filter");
                    assert_eq!(w.get_count(), 1);
                    let expected = a
                        .lib
                        .memes
                        .iter()
                        .flat_map(|m| m.tags.iter().cloned())
                        .collect::<std::collections::HashSet<_>>();
                    let tags = a.vision_vocab();
                    assert_eq!(tags.len(), expected.len());
                    assert_eq!(w.get_library_tag_count() as usize, expected.len());
                    assert!(expected == tags.into_iter().collect());
                    w.set_query("#原型测试标签".into());
                    a.action(w, "filter");
                    assert_eq!(w.get_count(), 1);
                    assert_eq!(
                        w.get_matches().row_data(0).unwrap().as_str(),
                        "原型测试标签"
                    );
                    w.set_query("".into());
                    a.select_tag(w, "原型测试标签".into());
                    assert!(w.get_query().is_empty());
                    assert_eq!(a.filter, vec!["原型测试标签"]);
                    a.action(w, "batch");
                    a.action(w, "select-all");
                    assert_eq!(w.get_picked(), 1);
                    a.action(w, "clear-selection");
                    assert!(a.picked.is_empty());
                    a.action(w, "reset");
                    a.action(w, "select-all");
                    assert_eq!(w.get_picked(), w.get_count());
                    w.set_query(unique.into());
                    a.action(w, "filter");
                    assert_eq!(w.get_picked(), 1);
                    a.action(w, "batch");
                    a.action(w, "reset");
                    a.action(w, "help");
                    assert_eq!(w.get_panel().as_str(), "help");
                    a.action(w, "escape");
                    a.item(w, idx, "star");
                    for cols in [3, 5, 4] {
                        w.set_columns(cols);
                        a.action(w, "columns");
                        assert_eq!(
                            a.layout.iter().filter(|t| t.y == 16.).count(),
                            cols as usize
                        );
                    }
                    pointer(w, false);
                }
                2 => {
                    assert_eq!(w.get_offset(), 1000.);
                    w.window().set_size(slint::LogicalSize::new(1140., 740.));
                    let tmp = tempfile::tempdir().unwrap();
                    let inputs =
                        ["蓝色.png", "茶色.png", "第三张.png"].map(|name| tmp.path().join(name));
                    for (i, p) in inputs.iter().enumerate() {
                        image::RgbaImage::from_pixel(
                            88,
                            88,
                            image::Rgba([10, 80, i as u8 * 95, 255]),
                        )
                        .save(p)
                        .unwrap();
                    }
                    a.stage(w, inputs.to_vec());
                    assert_eq!(w.get_import_count(), 3);
                    a.action(w, "close");
                    assert_eq!(w.get_import_count(), 0);
                    a.stage(w, inputs.to_vec());
                    self.fixtures = Some(tmp);
                }
                3 => {
                    assert!(a.big_ready);
                    frame::verify(w.window());
                    assert_eq!(w.get_name().as_str(), "蓝色");
                    assert!(w.get_match_info().is_empty());
                    w.set_name("导入测试".into());
                    a.action(w, "next");
                    assert_eq!(w.get_name().as_str(), "茶色");
                    a.action(w, "toggle-all");
                    assert_eq!(w.get_import_selected(), 0);
                    a.action(w, "toggle-all");
                    assert_eq!(w.get_import_selected(), 3);
                    a.action(w, "skip");
                    assert_eq!(w.get_import_selected(), 2);
                    verify_batch_recognition(a, w);
                    a.action(w, "organize");
                    w.set_organize_tags("批量测试，批量测试".into());
                    a.action(w, "apply-organize");
                    assert_eq!(a.queue.drafts[0].meme.tags, vec!["批量测试"]);
                    assert!(a.queue.drafts[1].meme.tags.is_empty());
                    a.action(w, "next");
                    assert_eq!(w.get_name().as_str(), "第三张");
                    a.action(w, "next");
                    assert_eq!(w.get_name().as_str(), "导入测试");
                    a.action(w, "save");
                    wait_save(a, w);
                    assert!(!w.get_detail());
                    assert_eq!(a.lib.memes[0].title, "导入测试");
                    assert_eq!(a.lib.memes[1].title, "第三张");
                    assert_eq!(a.lib.memes[2].title, "__slint_local_check_091812__");
                }
                4 => {
                    assert_eq!(a.errors, 0);
                    assert!(a.visible.iter().all(|c| c.ready));
                    assert!(a.file(0).unwrap().is_file());
                    a.stage(w, vec![a.file(2).unwrap(), a.file(0).unwrap()]);
                }
                5 => {
                    assert_eq!(w.get_import_selected(), 0);
                    assert!(w.get_match_info().starts_with("完全重复"));
                    a.action(w, "skip");
                    assert_eq!(w.get_import_selected(), 1);
                    a.action(w, "close");
                    a.action(w, "new");
                    w.set_category_name("UI 临时分类".into());
                    a.action(w, "cat-save");
                    assert_eq!(w.get_heading().as_str(), "UI 临时分类");
                    a.category_dialog(w, a.category as i32);
                    w.set_category_name("分类测试改名".into());
                    a.action(w, "cat-save");
                    assert_eq!(w.get_heading().as_str(), "分类测试改名");
                    a.category_dialog(w, a.category as i32);
                    a.action(w, "cat-delete");
                    assert_eq!(a.category, 0);
                    a.action(w, "batch");
                    a.item(w, 0, "open");
                    a.item(w, 1, "open");
                    a.action(w, "organize");
                    w.set_organize_choice(1);
                    w.set_organize_tags("多选测试，批量测试".into());
                    a.action(w, "apply-organize");
                    assert_eq!(a.lib.memes[1].tags, vec!["批量测试", "多选测试"]);
                    assert!(!w.get_batch());
                    a.store
                        .save_vision(vision::Config {
                            provider: "dashscope".into(),
                            url: "https://example.invalid/v1".into(),
                            model: "test-vision".into(),
                            auto_analyze: true,
                            max_tags: 5,
                            max_concurrency: 1,
                            ..Default::default()
                        })
                        .unwrap();
                    a.action(w, "settings");
                    assert_eq!(w.get_provider(), 1);
                    assert!(w.get_ai_auto());
                    assert!(w.get_ai_enabled());
                    assert_eq!(w.get_limit_tags(), 5);
                    assert_eq!(w.get_limit_jobs(), 1);
                    assert_eq!(w.get_ai_model().as_str(), "test-vision");
                    assert_eq!(w.get_ai_url().as_str(), "https://example.invalid/v1");
                    assert!(w.get_ai_required());
                    assert!(!w.get_ai_stored());
                    w.set_ai_key("dummy-test".into());
                }
                6 => {
                    assert_eq!(w.get_panel().as_str(), "settings");
                    a.action(w, "save-ai");
                    assert!(w.get_ai_key().is_empty());
                    assert_eq!(a.store.vision().model, "test-vision");
                    assert!(a.store.vision().automatic());
                    assert_eq!(a.store.vision().max_concurrency, 1);
                    a.action(w, "settings");
                    assert!(w.get_ai_stored());
                    assert!(w.get_ai_key().is_empty());
                    a.action(w, "dismiss");
                    a.item(w, 0, "open");
                    a.action(w, "recognize");
                    assert_eq!(w.get_panel().as_str(), "confirm-ai");
                    a.action(w, "dismiss");
                    a.action(w, "close");
                    a.store.save_vision(vision::Config::default()).unwrap();
                    w.set_automatic(false);
                    verify_trash(a, w);
                    let tmp = self.fixtures.as_ref().unwrap();
                    let path = tmp.path().join("CustomFace.db");
                    {
                        let mut db = cfb::create(&path).unwrap();
                        for i in 0..62 {
                            let mut encoded = std::io::Cursor::new(Vec::new());
                            let format = if i == 61 {
                                image::ImageFormat::Gif
                            } else {
                                image::ImageFormat::Png
                            };
                            image::RgbaImage::from_pixel(16, 18, image::Rgba([i, 40, 90, 255]))
                                .write_to(&mut encoded, format)
                                .unwrap();
                            let ext = if i == 61 { "gif" } else { "png" };
                            db.create_stream(format!("/f{i:02}.{ext}"))
                                .unwrap()
                                .write_all(encoded.get_ref())
                                .unwrap();
                        }
                    }
                    a.action(w, "source");
                    assert_eq!(w.get_panel().as_str(), "source");
                    a.stage(w, vec![path]);
                }
                7 => {
                    assert_eq!(w.get_panel().as_str(), "qq");
                    assert_eq!(w.get_qq_pages(), 2);
                    assert_eq!(w.get_qq_rows().row_count(), 60);
                    assert!(w.get_qq_rows().row_data(0).unwrap().photo.size().width > 0);
                    a.qq_action(w, "page", 0);
                    assert_eq!(w.get_qq_selected(), 60);
                    a.qq_action(w, "clear", 0);
                    a.qq_action(w, "select", 0);
                    a.qq_action(w, "next", 0);
                    assert_eq!(w.get_qq_rows().row_count(), 2);
                    a.qq_action(w, "page", 0);
                    assert_eq!(w.get_qq_selected(), 3);
                    a.qq_action(w, "filter", 1);
                    assert_eq!(w.get_qq_rows().row_count(), 1);
                    assert!(w.get_qq_rows().row_data(0).unwrap().checked);
                    a.qq_action(w, "stage", 0);
                }
                8 => {
                    assert_eq!(w.get_import_count(), 3);
                    assert!(!w.get_scanning());
                    assert!(w.get_detail());
                    assert!(a.queue.temp.as_ref().unwrap().path().is_dir());
                    assert_eq!(w.get_draft_rows().row_count(), 3);
                    assert!(w.get_draft_rows().row_data(0).unwrap().photo.size().width > 0);
                    w.set_name("QQ手改名称".into());
                    a.draft_click(w, 1, "goto");
                    a.draft_click(w, 0, "toggle");
                    let tmp = self.fixtures.as_ref().unwrap();
                    let paths = (0..6)
                        .map(|i| {
                            let p = tmp.path().join(format!("新增{i}.png"));
                            image::RgbaImage::from_pixel(28, 28, image::Rgba([14, 50, i, 255]))
                                .save(&p)
                                .unwrap();
                            p
                        })
                        .collect();
                    a.stage(w, paths);
                    assert_eq!(w.get_import_count(), 9);
                    a.draft_click(w, 8, "goto");
                    assert_eq!(w.get_draft_rows().row_count(), 2);
                    a.draft_click(w, 7, "remove");
                    assert_eq!(w.get_import_index(), 7);
                }
                9 => {
                    assert!(!w.get_scanning());
                    assert_eq!(w.get_import_count(), 8);
                    a.draft_click(w, 0, "goto");
                    assert_eq!(w.get_name().as_str(), "QQ手改名称");
                    assert!(!w.get_include());
                    let temp = a.queue.temp.as_ref().unwrap().path().to_owned();
                    let first = std::fs::read(&a.queue.drafts[1].path).unwrap();
                    a.action(w, "save");
                    wait_save(a, w);
                    assert_eq!(w.get_import_count(), 0);
                    assert!(!temp.exists());
                    assert_eq!(first, std::fs::read(a.file(0).unwrap()).unwrap());
                    a.action(w, "source");
                    assert!(w.get_has_qq_path());
                    a.qq_action(w, "last", 0);
                }
                10 => {
                    assert_eq!(w.get_qq_rows().row_count(), 60);
                    a.action(w, "escape");
                    assert_eq!(w.get_qq_rows().row_count(), 0);
                    assert!(w.get_panel().is_empty());
                    a.action(w, "compose");
                    assert!(w.get_creating());
                    a.select_template(w, 1);
                    w.set_tone(3);
                    w.set_caption("写完了，下班！".into());
                }
                11 => {
                    assert_eq!(w.get_art_index(), 1);
                    a.action(w, "save");
                    assert!(!w.get_detail());
                    assert_eq!(a.lib.memes[0].art(), 1);
                    assert!(a.lib.memes[0].image_file.is_none());
                    a.item(w, 0, "open");
                    assert_eq!(w.get_caption().as_str(), "写完了，下班！");
                    a.select_template(w, 4);
                    w.set_art_motion(false);
                    a.action(w, "save");
                    assert_eq!(a.lib.memes[0].art(), 4);
                    assert_eq!(a.lib.memes[0].kind, "png");
                    let path = self
                        .fixtures
                        .as_ref()
                        .unwrap()
                        .path()
                        .join("今天也要开心.png");
                    std::fs::write(&path, include_bytes!("../assets/icon.png")).unwrap();
                    a.stage(w, vec![path]);
                    w.set_tag_input("偷笑，卖萌，搞怪，可爱，动漫角色".into());
                    a.action(w, "append");
                }
                12 => {
                    assert_eq!(w.get_import_count(), 1);
                    assert!(a.big_ready && w.get_tag_chips().row_count() == 5);
                    assert!(!w.get_info().contains("使用"));
                    a.stage(w, vec![a.file(1).unwrap(), a.file(2).unwrap()]);
                    a.draft_click(w, 0, "goto");
                }
                13 => {
                    assert_eq!(w.get_import_count(), 3);
                    assert_eq!(w.get_tag_chips().row_count(), 5);
                    a.draft_click(w, 2, "remove");
                    a.draft_click(w, 0, "remove");
                }
                14 => {
                    assert_eq!(w.get_import_count(), 1);
                    assert!(!w.get_include());
                    a.action(w, "skip");
                    assert_eq!(w.get_import_selected(), 1);
                    a.action(w, "close");
                    a.action(w, "settings");
                    w.set_provider(4);
                    a.action(w, "select-provider");
                    assert_eq!(w.get_ai_url().as_str(), "https://api.openai.com/v1");
                    assert!(w.get_ai_required() && !w.get_ai_auto());
                }
                15 => {
                    w.set_ai_key("fixture-openai".into());
                    a.action(w, "save-ai");
                    a.action(w, "settings");
                    assert!(w.get_ai_stored() && w.get_ai_key().is_empty());
                    w.set_provider(5);
                    a.action(w, "select-provider");
                    assert!(!w.get_ai_stored() && w.get_ai_key().is_empty());
                    let path = self.fixtures.as_ref().unwrap().path().join("fixture.json");
                    std::fs::write(&path, r#"{"type":"authorized_user","client_id":"fake","client_secret":"fixture-secret","refresh_token":"fixture-refresh","quota_project_id":"demo-gallery"}"#).unwrap();
                    a.ai.apply_google(w, a.store.vision(), vertex::read(&path).unwrap());
                    assert_eq!(w.get_vertex_project().as_str(), "demo-gallery");
                    assert!(w.get_google_ready());
                }
                16 => {
                    w.set_ai_model("gemini-demo".into());
                    a.action(w, "save-ai");
                    assert!(!w.get_google_ready());
                    let cfg = a.store.vision();
                    assert_eq!(cfg.model, "google/gemini-demo");
                    assert!(cfg.key().unwrap().contains("fixture-refresh"));
                    assert!(!serde_json::to_string(cfg).unwrap().contains("fixture-"));
                    a.action(w, "settings");
                    assert!(w.get_ai_stored());
                    w.set_clear_key(true);
                    a.action(w, "save-ai");
                    assert!(a.store.vision().key().unwrap().is_empty());
                    a.action(w, "settings");
                    w.set_provider(4);
                    a.action(w, "select-provider");
                    assert!(w.get_ai_stored() && w.get_ai_key().is_empty());
                    a.action(w, "dismiss");
                    // In an isolated store, exercise a real suspected pair if available.
                    let (short, full) = if a.frequency.iter().any(|(t, _)| t == "情绪表")
                        && a.frequency.iter().any(|(t, n)| t == "情绪表达" && *n > 100)
                    {
                        ("情绪表", "情绪表达")
                    } else {
                        a.store
                            .organize(&mut a.lib, &HashSet::from([0]), None, &["临时测".into()])
                            .unwrap();
                        a.store
                            .organize(
                                &mut a.lib,
                                &HashSet::from([0, 1, 2]),
                                None,
                                &["临时测试".into()],
                            )
                            .unwrap();
                        a.counts(w);
                        ("临时测", "临时测试")
                    };
                    a.select_tag(w, short.into());
                    a.manage_tags(w, "open", "");
                    w.set_similar_only(true);
                    a.manage_tags(w, "filter", "");
                    a.manage_tags(w, "toggle", short);
                    assert_eq!(w.get_manager_target().as_str(), full);
                }
                17 => {
                    let before = w.get_count();
                    a.manage_tags(w, "preview", "");
                    assert!(w.get_tag_confirm());
                    assert_eq!(w.get_review_amount(), before);
                    a.action(w, "escape");
                    assert!(!w.get_tag_confirm());
                    assert_eq!(w.get_count(), before);
                    a.manage_tags(w, "preview", "");
                }
                18 => {
                    let source = w.get_review_sources().row_data(0).unwrap().to_string();
                    let dest = w.get_review_target().to_string();
                    a.manage_tags(w, "apply", "");
                    assert_eq!(a.filter, vec![dest]);
                    assert!(!a.vision_vocab().contains(&source));
                    assert!(w.get_can_undo_tags());
                    a.manage_tags(w, "undo", "");
                    assert_eq!(a.filter, vec![source.clone()]);
                    assert!(a.vision_vocab().contains(&source));
                    w.set_similar_only(false);
                    w.set_manager_sort(1);
                    a.manage_tags(w, "filter", "");
                    let rows = w.get_managed_tags();
                    assert!(
                        rows.row_data(0).unwrap().amount
                            <= rows.row_data(rows.row_count() - 1).unwrap().amount
                    );
                    w.set_manager_sort(0);
                    a.manage_tags(w, "filter", "");
                }
                _ => {
                    let source = a.filter[0].clone();
                    w.set_manager_mode(1);
                    a.manage_tags(w, "toggle", &source);
                    let renamed = "__独立标签测试__";
                    w.set_manager_target(renamed.into());
                    a.manage_tags(w, "preview", "");
                    a.manage_tags(w, "apply", "");
                    assert_eq!(a.filter, vec![renamed]);
                    w.set_manager_mode(2);
                    a.manage_tags(w, "toggle", renamed);
                    w.set_manager_query("自制".into());
                    a.manage_tags(w, "filter", "");
                    assert_eq!(w.get_chosen_tags().row_count(), 1);
                    a.manage_tags(w, "toggle", "自制");
                    a.manage_tags(w, "preview", "");
                    assert_eq!(w.get_review_sources().row_count(), 2);
                    a.manage_tags(w, "apply", "");
                    assert!(
                        !a.vision_vocab().contains(&renamed.to_string()) && a.filter.is_empty()
                    );
                    a.manage_tags(w, "undo", "");
                    assert_eq!(a.filter, vec![renamed]);
                    a.action(w, "escape");
                    assert!(w.get_panel().is_empty());
                    // Exercise the dialog without contacting GitHub or installing anything.
                    w.set_panel("updates".into());
                    w.set_update_state("available".into());
                    w.set_update_version("v0.4.0".into());
                    w.set_update_message(update::summary(21_040_640).into());
                    assert!(w.get_check_on_start());
                    a.action(w, "toggle-update");
                    assert!(!a.store.check_on_start());
                    a.action(w, "toggle-update");
                    if std::env::args().any(|arg| arg == "--snapshots") {
                        snapshot(w, "update", 432, 280);
                    }
                    w.set_update_state("installing".into());
                    a.action(w, "escape");
                    assert_eq!(w.get_panel(), "updates");
                    w.set_update_state("downloading".into());
                    a.action(w, "escape");
                    assert!(w.get_panel().is_empty());
                    slint::quit_event_loop().unwrap();
                }
            }
            self.deadline = Instant::now() + Duration::from_millis(900);
        } else {
            let pause = match self.step {
                0..=17 => {
                    pointer(w, false);
                    740
                }
                18 => 2500,
                19 => {
                    w.set_format(1);
                    a.layout(w, true);
                    2500
                }
                20 => {
                    if let Some(t) = a.layout.first() {
                        a.item(w, t.idx, "open");
                    }
                    2500
                }
                21 => {
                    a.close(w);
                    a.action(w, "reset");
                    2500
                }
                _ => {
                    slint::quit_event_loop().unwrap();
                    0
                }
            };
            self.deadline = Instant::now() + Duration::from_millis(pause);
        }
        self.step += 1;
    }
}

// Only synthetic drafts and a loopback service are used here.
fn verify_batch_recognition(a: &mut App, w: &Gallery) {
    use std::{
        io::{BufRead, BufReader, Read},
        net::TcpListener,
    };
    let server = TcpListener::bind("127.0.0.1:0").unwrap();
    let url = format!("http://{}/v1", server.local_addr().unwrap());
    let mock = std::thread::spawn(move || {
        for success in [true, false] {
            let (mut stream, _) = server.accept().unwrap();
            let mut r = BufReader::new(&mut stream);
            let mut n = 0;
            loop {
                let mut line = String::new();
                assert!(r.read_line(&mut line).unwrap() > 0);
                if line.trim().is_empty() {
                    break;
                }
                if let Some(len) = line.to_lowercase().strip_prefix("content-length:") {
                    n = len.trim().parse().unwrap();
                }
            }
            let mut body = vec![0; n];
            r.read_exact(&mut body).unwrap();
            let json: serde_json::Value = serde_json::from_slice(&body).unwrap();
            assert!(
                json["messages"][0]["content"]
                    .as_str()
                    .unwrap()
                    .contains("原型测试标签")
            );
            let reply = if success {
                r#"{"title":"模型建议名称","tags":["测试新词"]}"#
            } else {
                "invalid"
            };
            let data = serde_json::json!({"choices":[{"message":{"content":reply}}]}).to_string();
            write!(stream,"HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",data.len(),data).unwrap();
        }
    });
    a.store
        .save_vision(vision::Config {
            model: "batch-mock".into(),
            url,
            max_concurrency: 1,
            ..Default::default()
        })
        .unwrap();
    assert!(!a.store.vision().automatic());
    a.action(w, "batch-ai");
    assert_eq!(w.get_panel().as_str(), "confirm-batch");
    assert_eq!(w.get_pending_count(), 2);
    a.action(w, "dismiss");
    assert!(w.get_auto_status().is_empty());
    a.action(w, "batch-ai");
    a.action(w, "run-batch-ai");
    let timeout = Instant::now() + Duration::from_secs(4);
    while !w.get_auto_status().is_empty() {
        assert!(Instant::now() < timeout);
        std::thread::sleep(Duration::from_millis(5));
        a.poll_batch(w);
    }
    let drafts = &a.queue.drafts;
    assert!(drafts[0].advice.is_some());
    assert_eq!(drafts[0].meme.title, "导入测试");
    assert!(drafts[1].advice.is_none() && drafts[1].ai_error.is_empty());
    assert!(!drafts[2].ai_error.is_empty());
    a.action(w, "batch-ai");
    assert_eq!(w.get_pending_count(), 1);
    a.action(w, "dismiss");
    mock.join().unwrap();
}

fn verify_trash(a: &mut App, w: &Gallery) {
    let n = w.get_total();
    let dir = a.lib.categories.iter().position(|c| c.id == TRASH).unwrap();
    a.item(w, 2, "open");
    a.action(w, "remove-memes");
    assert_eq!(w.get_panel().as_str(), "remove-memes");
    a.action(w, "escape");
    assert!(w.get_detail() && !a.lib.memes[2].trashed);
    a.action(w, "remove-memes");
    a.action(w, "remove-memes");
    assert!(!w.get_detail() && a.lib.memes[2].trashed);
    assert!(!a.vision_vocab().contains(&"原型测试标签".to_string()));
    a.action(w, "batch");
    a.item(w, 0, "open");
    a.item(w, 1, "open");
    a.action(w, "remove-memes");
    a.action(w, "remove-memes");
    assert_eq!(w.get_total(), n - 3);
    assert_eq!(w.get_count(), n - 3);
    a.category = dir;
    a.nav(w);
    a.layout(w, true);
    assert!(w.get_in_trash());
    assert_eq!(w.get_count(), 3);
    a.item(w, 0, "open");
    a.action(w, "restore-memes");
    assert_eq!(w.get_count(), 2);
    a.action(w, "batch");
    a.action(w, "select-all");
    a.action(w, "restore-memes");
    assert_eq!(w.get_count(), 0);
    assert_eq!(w.get_total(), n);
    a.action(w, "reset");
    assert_eq!(w.get_count(), n);
    assert!(a.vision_vocab().contains(&"原型测试标签".to_string()));
}

fn snapshot(w: &Gallery, name: &str, width: u32, height: u32) {
    std::fs::create_dir_all("results").expect("create snapshot directory");
    let pixels = w.window().take_snapshot().unwrap();
    let size = w.window().scale_factor();
    let width = (width as f32 * size) as u32;
    let height = (height as f32 * size) as u32;
    let frame =
        image::RgbaImage::from_raw(pixels.width(), pixels.height(), pixels.as_bytes().to_vec())
            .unwrap();
    image::imageops::crop_imm(
        &frame,
        (pixels.width() - width) / 2,
        (pixels.height() - height) / 2,
        width,
        height,
    )
    .to_image()
    .save(format!("results/check-{name}.png"))
    .unwrap();
}

fn wait_save(a: &mut App, w: &Gallery) {
    assert_eq!(w.get_panel().as_str(), "saving");
    a.action(w, "escape");
    let deadline = Instant::now() + Duration::from_secs(4);
    while a.queue.saving.is_some() {
        assert!(Instant::now() < deadline);
        std::thread::sleep(Duration::from_millis(5));
        a.poll_save(w);
    }
}
