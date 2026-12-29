//! Windows self-update. Only the UI can authorize applying a verified download.
use crate::Gallery;
use serde::Deserialize;
use sha2::{Digest, Sha256};
use std::{
    env,
    fs::{self, File},
    io::{self, Read, Write},
    os::windows::{fs::OpenOptionsExt, process::CommandExt},
    path::{Path, PathBuf},
    process::Command,
    sync::mpsc,
    thread,
    time::Duration,
};
use tempfile::TempDir;
use ureq::tls::{RootCerts, TlsConfig, TlsProvider};

const VERSION: &str = env!("CARGO_PKG_VERSION");
const LATEST: &str = "https://api.github.com/repos/flandre520/RuriRuri/releases/latest";
const DOWNLOADS: &str = "https://github.com/flandre520/RuriRuri/releases/download";
const RELEASES: &str = "https://github.com/flandre520/RuriRuri/releases";
const MAX_BYTES: u64 = 128 * 1024 * 1024;
const PREFIX: &str = ".ruriruri-update-";
const RANDOM_LEN: usize = 12;
const RESTART: &str = "RURIRURI_UPDATE_PARENT";
const NETWORK: &str = "连接 GitHub 失败，请检查网络后重试。";
const INVALID: &str = "GitHub 发布信息不完整或不可信，已停止更新。";

#[derive(Deserialize)]
struct Release {
    tag_name: String,
    draft: bool,
    prerelease: bool,
    assets: Vec<Asset>,
}
#[derive(Deserialize, Clone)]
struct Asset {
    name: String,
    state: String,
    size: u64,
    digest: Option<String>,
    browser_download_url: String,
}
#[derive(Clone)]
struct Update {
    tag: String,
    asset: Asset,
}
fn version(s: &str) -> Option<[u32; 3]> {
    let mut parts = s.split('.');
    let mut nums = [0; 3];
    for n in &mut nums {
        let part = parts.next()?;
        *n = part.parse().ok()?;
        if n.to_string() != part {
            return None;
        }
    }
    parts.next().is_none().then_some(nums)
}
fn installed(exe: &Path) -> bool {
    exe.file_name()
        .is_some_and(|name| name.eq_ignore_ascii_case("RuriRuri-Slint.exe"))
        && exe.with_file_name("Uninstall-RuriRuri-Slint.exe").is_file()
}
fn package_names(number: &str, setup: bool) -> [String; 2] {
    let kind = if setup { "Setup" } else { "Portable" };
    [
        format!("RuriRuri-{kind}-{number}.exe"),
        format!("RuriRuri-Slint-{kind}-x64.exe"),
    ]
}
impl Release {
    fn select(self, current: &str, setup: bool) -> Result<Option<Update>, String> {
        if self.draft || self.prerelease {
            return Err(INVALID.into());
        }
        let tag = self.tag_name;
        let number = tag.strip_prefix('v').ok_or(INVALID)?;
        if version(number).ok_or(INVALID)? <= version(current).ok_or(INVALID)? {
            return Ok(None);
        }
        let names = package_names(number, setup);
        let asset = self
            .assets
            .into_iter()
            .find(|a| names.contains(&a.name) && a.state == "uploaded")
            .ok_or("此版本尚未提供对应的 Windows x64 程序，请稍后重试。")?;
        let hash = asset
            .digest
            .as_deref()
            .and_then(|s| s.strip_prefix("sha256:"))
            .ok_or(INVALID)?;
        if !(1..=MAX_BYTES).contains(&asset.size)
            || hash.len() != 64
            || !hash.bytes().all(|b| b.is_ascii_hexdigit())
            || asset.browser_download_url != format!("{DOWNLOADS}/{tag}/{}", asset.name)
        {
            return Err(INVALID.into());
        }
        Ok(Some(Update { tag, asset }))
    }
}

fn agent(seconds: u64) -> ureq::Agent {
    ureq::Agent::config_builder()
        .http_status_as_error(false)
        .max_redirects(0)
        .user_agent(concat!("RuriRuri/", env!("CARGO_PKG_VERSION")))
        .timeout_global(Some(Duration::from_secs(seconds)))
        .timeout_per_read(Some(Duration::from_secs(30)))
        .tls_config(
            TlsConfig::builder()
                .provider(TlsProvider::NativeTls)
                .root_certs(RootCerts::PlatformVerifier)
                .build(),
        )
        .build()
        .new_agent()
}
fn latest(current: &str, setup: bool) -> Result<Option<Update>, String> {
    let client = agent(15);
    let response = client
        .get(LATEST)
        .header("Accept", "application/vnd.github+json")
        .call();
    let Ok(mut r) = response else {
        return web_latest(&client, current, setup);
    };
    match r.status().as_u16() {
        200 => r
            .body_mut()
            .with_config()
            .limit(1024 * 1024)
            .read_json::<Release>()
            .map_err(|_| INVALID)?
            .select(current, setup),
        403 | 429 | 500..=599 => web_latest(&client, current, setup),
        code => Err(format!(
            "无法获取 GitHub 最新版本（HTTP {code}），请稍后重试。"
        )),
    }
}

// The anonymous API can be rate limited. Only use GitHub's own latest redirect
// and generated asset list, never release notes or user-supplied links.
fn web_latest(client: &ureq::Agent, current: &str, setup: bool) -> Result<Option<Update>, String> {
    let r = client
        .head(format!("{RELEASES}/latest"))
        .call()
        .map_err(|_| NETWORK)?;
    if !r.status().is_redirection() {
        return Err("GitHub 暂时无法提供版本信息，请稍后重试。".into());
    }
    let number = r
        .headers()
        .get("Location")
        .and_then(|v| v.to_str().ok())
        .and_then(|s| s.strip_prefix(&format!("{RELEASES}/tag/v")))
        .ok_or(INVALID)?;
    if version(number).ok_or(INVALID)? <= version(current).ok_or(INVALID)? {
        return Ok(None);
    }
    let tag = format!("v{number}");
    let mut assets = client
        .get(format!("{RELEASES}/expanded_assets/{tag}"))
        .call()
        .map_err(|_| NETWORK)?;
    if !assets.status().is_success() {
        return Err(NETWORK.into());
    }
    let html = assets
        .body_mut()
        .with_config()
        .limit(1024 * 1024)
        .read_to_string()
        .map_err(|_| INVALID)?;
    let (name, digest) = package_names(number, setup)
        .into_iter()
        .find_map(|name| {
            let marker = format!("aria-label=\"Copy to clipboard digest for {name}\"");
            let (_, rest) = html.split_once(&marker)?;
            let (attrs, _) = rest.split_once('>')?;
            let (_, value) = attrs.split_once("value=\"")?;
            Some((name, value.split_once('"')?.0.to_owned()))
        })
        .ok_or(INVALID)?;
    let url = format!("{DOWNLOADS}/{tag}/{name}");
    let size = package_response(client, &url, true)?
        .headers()
        .get("Content-Length")
        .and_then(|v| v.to_str().ok()?.parse().ok())
        .ok_or(INVALID)?;
    Release {
        tag_name: tag,
        draft: false,
        prerelease: false,
        assets: vec![Asset {
            name,
            size,
            state: "uploaded".into(),
            browser_download_url: url,
            digest: Some(digest),
        }],
    }
    .select(current, setup)
}

fn trusted_location(s: &str) -> bool {
    s.parse::<ureq::http::Uri>().is_ok_and(|u| {
        u.scheme_str() == Some("https")
            && matches!(
                u.authority().map(|a| a.as_str()),
                Some("release-assets.githubusercontent.com" | "objects.githubusercontent.com")
            )
    })
}
fn package_response(
    agent: &ureq::Agent,
    url: &str,
    head: bool,
) -> Result<ureq::http::Response<ureq::Body>, String> {
    let mut url = url.to_owned();
    for _ in 0..3 {
        let request = if head {
            agent.head(&url)
        } else {
            agent.get(&url)
        };
        let response = request.call().map_err(|_| NETWORK)?;
        match response.status().as_u16() {
            301 | 302 | 303 | 307 | 308 => {
                let location = response
                    .headers()
                    .get("Location")
                    .and_then(|s| s.to_str().ok())
                    .ok_or(INVALID)?;
                if !trusted_location(location) {
                    return Err(INVALID.into());
                }
                url = location.to_owned();
            }
            200 => return Ok(response),
            code => return Err(format!("GitHub 下载失败（HTTP {code}），请稍后重试。")),
        }
    }
    Err(INVALID.into())
}
fn staging_dir(exe: &Path) -> Result<TempDir, String> {
    tempfile::Builder::new()
        .prefix(PREFIX)
        .rand_bytes(RANDOM_LEN)
        .tempdir_in(exe.parent().ok_or(INVALID)?)
        .map_err(|_| "程序目录不可写，请检查权限或将便携版移到可写目录。".into())
}
fn download(asset: &Asset, exe: &Path, tx: &mpsc::Sender<Event>) -> Result<TempDir, String> {
    let dir = staging_dir(exe)?;
    let mut response = package_response(&agent(900), &asset.browser_download_url, false)?;
    let mut file =
        File::create_new(dir.path().join("package.exe")).map_err(|_| "无法保存更新文件。")?;
    let mut reader = response.body_mut().as_reader();
    let mut buf = [0; 65536];
    let mut total = 0u64;
    let mut last = 0;
    loop {
        let len = reader.read(&mut buf).map_err(|_| NETWORK)?;
        if len == 0 {
            break;
        }
        total += len as u64;
        if total > asset.size {
            return Err(INVALID.into());
        }
        file.write_all(&buf[..len])
            .map_err(|_| "写入失败，请检查剩余磁盘空间。")?;
        let percent = (100 * total / asset.size) as i32;
        if percent != last {
            tx.send(Event::Progress(percent))
                .map_err(|_| "下载已取消")?;
            last = percent;
        }
    }
    file.sync_all().map_err(|_| "无法保存更新文件。")?;
    if total != asset.size {
        return Err("下载不完整，请重试。".into());
    }
    Ok(dir)
}

// Verify the on-disk file, retaining the read handle through launch/replacement.
fn verify(path: &Path, asset: &Asset, setup: bool) -> Result<File, String> {
    let mut file = File::options()
        .read(true)
        .share_mode(if setup { 1 } else { 1 | 4 })
        .open(path)
        .map_err(|_| "无法读取下载的文件。")?;
    let mut sha = Sha256::new();
    let len = io::copy(&mut (&mut file).take(asset.size + 1), &mut sha).map_err(|_| INVALID)?;
    let digest = format!("sha256:{:x}", sha.finalize());
    if len != asset.size || asset.digest.as_deref() != Some(&digest) {
        return Err("更新包 SHA-256 校验失败，已停止安装。".into());
    }
    Ok(file)
}

fn install_package(exe: &Path, package: &Path, setup: bool) -> io::Result<()> {
    if !setup {
        return fs::rename(package, exe);
    }
    let folder = exe.parent().unwrap();
    let mut cmd = Command::new(package);
    cmd.current_dir(package.parent().unwrap()).arg("/S");
    #[cfg(test)]
    cmd.arg("/STAGE"); // Never register an installation while testing.
    // NSIS requires an unquoted /D= as the final argument, even for spaces.
    let mut destination = std::ffi::OsString::from("/D=");
    destination.push(folder);
    if !cmd.raw_arg(destination).status()?.success() || !exe.is_file() {
        return Err(io::Error::other("安装程序未能完成更新"));
    }
    Ok(())
}

fn replace(exe: &Path, dir: TempDir, apply: impl FnOnce() -> io::Result<()>) -> Result<(), String> {
    let backup = dir.path().join("previous.exe");
    fs::rename(exe, &backup).map_err(|_| "当前程序被占用或目录不可写，请关闭其他实例后重试。")?;
    if let Err(error) = apply() {
        if fs::rename(&backup, exe).is_err() {
            let _ = dir.keep();
            return Err(format!("恢复失败，旧程序保存在 {}", backup.display()));
        }
        return Err(format!("更新失败，已恢复旧程序。{error}"));
    }
    // The restarted process removes the still-running image after we exit.
    let _ = dir.keep();
    Ok(())
}

fn install(exe: &Path, setup: bool, asset: &Asset, dir: TempDir) -> Result<(), String> {
    let package = dir.path().join("package.exe");
    let guard = verify(&package, asset, setup)?;
    let handoff = format!(
        "{}:{}",
        std::process::id(),
        dir.path().file_name().unwrap().to_string_lossy()
    );
    replace(exe, dir, || {
        let result = install_package(exe, &package, setup);
        drop(guard);
        result?;
        let mut restart = Command::new(exe);
        #[cfg(test)]
        restart.args(["--exact", "update::tests::restart_child"]);
        restart.env(RESTART, handoff).spawn()?;
        Ok(())
    })
}

// Wait for the session lock to be released. Never take an executable or an
// arbitrary directory path from the environment or the command line.
pub fn finish_restart() -> bool {
    use windows_sys::Win32::{
        Foundation::{CloseHandle, WAIT_OBJECT_0},
        System::Threading::{OpenProcess, PROCESS_SYNCHRONIZE, WaitForSingleObject},
    };
    let Ok(value) = env::var(RESTART) else {
        return false;
    };
    let Some((pid, name)) = value.split_once(':') else {
        return false;
    };
    let Ok(pid) = pid.parse::<u32>() else {
        return false;
    };
    if !name.strip_prefix(PREFIX).is_some_and(|suffix| {
        suffix.len() == RANDOM_LEN && suffix.bytes().all(|b| b.is_ascii_alphanumeric())
    }) {
        return false;
    }
    let Ok(exe) = env::current_exe() else {
        return false;
    };
    unsafe {
        let process = OpenProcess(PROCESS_SYNCHRONIZE, 0, pid);
        if !process.is_null() {
            let status = WaitForSingleObject(process, 15000);
            CloseHandle(process);
            if status != WAIT_OBJECT_0 {
                return false;
            }
        }
    }
    let dir = exe.with_file_name(name);
    if fs::symlink_metadata(&dir).is_ok_and(|m| m.file_type().is_dir()) {
        let _ = fs::remove_file(dir.join("previous.exe"));
        let _ = fs::remove_file(dir.join("package.exe"));
        let _ = fs::remove_dir(dir);
    }
    true
}

enum Event {
    Checked(Option<Update>),
    Progress(i32),
    Downloaded(TempDir),
    Restarting,
    Failed(String),
}

#[derive(Default)]
pub struct Session {
    exe: PathBuf,
    setup: bool,
    available: Option<Update>,
    pending: Option<mpsc::Receiver<Event>>,
}
impl Session {
    pub fn new(w: &Gallery) -> io::Result<Self> {
        let exe = env::current_exe()?;
        let setup = installed(&exe);
        let kind = if setup { "安装版" } else { "便携版" };
        w.set_update_current(format!("v{VERSION}  ·  Windows x64 {kind}").into());
        Ok(Self {
            exe,
            setup,
            ..Default::default()
        })
    }

    fn start(
        &mut self,
        task: impl FnOnce(&mpsc::Sender<Event>) -> Result<Event, String> + Send + 'static,
    ) {
        let (tx, rx) = mpsc::channel();
        self.pending = Some(rx);
        thread::spawn(move || {
            let result = task(&tx).unwrap_or_else(Event::Failed);
            let _ = tx.send(result);
        });
    }

    pub fn check(&mut self, w: &Gallery) {
        if self.pending.is_some() {
            return;
        }
        self.available = None;
        w.set_update_version("".into());
        w.set_update_state("checking".into());
        w.set_update_message("正在连接 GitHub，获取最新正式版…".into());
        let setup = self.setup;
        self.start(move |_| latest(VERSION, setup).map(Event::Checked));
    }
    pub fn open(&mut self, w: &Gallery) {
        w.set_panel("updates".into());
        if self.available.is_none() {
            self.check(w);
        }
    }
    pub fn dismiss(&mut self, w: &Gallery) {
        if w.get_update_state() == "downloading" {
            // Dropping the receiver also discards any queued package.
            self.pending = None;
            self.show_available(w);
        }
        w.set_panel("".into());
    }
    fn show_available(&self, w: &Gallery) {
        let Some(update) = &self.available else {
            return;
        };
        w.set_update_state("available".into());
        w.set_update_version(update.tag.clone().into());
        w.set_update_message(summary(update.asset.size).into());
    }
    pub fn download(&mut self, w: &Gallery) {
        if self.pending.is_some() {
            return;
        }
        let Some(update) = self.available.clone() else {
            return;
        };
        w.set_update_state("downloading".into());
        w.set_update_percent(0);
        w.set_update_message("正在从 GitHub 下载更新…".into());
        let exe = self.exe.clone();
        self.start(move |tx| download(&update.asset, &exe, tx).map(Event::Downloaded));
    }
    pub fn poll(&mut self, w: &Gallery) {
        let Some(rx) = &self.pending else { return };
        let event = match rx.try_recv() {
            Ok(event) => event,
            Err(mpsc::TryRecvError::Empty) => return,
            Err(mpsc::TryRecvError::Disconnected) => Event::Failed("更新任务中断，请重试。".into()),
        };
        if let Event::Progress(percent) = event {
            w.set_update_percent(percent);
            return;
        }
        self.pending = None;
        match event {
            Event::Checked(Some(update)) => {
                self.available = Some(update);
                self.show_available(w);
            }
            Event::Checked(None) => {
                w.set_update_state("current".into());
                w.set_update_message("GitHub 上暂无更新的正式版本。".into());
            }
            Event::Downloaded(dir) => {
                let Some(update) = self.available.clone() else {
                    return;
                };
                if w.get_panel() != "updates" {
                    return;
                }
                w.set_update_state("installing".into());
                w.set_update_message("正在校验并安装，完成后会自动重启。请勿关闭程序。".into());
                let exe = self.exe.clone();
                let setup = self.setup;
                self.start(move |_| {
                    install(&exe, setup, &update.asset, dir).map(|_| Event::Restarting)
                });
            }
            Event::Restarting => {
                let _ = slint::quit_event_loop();
            }
            Event::Failed(message) => {
                w.set_update_state("error".into());
                w.set_update_message(message.into());
            }
            Event::Progress(_) => unreachable!(),
        }
    }
}

pub fn summary(bytes: u64) -> String {
    format!(
        "下载 {:.1} MB，校验后自动安装并重启。\n图库和设置会保留。",
        bytes as f64 / 1048576.
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    fn fixture(bytes: &[u8]) -> Release {
        let name = "RuriRuri-Portable-0.10.0.exe";
        Release {
            tag_name: "v0.10.0".into(),
            draft: false,
            prerelease: false,
            assets: vec![Asset {
                name: name.into(),
                state: "uploaded".into(),
                size: bytes.len() as u64,
                digest: Some(format!("sha256:{:x}", Sha256::digest(bytes))),
                browser_download_url: format!("{DOWNLOADS}/v0.10.0/{name}"),
            }],
        }
    }
    #[test]
    fn only_newer_stable_matching_packages() {
        assert!(fixture(b"x").select("0.9.10", false).unwrap().is_some());
        for current in ["0.10.0", "1.0.0"] {
            assert!(fixture(b"x").select(current, false).unwrap().is_none());
        }
        assert!(fixture(b"x").select("0.3.0", true).is_err());
        for bad in ["0.4", "0.4.0-rc.1", "0.4.0/path", "0.04.0", "+1.1.1"] {
            assert!(version(bad).is_none());
        }
        let mut r = fixture(b"x");
        r.prerelease = true;
        assert!(r.select("0.3.0", false).is_err());
        let mut r = fixture(b"x");
        r.assets[0].digest = None;
        assert!(r.select("0.3.0", false).is_err());
        let mut r = fixture(b"x");
        r.assets[0].browser_download_url.push_str("?other");
        assert!(r.select("0.3.0", false).is_err());
        let mut r = fixture(b"x");
        r.assets[0].size = MAX_BYTES + 1;
        assert!(r.select("0.3.0", false).is_err());
        assert!(trusted_location(
            "https://release-assets.githubusercontent.com/file?s=1"
        ));
        for url in [
            "http://objects.githubusercontent.com/foo",
            "https://objects.githubusercontent.com.evil.test/foo",
            "https://objects.githubusercontent.com@evil.test/foo",
            "file:///foo",
        ] {
            assert!(!trusted_location(url));
        }
    }
    #[test]
    fn corrupt_file_and_failed_launch_keep_old_program() {
        let root = tempfile::tempdir().unwrap();
        let exe = root.path().join("portable.exe");
        fs::write(&exe, b"old").unwrap();
        let asset = fixture(b"new").assets.remove(0);
        for bytes in [b"bad".as_slice(), b"ne"] {
            let dir = tempfile::tempdir_in(root.path()).unwrap();
            fs::write(dir.path().join("package.exe"), bytes).unwrap();
            assert!(install(&exe, false, &asset, dir).is_err());
            assert_eq!(fs::read(&exe).unwrap(), b"old");
        }
        let dir = tempfile::tempdir_in(root.path()).unwrap();
        assert!(
            replace(&exe, dir, || {
                fs::write(&exe, b"partial")?;
                Err(io::Error::other("incomplete"))
            })
            .is_err()
        );
        assert_eq!(fs::read(&exe).unwrap(), b"old");
    }
    #[test]
    fn portable_replaces_running_image_and_restarts() {
        let root = tempfile::tempdir().unwrap();
        let exe = root.path().join("自定义 名称.exe");
        fs::copy(env::current_exe().unwrap(), &exe).unwrap();
        let status = Command::new(&exe)
            .args(["--exact", "update::tests::restart_child"])
            .env("RURIRURI_TEST_UPDATE", "1")
            .env_remove(RESTART)
            .status()
            .unwrap();
        assert!(status.success());
        for _ in 0..200 {
            if root.path().join("done").exists() {
                break;
            }
            thread::sleep(Duration::from_millis(50));
        }
        assert!(root.path().join("done").is_file());
        assert_eq!(fs::read_dir(root.path()).unwrap().count(), 2);
    }
    #[test]
    fn restart_child() {
        if env::var_os("RURIRURI_TEST_UPDATE").is_none() {
            return;
        }
        let exe = env::current_exe().unwrap();
        assert_eq!(exe.file_name().unwrap(), "自定义 名称.exe");
        if env::var_os(RESTART).is_some() {
            assert!(finish_restart());
            fs::write(exe.with_file_name("done"), []).unwrap();
            return;
        }
        let dir = staging_dir(&exe).unwrap();
        let bytes = fs::read(&exe).unwrap();
        fs::write(dir.path().join("package.exe"), &bytes).unwrap();
        install(&exe, false, &fixture(&bytes).assets[0], dir).unwrap();
    }
    #[test]
    #[ignore = "requires a local NSIS build in dist"]
    fn local_setup_in_isolated_directory() {
        let root = tempfile::Builder::new()
            .prefix("更新 测试 ")
            .tempdir()
            .unwrap();
        let exe = root.path().join("RuriRuri-Slint.exe");
        fs::write(&exe, b"old").unwrap();
        assert!(!installed(&exe));
        fs::write(exe.with_file_name("Uninstall-RuriRuri-Slint.exe"), []).unwrap();
        assert!(installed(&exe));
        let dir = tempfile::tempdir_in(root.path()).unwrap();
        let package = dir.path().join("package.exe");
        fs::copy("dist/RuriRuri-Slint-Setup-x64.exe", &package).unwrap();
        let asset = fixture(&fs::read(&package).unwrap()).assets.remove(0);
        let _guard = verify(&package, &asset, true).unwrap();
        replace(&exe, dir, || install_package(&exe, &package, true)).unwrap();
        assert_eq!(
            Sha256::digest(fs::read(&exe).unwrap()),
            Sha256::digest(fs::read("dist/RuriRuri-Slint-Portable-x64.exe").unwrap())
        );
    }
    #[test]
    #[ignore = "explicit public GitHub integration test; only downloads, never executes"]
    fn public_release() {
        for setup in [false, true] {
            let update = latest("0.0.0", setup).unwrap().unwrap();
            let root = tempfile::tempdir().unwrap();
            let (tx, _rx) = mpsc::channel();
            let dir = download(&update.asset, &root.path().join("app.exe"), &tx).unwrap();
            verify(&dir.path().join("package.exe"), &update.asset, setup).unwrap();
            println!("{} verified", update.asset.name);
        }
    }
}
