//! User-scoped Windows protection for credentials stored with Slint settings.
use base64::{Engine, engine::general_purpose::STANDARD};
use windows_sys::Win32::{
    Foundation::LocalFree,
    Security::Cryptography::{
        CRYPT_INTEGER_BLOB, CRYPTPROTECT_UI_FORBIDDEN, CryptProtectData, CryptUnprotectData,
    },
};

fn blob(bytes: &[u8]) -> CRYPT_INTEGER_BLOB {
    CRYPT_INTEGER_BLOB {
        cbData: bytes.len() as u32,
        pbData: bytes.as_ptr().cast_mut(),
    }
}

fn transform(input: &[u8], scope: &str, protect: bool) -> Result<Vec<u8>, String> {
    if input.is_empty() || input.len() > 65536 || scope.len() > 8192 {
        return Err("密钥或接口长度无效".into());
    }
    let source = blob(input);
    let context = blob(scope.as_bytes());
    let mut out = CRYPT_INTEGER_BLOB::default();
    // Both input buffers remain alive for this synchronous DPAPI call.
    unsafe {
        let ok = if protect {
            CryptProtectData(
                &source,
                std::ptr::null(),
                &context,
                std::ptr::null(),
                std::ptr::null(),
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut out,
            )
        } else {
            CryptUnprotectData(
                &source,
                std::ptr::null_mut(),
                &context,
                std::ptr::null(),
                std::ptr::null(),
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut out,
            )
        };
        if ok == 0 || out.pbData.is_null() {
            return Err("Windows 无法读取或保护密钥，请重新填写".into());
        }
        let buf = std::slice::from_raw_parts_mut(out.pbData, out.cbData as usize);
        let result = buf.to_vec();
        for b in buf {
            std::ptr::write_volatile(b, 0);
        }
        LocalFree(out.pbData.cast());
        Ok(result)
    }
}

pub fn seal(key: &str, scope: &str) -> Result<String, String> {
    Ok(STANDARD.encode(transform(key.as_bytes(), scope, true)?))
}
pub fn open(encoded: &str, scope: &str) -> Result<String, String> {
    let data = STANDARD.decode(encoded).map_err(|_| "密钥格式无效")?;
    String::from_utf8(transform(&data, scope, false)?).map_err(|_| "无法读取密钥".into())
}

#[cfg(test)]
mod tests {
    #[test]
    fn key_only_works_for_the_saved_endpoint() {
        let sealed = super::seal("fixture-secret", "endpoint-a").unwrap();
        assert_ne!(sealed, "fixture-secret");
        assert_eq!(
            super::open(&sealed, "endpoint-a").unwrap(),
            "fixture-secret"
        );
        assert!(super::open(&sealed, "endpoint-b").is_err());
    }
}
