//! Attach an image to a comment (BR-W10): the bytes go to the tracker's own upload API and the
//! reply is the Markdown that shows it. Core builds every request itself: the UI names a saved
//! connection and hands over bytes, never a local path, a URL or a token.
//!
//! * GitLab: `POST projects/:id/uploads` (multipart). Through `glab api --form file=@<path>`, the
//!   path being a private temporary copy core just wrote; or HTTP with the connection's token.
//! * Linear: `fileUpload` returns a signed storage URL; the bytes are PUT there without the token.
//! * GitHub: no public API attaches files to comments, so it is refused with that reason.

use std::path::PathBuf;

use serde_json::{Value, json};

use super::WorkError;
use super::config::{Connection, Platform, Via};
use super::guard::{Access, CliCall};
use super::transport::{agent, clip, read_token, run_checked};

/// Bigger images are refused before anything is sent (GitLab's default limit is larger).
pub const MAX_BYTES: usize = 10 * 1024 * 1024;

/// What a comment embeds: `![name](url)`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Uploaded {
    pub markdown: String,
    pub url: String,
}

/// The image types a tracker renders inline, by their first bytes (the name and the claimed type
/// are not trusted).
pub fn sniff(bytes: &[u8]) -> Option<(&'static str, &'static str)> {
    if bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
        Some(("image/png", "png"))
    } else if bytes.starts_with(&[0xFF, 0xD8, 0xFF]) {
        Some(("image/jpeg", "jpg"))
    } else if bytes.starts_with(b"GIF87a") || bytes.starts_with(b"GIF89a") {
        Some(("image/gif", "gif"))
    } else if bytes.len() >= 12 && &bytes[..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        Some(("image/webp", "webp"))
    } else {
        None
    }
}

/// A file name safe for a URL and a temporary file: ASCII letters, digits, `.`, `_`, `-`, with
/// the extension of its real type.
pub fn clean_name(name: &str, ext: &str) -> String {
    let base = name.rsplit(['/', '\\']).next().unwrap_or("");
    let stem = match base.rsplit_once('.') {
        Some((s, _)) if !s.is_empty() => s,
        _ => base,
    };
    let mut s = String::new();
    for c in stem.chars().map(fold) {
        let c = if c.is_ascii_alphanumeric() || c == '_' || c == '-' {
            c
        } else {
            '-'
        };
        if !(c == '-' && s.ends_with('-')) && s.len() < 60 {
            s.push(c);
        }
    }
    s = s.trim_matches('-').to_owned();
    if s.is_empty() {
        s = "image".into();
    }
    format!("{s}.{ext}")
}

/// `https://host`, or `http://` for a loopback mock tracker (the guard allows the same, AC-X01).
fn origin(host: &str) -> String {
    let name = host.rsplit_once(':').map_or(host, |(n, _)| n);
    let loopback = matches!(name, "localhost" | "127.0.0.1" | "[::1]");
    format!("{}://{host}", if loopback { "http" } else { "https" })
}

/// Latin letters with marks (Vietnamese, French...) as plain ASCII: "Ảnh chụp" → "Anh chup".
fn fold(c: char) -> char {
    const GROUPS: [(&str, char); 14] = [
        ("àáạảãâầấậẩẫăằắặẳẵäå", 'a'),
        ("ÀÁẠẢÃÂẦẤẬẨẪĂẰẮẶẲẴÄÅ", 'A'),
        ("èéẹẻẽêềếệểễë", 'e'),
        ("ÈÉẸẺẼÊỀẾỆỂỄË", 'E'),
        ("ìíịỉĩïî", 'i'),
        ("ÌÍỊỈĨÏÎ", 'I'),
        ("òóọỏõôồốộổỗơờớợởỡö", 'o'),
        ("ÒÓỌỎÕÔỒỐỘỔỖƠỜỚỢỞỠÖ", 'O'),
        ("ùúụủũưừứựửữüû", 'u'),
        ("ÙÚỤỦŨƯỪỨỰỬỮÜÛ", 'U'),
        ("ỳýỵỷỹÿ", 'y'),
        ("ỲÝỴỶỸ", 'Y'),
        ("đç", 'd'),
        ("ĐÇ", 'D'),
    ];
    if c.is_ascii() {
        return c;
    }
    GROUPS
        .iter()
        .find(|(set, _)| set.contains(c))
        .map_or(c, |&(_, to)| to)
}

/// A GitLab project id or `group/sub/project` path, as one API path segment.
fn project_segment(p: &str) -> Result<String, WorkError> {
    let ok = !p.is_empty()
        && p.len() <= 255
        && !p.split('/').any(|s| s.is_empty() || s == "." || s == "..")
        && p.chars()
            .all(|c| c.is_ascii_alphanumeric() || "._-/".contains(c));
    if !ok {
        return Err(WorkError::Invalid(format!(
            "\"{p}\" is not a GitLab project"
        )));
    }
    Ok(p.replace('/', "%2F"))
}

/// Upload `bytes` for a comment through connection `conn`. `project` is the GitLab project the
/// comment belongs to (unused for Linear).
pub fn upload(
    conn: &Connection,
    access: Access,
    project: &str,
    name: &str,
    bytes: &[u8],
) -> Result<Uploaded, WorkError> {
    if access == Access::ReadOnly {
        return Err(WorkError::Permission(
            "Read-only: this host may only read. Turn on work.write for it to attach images".into(),
        ));
    }
    if bytes.len() > MAX_BYTES {
        return Err(WorkError::Invalid("the image is bigger than 10 MiB".into()));
    }
    let (mime, ext) = sniff(bytes).ok_or_else(|| {
        WorkError::Invalid("only PNG, JPEG, GIF or WebP images can be attached".into())
    })?;
    let name = clean_name(name, ext);
    match conn.platform {
        Platform::Github => Err(WorkError::Invalid(
            "GitHub has no API to attach files to a comment; paste a link to the image instead"
                .into(),
        )),
        Platform::Gitlab => {
            let endpoint = format!("projects/{}/uploads", project_segment(project)?);
            let reply = match conn.via {
                Via::Cli => gitlab_cli(&conn.host, &endpoint, &name, bytes)?,
                Via::Token => {
                    let url = format!("{}/api/v4/{endpoint}", origin(conn.api_host()));
                    let token = read_token(&conn.token_env)?;
                    multipart(&url, &token, &name, mime, bytes)?
                }
            };
            let v: Value = serde_json::from_slice(&reply).map_err(|_| {
                WorkError::Failed("GitLab did not answer the upload with JSON".into())
            })?;
            let markdown = v["markdown"].as_str().unwrap_or_default().to_owned();
            let url = v["url"].as_str().unwrap_or_default().to_owned();
            if markdown.is_empty() {
                return Err(WorkError::Failed(
                    "GitLab did not return the image's Markdown".into(),
                ));
            }
            Ok(Uploaded { markdown, url })
        }
        Platform::Linear => linear(&conn.token_env, &name, mime, bytes),
    }
}

/// `glab api -X POST <endpoint> --form file=@<private copy>`: glab names the part after the file.
fn gitlab_cli(host: &str, endpoint: &str, name: &str, bytes: &[u8]) -> Result<Vec<u8>, WorkError> {
    let dir = private_dir()?;
    let file = dir.0.join(name);
    std::fs::write(&file, bytes)
        .map_err(|e| WorkError::Failed(format!("could not stage the image: {e}")))?;
    let mut args: Vec<String> = vec!["api".into()];
    if !host.is_empty() {
        super::guard::check_host(host)?;
        args.extend(["--hostname".into(), host.into()]);
    }
    args.extend([
        "-X".into(),
        "POST".into(),
        endpoint.into(),
        "--form".into(),
        format!("file=@{}", file.display()),
    ]);
    let call = CliCall {
        method: "POST".into(),
        writes: true,
        stdin_body: false,
    };
    run_checked("glab", &args, None, &call).map_err(|e| match e {
        WorkError::Failed(m) if m.contains("unknown flag: --form") => WorkError::Failed(
            "this glab cannot upload files (no --form); update glab to 1.50 or later".into(),
        ),
        other => other,
    })
}

/// A directory only this user can read, removed when dropped.
struct TempDir(PathBuf);

impl Drop for TempDir {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

fn private_dir() -> Result<TempDir, WorkError> {
    let mut raw = [0u8; 8];
    getrandom::fill(&mut raw).map_err(|e| WorkError::Failed(format!("no randomness: {e}")))?;
    let hex: String = raw.iter().map(|b| format!("{b:02x}")).collect();
    let dir = std::env::temp_dir().join(format!("seamdeck-upload-{hex}"));
    let b = &mut std::fs::DirBuilder::new();
    #[cfg(unix)]
    {
        use std::os::unix::fs::DirBuilderExt;
        b.mode(0o700);
    }
    b.create(&dir)
        .map_err(|e| WorkError::Failed(format!("could not stage the image: {e}")))?;
    Ok(TempDir(dir))
}

fn boundary() -> String {
    let mut raw = [0u8; 12];
    let _ = getrandom::fill(&mut raw);
    format!(
        "seamdeck{}",
        raw.iter().map(|b| format!("{b:02x}")).collect::<String>()
    )
}

/// One `file` part of `multipart/form-data`.
pub fn multipart_body(boundary: &str, name: &str, mime: &str, bytes: &[u8]) -> Vec<u8> {
    let mut body = format!(
        "--{boundary}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"{name}\"\r\nContent-Type: {mime}\r\n\r\n"
    )
    .into_bytes();
    body.extend_from_slice(bytes);
    body.extend_from_slice(format!("\r\n--{boundary}--\r\n").as_bytes());
    body
}

fn multipart(
    url: &str,
    token: &str,
    name: &str,
    mime: &str,
    bytes: &[u8],
) -> Result<Vec<u8>, WorkError> {
    let b = boundary();
    let body = multipart_body(&b, name, mime, bytes);
    let res = agent()
        .post(url)
        .header("PRIVATE-TOKEN", token)
        .header("Accept", "application/json")
        .header(
            "Content-Type",
            &format!("multipart/form-data; boundary={b}"),
        )
        .send(&body[..]);
    reply(res, Some(token))
}

fn reply(
    res: Result<ureq::http::Response<ureq::Body>, ureq::Error>,
    token: Option<&str>,
) -> Result<Vec<u8>, WorkError> {
    let fail = |e: ureq::Error| WorkError::Failed(format!("upload failed: {e}"));
    let mut res = res.map_err(fail)?;
    let status = res.status().as_u16();
    let bytes = res
        .body_mut()
        .with_config()
        .limit(1024 * 1024)
        .read_to_vec()
        .map_err(fail)?;
    if (200..300).contains(&status) {
        return Ok(bytes);
    }
    let mut text = String::from_utf8_lossy(&bytes).into_owned();
    if let Some(t) = token {
        text = text.replace(t, "***");
    }
    Err(WorkError::Failed(format!(
        "HTTP {status}: {}",
        clip(&text, 400)
    )))
}

/// Linear: ask for a signed upload URL, PUT the bytes there (no token), embed the asset URL.
fn linear(token_env: &str, name: &str, mime: &str, bytes: &[u8]) -> Result<Uploaded, WorkError> {
    let token = read_token(token_env)?;
    let q = "mutation($ct: String!, $fn: String!, $size: Int!) { fileUpload(contentType: $ct, filename: $fn, size: $size) { success uploadFile { uploadUrl assetUrl headers { key value } } } }";
    let body =
        json!({"query": q, "variables": {"ct": mime, "fn": name, "size": bytes.len()}}).to_string();
    let res = agent()
        .post("https://api.linear.app/graphql")
        .header("Authorization", &token)
        .header("Content-Type", "application/json")
        .send(body.as_bytes());
    let v: Value = serde_json::from_slice(&reply(res, Some(&token))?)
        .map_err(|_| WorkError::Failed("Linear did not answer with JSON".into()))?;
    if let Some(e) = v["errors"][0]["message"].as_str() {
        return Err(WorkError::Failed(format!("Linear: {}", clip(e, 300))));
    }
    let f = &v["data"]["fileUpload"]["uploadFile"];
    let (Some(put), Some(asset)) = (f["uploadUrl"].as_str(), f["assetUrl"].as_str()) else {
        return Err(WorkError::Failed(
            "Linear did not return an upload URL".into(),
        ));
    };
    if !put.starts_with("https://") || !asset.starts_with("https://") {
        return Err(WorkError::Failed(
            "Linear returned a non-https upload URL".into(),
        ));
    }
    let mut req = agent()
        .put(put)
        .header("Content-Type", mime)
        .header("Cache-Control", "public, max-age=31536000");
    for h in f["headers"].as_array().into_iter().flatten() {
        if let (Some(k), Some(val)) = (h["key"].as_str(), h["value"].as_str())
            && !k.eq_ignore_ascii_case("authorization")
        {
            req = req.header(k, val);
        }
    }
    reply(req.send(bytes), None)?;
    Ok(Uploaded {
        markdown: format!("![{name}]({asset})"),
        url: asset.to_owned(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_types_and_projects() {
        assert_eq!(sniff(b"\x89PNG\r\n\x1a\nrest"), Some(("image/png", "png")));
        assert_eq!(sniff(b"RIFF\0\0\0\0WEBPVP8 "), Some(("image/webp", "webp")));
        assert_eq!(sniff(b"<svg onload=x>"), None);
        assert_eq!(
            clean_name("../../Ảnh chụp màn hình.PNG", "png"),
            "Anh-chup-man-hinh.png"
        );
        assert_eq!(clean_name("Đã xong (1).jpg", "jpg"), "Da-xong-1.jpg");
        assert_eq!(clean_name("截图.png", "png"), "image.png");
        assert_eq!(clean_name("shot.jpeg", "png"), "shot.png");
        assert_eq!(clean_name("", "gif"), "image.gif");
        assert_eq!(project_segment("grp/sub/app").unwrap(), "grp%2Fsub%2Fapp");
        assert_eq!(project_segment("42").unwrap(), "42");
        assert!(project_segment("../x").is_err());
        assert!(project_segment("a?b=1").is_err());
        let body = multipart_body("B", "a.png", "image/png", b"xy");
        assert_eq!(
            String::from_utf8(body).unwrap(),
            "--B\r\nContent-Disposition: form-data; name=\"file\"; filename=\"a.png\"\r\nContent-Type: image/png\r\n\r\nxy\r\n--B--\r\n"
        );
    }

    #[test]
    fn refused_before_anything_is_sent() {
        let conn = |platform| Connection {
            id: "c".into(),
            name: "c".into(),
            platform,
            via: Via::Cli,
            host: String::new(),
            token_env: String::new(),
        };
        let png = b"\x89PNG\r\n\x1a\n....";
        let ro = upload(
            &conn(Platform::Gitlab),
            Access::ReadOnly,
            "a/b",
            "x.png",
            png,
        );
        assert!(matches!(ro, Err(WorkError::Permission(_))));
        let gh = upload(&conn(Platform::Github), Access::Write, "a/b", "x.png", png);
        assert!(matches!(gh, Err(WorkError::Invalid(m)) if m.contains("GitHub has no API")));
        let svg = upload(
            &conn(Platform::Gitlab),
            Access::Write,
            "a/b",
            "x.svg",
            b"<svg/>",
        );
        assert!(matches!(svg, Err(WorkError::Invalid(_))));
        let big = vec![0u8; MAX_BYTES + 1];
        assert!(upload(&conn(Platform::Gitlab), Access::Write, "a/b", "x.png", &big).is_err());
        let bad = upload(
            &conn(Platform::Gitlab),
            Access::Write,
            "../etc",
            "x.png",
            png,
        );
        assert!(matches!(bad, Err(WorkError::Invalid(_))));
    }
}
