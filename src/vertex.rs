//! Imported Google Cloud credentials. JSON never determines a network destination.
use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use ring::{
    rand::SystemRandom,
    signature::{RSA_PKCS1_SHA256, RsaKeyPair},
};
use rustls_pki_types::{PrivatePkcs8KeyDer, pem::PemObject};
use serde::Deserialize;
use serde_json::json;
use sha2::{Digest, Sha256};
use std::{
    io::Read,
    path::Path,
    sync::Mutex,
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};

const TOKEN_URL: &str = "https://oauth2.googleapis.com/token";
const SCOPE: &str = "https://www.googleapis.com/auth/cloud-platform";
const MAX_JSON: u64 = 32 * 1024;

pub fn endpoint(project: &str, location: &str) -> Result<String, String> {
    fn segment(s: &str) -> bool {
        !s.is_empty()
            && s.len() <= 63
            && !s.starts_with('-')
            && !s.ends_with('-')
            && s.bytes()
                .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
    }
    if !segment(project) {
        return Err("请填写 Google Cloud 项目 ID 或项目编号".into());
    }
    if !segment(location) {
        return Err("请填写 Vertex AI 区域，例如 global 或 us-central1".into());
    }
    let prefix = if location == "global" {
        String::new()
    } else {
        format!("{location}-")
    };
    Ok(format!(
        "https://{prefix}aiplatform.googleapis.com/v1/projects/{project}/locations/{location}/endpoints/openapi"
    ))
}

#[derive(Deserialize)]
#[serde(tag = "type")]
enum Credential {
    #[serde(rename = "service_account")]
    Service {
        client_email: String,
        private_key: String,
        project_id: String,
    },
    #[serde(rename = "authorized_user")]
    User {
        client_id: String,
        client_secret: String,
        refresh_token: String,
        quota_project_id: Option<String>,
    },
}

fn signing_key(pem: &str) -> Result<RsaKeyPair, String> {
    let der = PrivatePkcs8KeyDer::from_pem_slice(pem.as_bytes())
        .map_err(|_| "服务账号 JSON 缺少有效的 PKCS#8 私钥")?;
    RsaKeyPair::from_pkcs8(der.secret_pkcs8_der()).map_err(|_| "无法读取服务账号私钥".into())
}

fn parse(raw: &str) -> Result<Credential, String> {
    let cred: Credential = serde_json::from_str(raw)
        .map_err(|_| "请选用服务账号 JSON 或 gcloud 的 authorized_user 凭证")?;
    match &cred {
        Credential::Service {
            client_email,
            project_id,
            ..
        } if !client_email.contains('@') || project_id.is_empty() => {
            Err("服务账号缺少邮箱或项目 ID".into())
        }
        Credential::User {
            client_id,
            client_secret,
            refresh_token,
            ..
        } if [client_id, client_secret, refresh_token]
            .iter()
            .any(|s| s.trim().is_empty()) =>
        {
            Err("Google 用户凭证不完整".into())
        }
        _ => Ok(cred),
    }
}

pub struct Import {
    pub json: String,
    pub project: String,
}
pub fn read(path: &Path) -> Result<Import, String> {
    let mut raw = String::new();
    std::fs::File::open(path)
        .map_err(|_| "无法打开 Google 凭证文件")?
        .take(MAX_JSON + 1)
        .read_to_string(&mut raw)
        .map_err(|_| "请使用 UTF-8 JSON 凭证文件")?;
    if raw.len() as u64 > MAX_JSON {
        return Err("凭证文件超过 32 KiB".into());
    }
    let raw = raw.trim_start_matches('\u{feff}').trim();
    let project = match parse(raw)? {
        Credential::Service {
            private_key,
            project_id,
            ..
        } => {
            signing_key(&private_key)?;
            project_id
        }
        Credential::User {
            quota_project_id, ..
        } => quota_project_id.unwrap_or_default(),
    };
    Ok(Import {
        json: raw.into(),
        project,
    })
}

fn assertion(email: &str, pem: &str) -> Result<String, String> {
    let key = signing_key(pem)?;
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(|_| "请检查系统时钟")?
        .as_secs();
    let header = URL_SAFE_NO_PAD.encode(br#"{"alg":"RS256","typ":"JWT"}"#);
    let claims = URL_SAFE_NO_PAD.encode(
        json!({"iss":email,"scope":SCOPE,"aud":TOKEN_URL,"iat":now,"exp":now+3600}).to_string(),
    );
    let input = format!("{header}.{claims}");
    let mut signature = vec![0; key.public().modulus_len()];
    key.sign(
        &RSA_PKCS1_SHA256,
        &SystemRandom::new(),
        input.as_bytes(),
        &mut signature,
    )
    .map_err(|_| "无法使用 Google 服务账号签名")?;
    Ok(format!("{input}.{}", URL_SAFE_NO_PAD.encode(signature)))
}

#[derive(Deserialize)]
struct Response {
    access_token: String,
    expires_in: u64,
}
fn exchange(agent: &ureq::Agent, url: &str, raw: &str) -> Result<Response, String> {
    let post = agent.post(url);
    let mut res = match parse(raw)? {
        Credential::Service {
            client_email,
            private_key,
            ..
        } => {
            let jwt = assertion(&client_email, &private_key)?;
            post.send_form([
                ("grant_type", "urn:ietf:params:oauth:grant-type:jwt-bearer"),
                ("assertion", jwt.as_str()),
            ])
        }
        Credential::User {
            client_id,
            client_secret,
            refresh_token,
            ..
        } => post.send_form([
            ("grant_type", "refresh_token"),
            ("client_id", &client_id),
            ("client_secret", &client_secret),
            ("refresh_token", &refresh_token),
        ]),
    }
    .map_err(|_| "无法连接 Google OAuth 服务，请检查网络")?;
    if !res.status().is_success() {
        return Err(format!(
            "Google 授权失败（HTTP {}），请检查凭证和系统时间",
            res.status().as_u16()
        ));
    }
    res.body_mut()
        .with_config()
        .limit(32 * 1024)
        .read_json::<Response>()
        .ok()
        .filter(|r| !r.access_token.is_empty() && r.expires_in > 0)
        .ok_or_else(|| "Google 未返回有效访问令牌".into())
}

// Serialize refreshes on worker threads so a batch uses one short-lived token.
struct Token {
    id: [u8; 32],
    value: String,
    expires: Instant,
}
static CACHE: Mutex<Option<Token>> = Mutex::new(None);
pub fn access_token(agent: &ureq::Agent, raw: &str) -> Result<String, String> {
    cached(raw, || exchange(agent, TOKEN_URL, raw))
}
fn cached(raw: &str, refresh: impl FnOnce() -> Result<Response, String>) -> Result<String, String> {
    let id: [u8; 32] = Sha256::digest(raw.as_bytes()).into();
    let mut slot = CACHE.lock().map_err(|_| "无法读取令牌缓存")?;
    let now = Instant::now();
    if let Some(t) = slot.as_ref().filter(|t| t.id == id && t.expires > now) {
        return Ok(t.value.clone());
    }
    let res = refresh()?;
    *slot = Some(Token {
        id,
        value: res.access_token.clone(),
        expires: now + Duration::from_secs(res.expires_in.min(3600).saturating_sub(120)),
    });
    Ok(res.access_token)
}

pub fn pick(owner: usize) -> Result<Option<Import>, String> {
    use std::os::windows::ffi::OsStringExt;
    use windows_sys::Win32::UI::Controls::Dialogs::*;
    let mut buf = vec![0u16; 32768];
    let mut dialog = OPENFILENAMEW {
        lStructSize: std::mem::size_of::<OPENFILENAMEW>() as u32,
        hwndOwner: owner as _,
        lpstrFilter: windows_sys::w!("Google Cloud JSON\0*.json\0\0"),
        lpstrTitle: windows_sys::w!("选择 Google Cloud 服务账号或用户凭证"),
        lpstrFile: buf.as_mut_ptr(),
        nMaxFile: buf.len() as u32,
        Flags: OFN_EXPLORER | OFN_FILEMUSTEXIST | OFN_NOCHANGEDIR | OFN_HIDEREADONLY,
        ..Default::default()
    };
    if unsafe { GetOpenFileNameW(&mut dialog) } == 0 {
        return if unsafe { CommDlgExtendedError() } == 0 {
            Ok(None)
        } else {
            Err("无法打开凭证选择窗口".into())
        };
    }
    let end = buf.iter().position(|&v| v == 0).unwrap_or(buf.len());
    let path = std::ffi::OsString::from_wide(&buf[..end]);
    read(Path::new(&path)).map(Some)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{
        io::{BufRead, BufReader, Write},
        net::TcpListener,
    };
    #[test]
    fn global_and_regional_endpoints_cannot_escape_google() {
        assert_eq!(
            endpoint("my-project", "global").unwrap(),
            "https://aiplatform.googleapis.com/v1/projects/my-project/locations/global/endpoints/openapi"
        );
        assert!(
            endpoint("123456", "us-central1")
                .unwrap()
                .starts_with("https://us-central1-aiplatform.googleapis.com/")
        );
        for bad in ["", "abc/def", "a.b", "x?token", "abc@other", "-foo", "foo#"] {
            assert!(endpoint(bad, "global").is_err() && endpoint("test", bad).is_err());
        }
    }
    #[test]
    fn rejects_unsupported_or_invalid_credential_files() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("test.json");
        for input in [
            "{}",
            r#"{"type":"external_account"}"#,
            r#"{"type":"service_account","project_id":"test","client_email":"x@y","private_key":"invalid-fixture"}"#,
        ] {
            std::fs::write(&file, input).unwrap();
            assert!(read(&file).is_err());
        }
    }
    #[test]
    fn cache_reuses_only_unexpired_matching_tokens() {
        fn token(n: u64) -> Result<Response, String> {
            Ok(Response {
                access_token: n.to_string(),
                expires_in: n,
            })
        }
        assert_eq!(cached("a", || token(3600)).unwrap(), "3600");
        assert_eq!(cached("a", || panic!()).unwrap(), "3600");
        assert_eq!(cached("b", || token(10)).unwrap(), "10");
        assert_eq!(cached("b", || token(300)).unwrap(), "300");
    }
    #[test]
    fn refresh_user_at_mock_endpoint_without_following_json_urls() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}/token", listener.local_addr().unwrap());
        let mock = std::thread::spawn(move || {
            let (mut conn, _) = listener.accept().unwrap();
            let mut reader = BufReader::new(&mut conn);
            let mut len = 0;
            loop {
                let mut line = String::new();
                reader.read_line(&mut line).unwrap();
                if line.trim().is_empty() {
                    break;
                }
                if let Some(n) = line.to_lowercase().strip_prefix("content-length:") {
                    len = n.trim().parse().unwrap();
                }
            }
            let mut buf = vec![0; len];
            reader.read_exact(&mut buf).unwrap();
            let form = String::from_utf8(buf).unwrap();
            assert!(
                form.contains("grant_type=refresh_token")
                    && form.contains("client_secret=test%26secret")
                    && form.contains("refresh_token=offline")
            );
            let data = r#"{"access_token":"mock-token","expires_in":3600}"#;
            write!(conn,"HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",data.len(),data).unwrap();
        });
        let raw = r#"{"type":"authorized_user","token_uri":"https://example.invalid","client_id":"test","client_secret":"test&secret","refresh_token":"offline"}"#;
        let agent = ureq::Agent::config_builder()
            .max_redirects(0)
            .proxy(None)
            .build()
            .new_agent();
        assert_eq!(
            exchange(&agent, &url, raw).unwrap().access_token,
            "mock-token"
        );
        mock.join().unwrap();
    }
    #[test]
    #[ignore = "requires PowerShell 7 for ephemeral test key generation"]
    fn service_account_signs_with_a_temporary_key() {
        use std::os::windows::process::CommandExt;
        let out=std::process::Command::new("pwsh.exe")
            .args(["-NoProfile","-NonInteractive","-Command","$rsa=[System.Security.Cryptography.RSA]::Create(2048); $rsa.ExportPkcs8PrivateKeyPem(); $rsa.Dispose()"])
            .creation_flags(0x08000000).output().unwrap();
        assert!(out.status.success());
        let pem = String::from_utf8(out.stdout).unwrap();
        let email = "test@example.invalid";
        let jwt = assertion(email, &pem).unwrap();
        let (payload, sig) = jwt.rsplit_once('.').unwrap();
        let (_, claims) = payload.split_once('.').unwrap();
        let data: serde_json::Value =
            serde_json::from_slice(&URL_SAFE_NO_PAD.decode(claims).unwrap()).unwrap();
        assert_eq!(data["iss"], email);
        assert_eq!(data["aud"], TOKEN_URL);
        assert_eq!(data["scope"], SCOPE);
        let key = signing_key(&pem).unwrap();
        ring::signature::UnparsedPublicKey::new(
            &ring::signature::RSA_PKCS1_2048_8192_SHA256,
            key.public().as_ref(),
        )
        .verify(payload.as_bytes(), &URL_SAFE_NO_PAD.decode(sig).unwrap())
        .unwrap();
    }
}
