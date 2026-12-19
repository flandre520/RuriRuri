use super::*;

#[derive(Default)]
pub struct Manager {
    chosen: Vec<String>,
    similar: HashMap<String, (String, i32)>,
    pending: Option<Plan>,
    undo: Option<(store::TagUndo, Vec<String>)>,
}

fn normalized(name: &str) -> String {
    name.chars()
        .filter(|c| !c.is_whitespace() && !matches!(c, '#' | '\u{200b}'..='\u{200d}' | '\u{feff}'))
        .map(|c| match c {
            '！'..='～' => char::from_u32(c as u32 - 0xfee0).unwrap(),
            _ => c,
        })
        .flat_map(char::to_lowercase)
        .collect()
}

// The input is ordered by descending usage, then by name. Generate possible
// fragments from the common terms instead of comparing every pair of labels.
fn suggestions(freq: &[(String, i32)]) -> HashMap<String, (String, i32)> {
    let mut exact = HashMap::new();
    let mut partial = HashMap::new();
    for (label, n) in freq {
        let key = normalized(label);
        if key.is_empty() {
            continue;
        }
        exact.entry(key.clone()).or_insert((label, *n));
        let len = key.chars().count();
        if len > 32 {
            continue;
        }
        for (i, (offset, _)) in key.char_indices().enumerate().skip(1) {
            partial
                .entry(key[..offset].to_owned())
                .or_insert((label, *n));
            if len - i >= 2 && i <= 2 {
                partial
                    .entry(key[offset..].to_owned())
                    .or_insert((label, *n));
            }
        }
    }
    freq.iter()
        .filter_map(|(source, n)| {
            let key = normalized(source);
            let &(target, count) = exact.get(&key).filter(|(t, _)| *t != source).or_else(|| {
                let ratio = if key.chars().count() == 1 { 4 } else { 2 };
                partial
                    .get(&key)
                    .filter(|(_, count)| *count >= n.saturating_mul(ratio))
            })?;
            Some((source.clone(), (target.clone(), count)))
        })
        .collect()
}

struct Plan {
    sources: HashSet<String>,
    target: Option<String>,
    changes: Vec<(usize, Vec<String>)>,
    overlaps: usize,
}
impl Plan {
    fn new(lib: &Library, chosen: &[String], mode: i32, input: &str) -> Result<Self, &'static str> {
        if chosen.is_empty() {
            return Err("请先选择要整理的标签");
        }
        if mode == 1 && chosen.len() != 1 {
            return Err("重命名时请只选一个标签");
        }
        let target = match mode {
            0 | 1 => {
                let name = input.trim().trim_matches('#').trim();
                if name.is_empty()
                    || name.contains([',', '，', '、', ';', '；'])
                    || name.chars().any(char::is_control)
                {
                    return Err("请填写一个有效的标签名称");
                }
                let exists = lib
                    .memes
                    .iter()
                    .any(|m| !m.trashed && m.tags.iter().any(|s| s == name));
                if mode == 0 && !exists {
                    return Err("请选择已有标签作为合并目标");
                }
                if mode == 1 && exists {
                    return Err("该标签已经存在，可改用合并");
                }
                Some(name.to_owned())
            }
            2 => None,
            _ => return Err("请选择操作"),
        };
        let mut sources = chosen.iter().cloned().collect::<HashSet<_>>();
        if let Some(t) = &target {
            sources.remove(t);
        }
        if sources.is_empty() {
            return Err("请选择要合并到目标的其他标签");
        }
        let mut plan = Self {
            sources,
            target,
            changes: vec![],
            overlaps: 0,
        };
        for (i, m) in lib.memes.iter().enumerate() {
            if m.trashed || !m.tags.iter().any(|t| plan.sources.contains(t)) {
                continue;
            }
            if plan.target.as_ref().is_some_and(|t| m.tags.contains(t)) {
                plan.overlaps += 1;
            }
            plan.changes.push((i, plan.rewrite(&m.tags)));
        }
        if plan.changes.is_empty() {
            return Err("没有需要更新的表情");
        }
        Ok(plan)
    }
    fn rewrite(&self, old: &[String]) -> Vec<String> {
        let mut next = Vec::with_capacity(old.len());
        for tag in old {
            let t = if self.sources.contains(tag) {
                let Some(target) = &self.target else { continue };
                target
            } else {
                tag
            };
            if !next.contains(t) {
                next.push(t.clone());
            }
        }
        next
    }
}

impl Manager {
    fn list(&self, w: &Gallery, freq: &[(String, i32)]) {
        let q = normalized(&w.get_manager_query());
        let mut rows = Vec::new();
        for (name, count) in freq {
            let alt = self.similar.get(name);
            if w.get_similar_only() && alt.is_none() {
                continue;
            }
            if !normalized(name).contains(&q)
                && !(w.get_similar_only() && alt.is_some_and(|(s, _)| normalized(s).contains(&q)))
            {
                continue;
            }
            rows.push(ManagedTag {
                label: name.as_str().into(),
                amount: *count,
                selected: self.chosen.contains(name),
                related: alt.map(|(s, _)| s.as_str()).unwrap_or_default().into(),
                related_count: alt.map_or(0, |(_, n)| *n),
            });
        }
        match w.get_manager_sort() {
            1 => rows.sort_by_key(|t| t.amount),
            2 => rows.sort_by(|a, b| a.label.as_str().cmp(b.label.as_str())),
            _ => {}
        }
        w.set_managed_tags(ModelRc::new(VecModel::from(rows)));
        w.set_similar_count(self.similar.len() as i32);
        w.set_chosen_tags(strings(self.chosen.iter().map(String::as_str)));
    }
    fn targets(&self, w: &Gallery, freq: &[(String, i32)]) {
        let q = normalized(&w.get_manager_target());
        let mut candidates = vec![];
        let mut offer = |s: &String| {
            if candidates.len() < 4
                && (self.chosen.len() != 1 || self.chosen[0] != *s)
                && normalized(s).contains(&q)
                && !candidates.contains(s)
            {
                candidates.push(s.clone());
            }
        };
        for source in &self.chosen {
            if let Some((target, _)) = self.similar.get(source) {
                offer(target);
            }
        }
        for source in &self.chosen {
            offer(source);
        }
        for (t, _) in freq {
            offer(t);
        }
        w.set_target_options(strings(candidates.into_iter()));
    }
    fn reset_selection(&mut self, w: &Gallery) {
        self.chosen.clear();
        self.pending = None;
        w.set_manager_target("".into());
        w.set_tag_confirm(false);
    }
}

impl App {
    pub fn manage_tags(&mut self, w: &Gallery, op: &str, value: &str) {
        if op == "open" {
            if !w.get_panel().is_empty() || w.get_detail() || w.get_zoom() {
                return;
            }
            self.tag_manager = Manager::default();
            w.set_panel("tag-manager".into());
            w.set_manager_query("".into());
            w.set_manager_sort(0);
            w.set_manager_mode(0);
            w.set_similar_only(false);
            self.tag_manager.reset_selection(w);
            self.tag_manager.similar = suggestions(&self.frequency);
        } else if w.get_panel() != "tag-manager" {
            return;
        }
        w.set_manager_note("".into());
        if self.tag_manager.pending.is_some() && !matches!(op, "back" | "apply") {
            return;
        }
        match op {
            "open" | "filter" => {}
            "back" => {
                if self.tag_manager.pending.take().is_some() {
                    w.set_tag_confirm(false);
                } else {
                    self.tag_manager = Manager::default();
                    w.set_managed_tags(Default::default());
                    w.set_chosen_tags(Default::default());
                    w.set_target_options(Default::default());
                    w.set_panel("".into());
                }
                return;
            }
            "toggle" => {
                if !self.frequency.iter().any(|(t, _)| t == value) {
                    return;
                }
                let m = &mut self.tag_manager;
                if w.get_manager_mode() == 1 && !m.chosen.iter().any(|s| s == value) {
                    m.chosen.clear();
                }
                toggle(&mut m.chosen, value.to_string());
                if w.get_manager_mode() == 1 {
                    w.set_manager_target(m.chosen.first().cloned().unwrap_or_default().into());
                } else if w.get_manager_mode() == 0 && w.get_similar_only() {
                    let suggested = m.chosen.first().and_then(|s| m.similar.get(s));
                    let same = suggested
                        .filter(|item| m.chosen.iter().all(|s| m.similar.get(s) == Some(*item)));
                    w.set_manager_target(same.map(|(s, _)| s.as_str()).unwrap_or_default().into());
                } else if m.chosen.is_empty() {
                    w.set_manager_target("".into());
                }
            }
            "mode" => {
                let m = &mut self.tag_manager;
                let first = m.chosen.first();
                let target = match w.get_manager_mode() {
                    1 if m.chosen.len() == 1 => first,
                    0 if m.chosen.len() == 1 => first.and_then(|s| m.similar.get(s)).map(|p| &p.0),
                    _ => None,
                };
                w.set_manager_target(target.cloned().unwrap_or_default().into());
            }
            "target" => {
                self.tag_manager.targets(w, &self.frequency);
                return;
            }
            "clear" => self.tag_manager.reset_selection(w),
            "preview" => {
                match Plan::new(
                    &self.lib,
                    &self.tag_manager.chosen,
                    w.get_manager_mode(),
                    &w.get_manager_target(),
                ) {
                    Ok(plan) => {
                        let mut names = self
                            .tag_manager
                            .chosen
                            .iter()
                            .filter(|s| plan.sources.contains(*s))
                            .cloned()
                            .collect::<Vec<_>>();
                        names.sort();
                        w.set_review_sources(strings(names.into_iter()));
                        w.set_review_target(plan.target.clone().unwrap_or_default().into());
                        w.set_review_amount(plan.changes.len() as i32);
                        w.set_review_overlap(plan.overlaps as i32);
                        self.tag_manager.pending = Some(plan);
                        w.set_tag_confirm(true);
                    }
                    Err(e) => w.set_manager_note(e.into()),
                }
                return;
            }
            "apply" => {
                let Some(mut plan) = self.tag_manager.pending.take() else {
                    return;
                };
                let n = plan.changes.len();
                let updates = std::mem::take(&mut plan.changes);
                w.set_tag_confirm(false);
                match self.store.update_tags(&mut self.lib, updates) {
                    Ok(undo) => {
                        self.tag_manager.undo = Some((undo, self.filter.clone()));
                        self.filter = plan.rewrite(&self.filter);
                        self.refresh_managed_tags(w);
                        w.set_manager_note(format!("已更新 {n} 张表情").into());
                    }
                    Err(_) => {
                        w.set_manager_note("保存失败，原标签未改变".into());
                        return;
                    }
                }
            }
            "undo" => {
                let Some((undo, filter)) = &self.tag_manager.undo else {
                    return;
                };
                if self.store.undo_tags(&mut self.lib, undo).is_err() {
                    w.set_manager_note("撤销失败，请检查写入权限".into());
                    return;
                }
                self.filter = filter.clone();
                self.tag_manager.undo = None;
                self.refresh_managed_tags(w);
                w.set_manager_note("已撤销上次操作".into());
            }
            _ => return,
        }
        w.set_can_undo_tags(self.tag_manager.undo.is_some());
        self.tag_manager.list(w, &self.frequency);
        self.tag_manager.targets(w, &self.frequency);
    }
    fn refresh_managed_tags(&mut self, w: &Gallery) {
        self.counts(w);
        self.search_tags(w);
        self.layout(w, true);
        self.tag_manager.reset_selection(w);
        self.tag_manager.similar = suggestions(&self.frequency);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn lib() -> Library {
        let memes = [
            vec!["日", "其他", "日常", "每日"],
            vec!["每日", "其他"],
            vec!["日常"],
            vec!["日"],
        ]
        .into_iter()
        .enumerate()
        .map(|(i, keys)| Meme {
            id: format!("test-{i}"),
            title: "原名".to_owned(),
            category: "work".to_owned(),
            tags: keys.into_iter().map(String::from).collect(),
            ..Default::default()
        })
        .collect();
        Library {
            memes,
            categories: vec![],
            recent_ids: vec![],
        }
    }
    #[test]
    fn similar_names_are_suggestions_only() {
        let ranked = [
            ("日常", 800),
            ("情绪表达", 450),
            ("小动物", 80),
            ("OpenAI", 55),
            ("情绪崩溃", 37),
            ("周五", 22),
            ("情绪表", 10),
            ("崩溃", 8),
            ("小动", 8),
            ("日", 5),
            ("周一", 5),
            ("ｏｐｅｎ ＡＩ", 3),
        ]
        .map(|(s, n)| (s.to_string(), n));
        let pairs = suggestions(&ranked);
        for (a, b) in [
            ("日", "日常"),
            ("小动", "小动物"),
            ("情绪表", "情绪表达"),
            ("崩溃", "情绪崩溃"),
            ("ｏｐｅｎ ＡＩ", "OpenAI"),
        ] {
            assert_eq!(pairs[a].0, b);
        }
        assert_eq!(pairs.len(), 5);
    }
    #[test]
    fn merge_counts_distinct_changes_and_preserves_trash() {
        let mut lib = lib();
        lib.memes[3].trashed = true;
        let sources = ["日".to_string(), "每日".into(), "日常".into()];
        let plan = Plan::new(&lib, &sources, 0, " #日常 ").unwrap();
        assert_eq!(plan.overlaps, 1);
        assert_eq!(plan.changes.len(), 2);
        assert_eq!(plan.changes[0].1, ["日常", "其他"]);
        assert_eq!(plan.changes[1].1, ["日常", "其他"]);
        assert_eq!(lib.memes[0].tags.len(), 4);
        let mut store = Store::open(None, &mut lib).unwrap();
        store.update_tags(&mut lib, plan.changes).unwrap();
        assert_eq!(lib.memes[3].tags, ["日"]);
        assert_eq!(lib.memes[2].tags, ["日常"]);
        assert_eq!(lib.memes[0].title, "原名");
    }
    #[test]
    fn rejects_invalid_and_ambiguous_changes() {
        let lib = lib();
        let src = &["日".into()];
        for bad in ["", "##", "a,b", "a；b", "a、b", "日常", "日"] {
            assert!(Plan::new(&lib, src, 1, bad).is_err());
        }
        assert!(Plan::new(&lib, &[], 2, "").is_err());
        assert!(Plan::new(&lib, src, 0, "日").is_err());
        assert!(Plan::new(&lib, src, 0, "新标签").is_err());
        assert!(Plan::new(&lib, &["日".into(), "每日".into()], 1, "新标签").is_err());
    }
    #[test]
    fn reload_and_undo_preserve_original_fields_and_later_changes() {
        let dir = tempfile::tempdir().unwrap();
        let root = Some(dir.path().to_owned());
        let mut gallery = lib();
        let mut store = Store::open(root.clone(), &mut gallery).unwrap();
        let rename = Plan::new(&gallery, &["日".into()], 1, "工作").unwrap();
        store.update_tags(&mut gallery, rename.changes).unwrap();
        let delete = Plan::new(&gallery, &["工作".into(), "其他".into()], 2, "").unwrap();
        let undo = store.update_tags(&mut gallery, delete.changes).unwrap();
        assert_eq!(gallery.memes[0].tags, ["日常", "每日"]);
        assert!(gallery.memes[3].tags.is_empty());
        store.undo_tags(&mut gallery, &undo).unwrap();
        drop(store);
        let mut gallery = lib();
        gallery.memes[0].title = "新版名称".into();
        gallery.memes[1].tags = vec!["新来源".into()];
        let mut store = Store::open(root.clone(), &mut gallery).unwrap();
        assert_eq!(gallery.memes[0].title, "新版名称");
        assert_eq!(gallery.memes[0].tags, ["工作", "其他", "日常", "每日"]);
        assert_eq!(gallery.memes[1].tags, ["新来源"]);
        store
            .organize(&mut gallery, &HashSet::from([0]), None, &["追加".into()])
            .unwrap();
        let edit = Fields {
            title: "编辑".into(),
            tags: vec!["编辑后".into()],
            caption: "".into(),
            category: "work".into(),
        };
        store
            .change(
                &mut gallery,
                &[3],
                Changes {
                    fields: Some(edit),
                    ..Default::default()
                },
            )
            .unwrap();
        drop(store);
        let mut gallery = lib();
        let _ = Store::open(root, &mut gallery).unwrap();
        assert_eq!(
            gallery.memes[0].tags,
            ["工作", "其他", "日常", "每日", "追加"]
        );
        assert_eq!(gallery.memes[3].tags, ["编辑后"]);
    }
    #[test]
    fn failed_write_keeps_all_original_tags() {
        let dir = tempfile::tempdir().unwrap();
        let mut gallery = lib();
        let mut store = Store::open(Some(dir.path().to_owned()), &mut gallery).unwrap();
        std::fs::create_dir(dir.path().join("local.json.tmp")).unwrap();
        let plan = Plan::new(&gallery, &["日".into(), "每日".into()], 2, "").unwrap();
        assert!(store.update_tags(&mut gallery, plan.changes).is_err());
        assert_eq!(gallery.memes[0].tags, ["日", "其他", "日常", "每日"]);
        assert_eq!(gallery.memes[1].tags, ["每日", "其他"]);
    }
}
