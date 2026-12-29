use super::*;
use std::{
    fs::{self, File},
    io::{self, Write},
};

#[derive(Clone, Default, serde::Serialize, Deserialize)]
#[serde(default)]
struct Local {
    skip_update_check: bool,
    added: Vec<Category>,
    names: HashMap<String, String>,
    removed: HashSet<String>,
    trashed: HashSet<String>,
    qq_path: Option<PathBuf>,
    vision: crate::vision::Config,
    imports: Vec<Meme>,
    edits: HashMap<String, Changes>,
    tag_edits: HashMap<String, Vec<String>>,
    recent: Vec<String>,
}
#[derive(Clone, Default, serde::Serialize, Deserialize)]
pub struct Changes {
    pub style: Option<workshop::Style>,
    pub fields: Option<Fields>,
    pub favorite: Option<bool>,
    pub uses: i32,
}
#[derive(Clone, serde::Serialize, Deserialize)]
pub struct Fields {
    pub title: String,
    pub caption: String,
    pub tags: Vec<String>,
    pub category: String,
}
impl Fields {
    pub fn organize(&mut self, category: Option<&str>, tags: &[String]) {
        if let Some(id) = category {
            self.category = id.to_owned();
        }
        for tag in tags {
            if !self.tags.contains(tag) {
                self.tags.push(tag.clone());
            }
        }
    }
    pub fn apply(&self, m: &mut Meme) {
        m.title = self.title.clone();
        m.caption = Some(self.caption.clone());
        m.tags = self.tags.clone();
        m.category = self.category.clone();
    }
}
impl Changes {
    fn apply(&self, m: &mut Meme) {
        if let Some(fields) = &self.fields {
            fields.apply(m)
        }
        if let Some(style) = &self.style {
            style.apply(m);
        }
        if let Some(fav) = self.favorite {
            m.is_favorite = fav;
        }
        m.usage_count = m.usage_count.saturating_add(self.uses);
    }
}

// Only kept while the tag manager is open, so library indices remain stable.
pub struct TagUndo(Vec<(usize, Vec<String>, bool)>);

pub struct Store {
    root: Option<PathBuf>,
    _lock: Option<File>,
    state: Local,
    imported: HashSet<String>,
}
impl Store {
    pub fn open(root: Option<PathBuf>, lib: &mut Library) -> io::Result<Self> {
        let mut state = Local::default();
        let mut lock = None;
        if let Some(dir) = &root {
            fs::create_dir_all(dir.join("images"))?;
            let guard = File::options()
                .write(true)
                .create(true)
                .truncate(false)
                .open(dir.join("session.lock"))?;
            guard
                .try_lock()
                .map_err(|_| io::Error::other("独立版正在运行，请先关闭已打开的独立版。"))?;
            lock = Some(guard);
            match fs::read(dir.join("local.json")) {
                Ok(data) => state = serde_json::from_slice(&data)?,
                Err(e) if e.kind() == io::ErrorKind::NotFound => {}
                Err(e) => return Err(e),
            }
        }
        let imported = state.imports.iter().map(|m| m.id.clone()).collect();
        lib.memes.splice(0..0, state.imports.iter().cloned());
        for m in &mut lib.memes {
            m.trashed = state.trashed.contains(&m.id);
            if let Some(changes) = state.edits.get(&m.id) {
                changes.apply(m);
            }
            if let Some(tags) = state.tag_edits.get(&m.id) {
                m.tags = tags.clone();
            }
            if m.tags
                .iter()
                .enumerate()
                .any(|(i, t)| t.contains([',', '，', '、', ';', '；']) || m.tags[..i].contains(t))
            {
                m.tags = split_tags(&m.tags.join("，"));
            }
        }
        lib.categories.retain(|c| {
            system(&c.id)
                || !state.removed.contains(&c.id)
                || lib.memes.iter().any(|m| m.category == c.id)
        });
        lib.categories.extend(state.added.iter().cloned());
        for cat in &mut lib.categories {
            if !system(&cat.id)
                && let Some(label) = state.names.get(&cat.id)
            {
                cat.name = label.clone();
            }
        }
        for id in state.recent.iter().rev() {
            touch(&mut lib.recent_ids, id)
        }
        Ok(Self {
            root,
            _lock: lock,
            state,
            imported,
        })
    }

    pub fn qq_path(&self) -> Option<&Path> {
        self.state.qq_path.as_deref()
    }
    pub fn remember_qq(&mut self, path: &Path) -> io::Result<()> {
        if self.qq_path() == Some(path) {
            return Ok(());
        }
        let mut next = self.state.clone();
        next.qq_path = Some(path.to_owned());
        self.commit(next)
    }
    pub fn check_on_start(&self) -> bool {
        !self.state.skip_update_check
    }
    pub fn set_check_on_start(&mut self, enabled: bool) -> io::Result<()> {
        let mut next = self.state.clone();
        next.skip_update_check = !enabled;
        self.commit(next)
    }
    pub fn vision(&self) -> &vision::Config {
        &self.state.vision
    }
    pub fn save_vision(&mut self, config: vision::Config) -> io::Result<()> {
        let mut next = self.state.clone();
        next.vision = config;
        self.commit(next)
    }
    pub fn category(
        &mut self,
        lib: &mut Library,
        index: Option<usize>,
        label: Option<&str>,
    ) -> Result<usize, &'static str> {
        let mut cats = lib.categories.clone();
        let mut next = self.state.clone();
        let name = label.map(str::trim);
        if let Some(s) = name {
            if s.is_empty() || s.chars().count() > 24 {
                return Err("分类名称需为 1 到 24 个字符");
            }
            if cats
                .iter()
                .enumerate()
                .any(|(i, c)| Some(i) != index && c.name.to_lowercase() == s.to_lowercase())
            {
                return Err("已有同名分类");
            }
        }
        let focus = if let Some(i) = index {
            let id = cats.get(i).ok_or("分类不存在")?.id.clone();
            if system(&id) {
                return Err("无法修改系统视图");
            }
            if let Some(s) = name {
                cats[i].name = s.to_string();
                next.names.insert(id, s.to_string());
                i
            } else {
                if lib.memes.iter().any(|m| m.category == id && m.trashed) {
                    return Err("请先恢复回收站中属于此分类的表情，再移出分类");
                }
                if lib.memes.iter().any(|m| m.category == id) {
                    return Err("请先移走该分类内的表情");
                }
                if lib.editable().count() <= 1 {
                    return Err("请保留至少一个可用分类");
                }
                if next.added.iter().any(|c| c.id == id) {
                    next.added.retain(|c| c.id != id)
                } else {
                    next.removed.insert(id.clone());
                }
                next.names.remove(&id);
                cats.remove(i);
                cats.iter().position(|c| c.id == "all").unwrap_or(0)
            }
        } else {
            let stamp = std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap_or_default()
                .as_nanos();
            let cat = Category {
                id: format!("slint-cat-{stamp}"),
                name: name.ok_or("请输入分类名称")?.to_owned(),
                icon: "Folder".into(),
            };
            next.added.push(cat.clone());
            cats.push(cat);
            cats.len() - 1
        };
        self.commit(next).map_err(|_| "未能写入独立库")?;
        lib.categories = cats;
        Ok(focus)
    }

    pub fn image_path(&self, base: &Path, m: &Meme, name: &str) -> PathBuf {
        if self.imported.contains(&m.id)
            && let Some(dir) = &self.root
        {
            return dir.join("images").join(name);
        }
        base.join(name)
    }

    fn commit(&mut self, next: Local) -> io::Result<()> {
        if let Some(dir) = &self.root {
            let tmp = dir.join("local.json.tmp");
            let mut f = File::create(&tmp)?;
            f.write_all(&serde_json::to_vec(&next)?)?;
            f.sync_all()?;
            drop(f);
            fs::rename(tmp, dir.join("local.json"))?;
        }
        self.state = next;
        Ok(())
    }
    pub fn set_trashed(
        &mut self,
        lib: &mut Library,
        indices: &[usize],
        trashed: bool,
    ) -> io::Result<()> {
        let mut next = self.state.clone();
        for &i in indices {
            let id = &lib.memes[i].id;
            if trashed {
                next.trashed.insert(id.clone());
            } else {
                next.trashed.remove(id);
            }
        }
        self.commit(next)?;
        for &i in indices {
            lib.memes[i].trashed = trashed;
        }
        Ok(())
    }
    // A global label change must not freeze names, captions or categories from Electron.
    pub fn update_tags(
        &mut self,
        lib: &mut Library,
        changes: Vec<(usize, Vec<String>)>,
    ) -> io::Result<TagUndo> {
        let mut next = self.state.clone();
        let mut undo = Vec::with_capacity(changes.len());
        for (i, tags) in &changes {
            let m = &lib.memes[*i];
            let previous = next.tag_edits.insert(m.id.clone(), tags.clone());
            undo.push((*i, m.tags.clone(), previous.is_some()));
        }
        self.commit(next)?;
        for (i, tags) in changes {
            lib.memes[i].tags = tags;
        }
        Ok(TagUndo(undo))
    }
    pub fn undo_tags(&mut self, lib: &mut Library, undo: &TagUndo) -> io::Result<()> {
        let mut next = self.state.clone();
        for (i, tags, overridden) in &undo.0 {
            let id = &lib.memes[*i].id;
            if *overridden {
                next.tag_edits.insert(id.clone(), tags.clone());
            } else {
                next.tag_edits.remove(id);
            }
        }
        self.commit(next)?;
        for (i, tags, _) in &undo.0 {
            lib.memes[*i].tags = tags.clone();
        }
        Ok(())
    }
    pub fn organize(
        &mut self,
        lib: &mut Library,
        indices: &HashSet<usize>,
        category: Option<&str>,
        tags: &[String],
    ) -> io::Result<()> {
        let mut next = self.state.clone();
        for &i in indices {
            let m = &lib.memes[i];
            let mut fields = Fields {
                title: m.title.clone(),
                caption: m.caption.clone().unwrap_or_default(),
                tags: m.tags.clone(),
                category: m.category.clone(),
            };
            fields.organize(category, tags);
            next.tag_edits.remove(&m.id);
            next.edits.entry(m.id.clone()).or_default().fields = Some(fields);
        }
        self.commit(next)?;
        for &i in indices {
            let m = &mut lib.memes[i];
            if let Some(fields) = &self.state.edits[&m.id].fields {
                fields.apply(m)
            }
        }
        Ok(())
    }
    pub fn change(
        &mut self,
        lib: &mut Library,
        indices: &[usize],
        change: Changes,
    ) -> io::Result<()> {
        let mut next = self.state.clone();
        for &i in indices {
            let id = &lib.memes[i].id;
            let row = next.edits.entry(id.clone()).or_default();
            if change.fields.is_some() {
                next.tag_edits.remove(id);
                row.fields = change.fields.clone();
            }
            if change.style.is_some() {
                row.style = change.style.clone();
            }
            if change.favorite.is_some() {
                row.favorite = change.favorite;
            }
            row.uses = row.uses.saturating_add(change.uses);
            if change.uses > 0 {
                touch(&mut next.recent, id);
            }
        }
        self.commit(next)?;
        for &i in indices {
            let m = &mut lib.memes[i];
            change.apply(m);
            if change.uses > 0 {
                touch(&mut lib.recent_ids, &m.id);
            }
        }
        Ok(())
    }

    pub fn root(&self) -> Option<&Path> {
        self.root.as_deref()
    }
    pub fn insert(&mut self, lib: &mut Library, added: Vec<Meme>) -> io::Result<()> {
        let mut next = self.state.clone();
        next.imports.splice(0..0, added.iter().cloned());
        self.commit(next)?;
        self.imported.extend(added.iter().map(|m| m.id.clone()));
        lib.memes.splice(0..0, added);
        Ok(())
    }
    #[cfg(test)]
    pub fn import(&mut self, lib: &mut Library, items: &[crate::imports::Draft]) -> io::Result<()> {
        let batch = Prepared::copy(
            self.root().unwrap(),
            items
                .iter()
                .filter(|d| d.include)
                .map(|d| (d.path.clone(), d.meme.clone())),
            |_| {},
        )?;
        batch.finish(self, lib)
    }
}

// Files belong to the pending batch until its metadata has been committed.
#[derive(Default)]
pub struct Prepared {
    files: Vec<PathBuf>,
    added: Vec<Meme>,
}
impl Drop for Prepared {
    fn drop(&mut self) {
        for path in &self.files {
            let _ = fs::remove_file(path);
        }
    }
}
impl Prepared {
    pub fn copy(
        root: &Path,
        items: impl Iterator<Item = (PathBuf, Meme)>,
        progress: impl Fn(usize),
    ) -> io::Result<Self> {
        let mut batch = Self::default();
        for (source, mut m) in items {
            let name = format!("{}.{}", m.id, m.kind);
            let path = root.join("images").join(&name);
            let mut input = File::open(source)?;
            let mut output = File::create_new(&path)?;
            batch.files.push(path.clone());
            io::copy(&mut input, &mut output)?;
            output.sync_all()?;
            drop(output);
            crate::imports::validate(&path, &m)?;
            m.image_file = Some(name);
            batch.added.push(m);
            progress(batch.added.len());
        }
        Ok(batch)
    }
    pub fn finish(mut self, store: &mut Store, lib: &mut Library) -> io::Result<()> {
        store.insert(lib, std::mem::take(&mut self.added))?;
        self.files.clear();
        Ok(())
    }
}
fn touch(ids: &mut Vec<String>, id: &str) {
    ids.retain(|x| x != id);
    ids.insert(0, id.to_owned());
    ids.truncate(100);
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::imports::Draft;
    fn source() -> Library {
        Library {
            memes: vec![Meme {
                id: "sample".into(),
                title: "原名".into(),
                usage_count: 4,
                ..Default::default()
            }],
            categories: vec![],
            recent_ids: vec![],
        }
    }
    fn draft(dir: &Path, n: usize) -> Draft {
        let path = dir.join(format!("{n}.png"));
        image::RgbaImage::new(16, 16).save(&path).unwrap();
        Draft::new(path, "test".into(), n).unwrap()
    }
    #[test]
    fn starts_without_electron_and_restores_new_and_legacy_workshop_items() {
        let tmp = tempfile::tempdir().unwrap();
        let source = tmp.path().join("electron");
        let local = Some(tmp.path().join("slint"));
        let mut lib = Library::load(&source).unwrap();
        assert!(lib.memes.is_empty() && lib.editable().count() > 0);
        let mut store = Store::open(local.clone(), &mut lib).unwrap();
        store
            .insert(
                &mut lib,
                vec![Meme {
                    id: "workshop".into(),
                    svg_type: Some("heart_cat".into()),
                    bg_tone: Some("mint".into()),
                    kind: "gif".into(),
                    category: "pets".into(),
                    ..Default::default()
                }],
            )
            .unwrap();
        drop(store);
        let mut lib = Library::load(&source).unwrap();
        drop(Store::open(local.clone(), &mut lib).unwrap());
        assert_eq!((lib.memes[0].art(), lib.memes[0].tone()), (9, 2));
        assert!(!source.exists());
        fs::create_dir(&source).unwrap();
        let data=br#"{"memes":[{"id":"old","svgType":"seal_nodding","bgTone":"peach","type":"png"}],"categories":[{"id":"all","name":"All","icon":"Smile"}],"recentIds":[]}"#;
        fs::write(source.join("library.json"), data).unwrap();
        let mut merged = Library::load(&source).unwrap();
        drop(Store::open(local, &mut merged).unwrap());
        assert_eq!((merged.memes[1].art(), merged.memes[1].tone()), (10, 3));
        assert_eq!(fs::read(source.join("library.json")).unwrap(), data);
        fs::write(source.join("library.json"), "invalid").unwrap();
        assert!(Library::load(&source).is_err());
    }
    #[test]
    fn reload_keeps_edits_favorites_recent_and_imports_isolated() {
        let temp = tempfile::tempdir().unwrap();
        let root = temp.path().join("local");
        let mut lib = source();
        let mut store = Store::open(Some(root.clone()), &mut lib).unwrap();
        assert!(Store::open(Some(root.clone()), &mut source()).is_err());
        let edit = Changes {
            style: None,
            fields: Some(Fields {
                title: "新名".into(),
                caption: "说明".into(),
                category: "test".into(),
                tags: vec!["新标签".into()],
            }),
            favorite: Some(true),
            uses: 1,
        };
        store.change(&mut lib, &[0], edit).unwrap();
        store.import(&mut lib, &[draft(temp.path(), 1)]).unwrap();
        store
            .change(
                &mut lib,
                &[0],
                Changes {
                    favorite: Some(true),
                    ..Default::default()
                },
            )
            .unwrap();
        drop(store);
        let mut fresh = source();
        let store = Store::open(Some(root.clone()), &mut fresh).unwrap();
        let m = &fresh.memes[1];
        assert_eq!(m.title, "新名");
        assert_eq!(m.tags, vec!["新标签"]);
        assert!(m.is_favorite);
        assert_eq!(m.usage_count, 5);
        assert_eq!(fresh.recent_ids, vec!["sample"]);
        let local = &fresh.memes[0];
        assert!(local.is_favorite);
        let p = store.image_path(temp.path(), local, local.image_file.as_deref().unwrap());
        assert!(p.starts_with(root.join("images")));
        assert_eq!(
            fs::read(p).unwrap(),
            fs::read(temp.path().join("1.png")).unwrap()
        );
        assert_eq!(source().memes[0].title, "原名");
    }
    #[test]
    fn failed_batch_does_not_publish_partial_import() {
        let temp = tempfile::tempdir().unwrap();
        let root = temp.path().join("local");
        let mut lib = source();
        let mut store = Store::open(Some(root.clone()), &mut lib).unwrap();
        let items = [draft(temp.path(), 1), draft(temp.path(), 2)];
        fs::remove_file(&items[1].path).unwrap();
        assert!(store.import(&mut lib, &items).is_err());
        assert_eq!(lib.memes.len(), 1);
        assert_eq!(fs::read_dir(root.join("images")).unwrap().count(), 0);
        assert!(!root.join("local.json").exists());
        assert!(items[0].path.is_file());
    }
    #[test]
    fn category_rules_and_reload() {
        let tmp = tempfile::tempdir().unwrap();
        let initial = || {
            let mut lib = source();
            lib.categories = ["all", "pets", "chat"]
                .into_iter()
                .map(|id| Category {
                    id: id.into(),
                    name: id.into(),
                    icon: "".into(),
                })
                .collect();
            lib.memes[0].category = "pets".into();
            lib
        };
        let mut lib = initial();
        let mut store = Store::open(Some(tmp.path().to_owned()), &mut lib).unwrap();
        assert!(store.category(&mut lib, Some(0), Some("禁止改名")).is_err());
        assert!(store.category(&mut lib, Some(1), None).is_err());
        assert!(store.category(&mut lib, None, Some("Pets")).is_err());
        store.category(&mut lib, Some(2), None).unwrap();
        let i = store.category(&mut lib, None, Some("本地分组")).unwrap();
        let id = lib.categories[i].id.clone();
        store.category(&mut lib, Some(i), Some("我的分组")).unwrap();
        store
            .organize(&mut lib, &HashSet::from([0]), Some(&id), &["开心".into()])
            .unwrap();
        drop(store);
        let mut restored = initial();
        let _s = Store::open(Some(tmp.path().to_owned()), &mut restored).unwrap();
        assert_eq!(restored.categories[i].name, "我的分组");
        assert_eq!(restored.memes[0].category, id);
        assert_eq!(restored.memes[0].tags, vec!["开心"]);
        assert!(restored.categories.iter().all(|c| c.id != "chat"));
    }
    #[test]
    fn trash_and_restore_survive_reload_without_touching_files() {
        let tmp = tempfile::tempdir().unwrap();
        let root = Some(tmp.path().join("local"));
        let mut lib = source();
        let mut store = Store::open(root.clone(), &mut lib).unwrap();
        store.import(&mut lib, &[draft(tmp.path(), 1)]).unwrap();
        let file = store.image_path(
            tmp.path(),
            &lib.memes[0],
            lib.memes[0].image_file.as_ref().unwrap(),
        );
        store.set_trashed(&mut lib, &[0, 1], true).unwrap();
        assert!(file.is_file());
        drop(store);
        let mut lib = source();
        let mut store = Store::open(root.clone(), &mut lib).unwrap();
        assert!(
            lib.memes
                .iter()
                .all(|m| lib.in_category(m, TRASH) && !lib.in_category(m, "all"))
        );
        store.set_trashed(&mut lib, &[1], false).unwrap();
        drop(store);
        let mut lib = source();
        let _store = Store::open(root, &mut lib).unwrap();
        assert!(lib.memes[0].trashed && !lib.memes[1].trashed);
        assert_eq!(
            fs::read(file).unwrap(),
            fs::read(tmp.path().join("1.png")).unwrap()
        );
    }
    #[test]
    fn failed_save_preserves_state() {
        let temp = tempfile::tempdir().unwrap();
        let mut lib = source();
        let mut store = Store::open(Some(temp.path().to_owned()), &mut lib).unwrap();
        fs::create_dir(temp.path().join("local.json.tmp")).unwrap();
        assert!(
            store
                .change(
                    &mut lib,
                    &[0],
                    Changes {
                        favorite: Some(true),
                        ..Default::default()
                    }
                )
                .is_err()
        );
        assert!(!lib.memes[0].is_favorite);
        assert!(store.set_trashed(&mut lib, &[0], true).is_err());
        assert!(!lib.memes[0].trashed);
    }
}
