use std::{path::PathBuf, process::Command};

fn main() {
    slint_build::compile("src/app.slint").unwrap();
    println!("cargo:rerun-if-changed=assets/icon.ico");
    println!("cargo:rerun-if-changed=assets/windows.rc");
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() != Ok("windows") {
        return;
    }
    let sdk = PathBuf::from(std::env::var_os("ProgramFiles(x86)").unwrap_or_default())
        .join("Windows Kits/10/bin");
    let compiler = std::fs::read_dir(sdk)
        .into_iter()
        .flatten()
        .flatten()
        .map(|p| p.path().join("x64/rc.exe"))
        .filter(|p| p.is_file())
        .max()
        .unwrap_or_else(|| "rc.exe".into());
    let resource = PathBuf::from(std::env::var_os("OUT_DIR").unwrap()).join("app.res");
    let status = Command::new(compiler)
        .args(["/nologo", "/fo"])
        .arg(&resource)
        .arg("assets/windows.rc")
        .status()
        .expect("Windows SDK rc.exe");
    assert!(status.success());
    println!("cargo:rustc-link-arg-bins={}", resource.display());
}
