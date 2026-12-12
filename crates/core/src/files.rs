//! Saving a file the UI made (an annotated image) on the user's machine (BR-X13).
//!
//! Core owns this so every host behaves the same: the browser `<a download>` of a host app drops
//! the file in its own downloads folder without asking. Here the user either picks the place in
//! the OS save dialog (which starts in the folder used last), or the file goes straight to the
//! folder set in Settings, never over an existing file.
//!
//! Dialogs: Linux and BSD through the desktop portal (the picker browsers use, via `rfd`), else
//! `zenity`, `kdialog` or `yad`; Windows through its own dialog (`rfd`); macOS through
//! `osascript`. Without any, the file goes to the folder. Programs get argv, never a shell.

use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::{env, fs};

/// The biggest file the UI may hand over.
pub const MAX_BYTES: usize = 50 * 1024 * 1024;
const NAME_MAX: usize = 120;

#[derive(Debug)]
pub enum PickError {
    /// No dialog on this machine: save to the folder instead.
    Unavailable,
    Failed(String),
}

pub enum Dialog<'a> {
    /// Pick a file to write: suggested name, starting folder.
    Save { name: &'a str, dir: &'a Path },
    /// Pick a folder.
    Folder { dir: &'a Path },
}

// ── Folders and names ─────────────────────────────────────────────────────

fn home() -> Option<PathBuf> {
    env::var_os("HOME")
        .or_else(|| env::var_os("USERPROFILE"))
        .filter(|h| !h.is_empty())
        .map(PathBuf::from)
}

/// The OS downloads folder: `xdg-user-dir DOWNLOAD` on Linux, else `~/Downloads`.
pub fn default_dir() -> PathBuf {
    if cfg!(all(unix, not(target_os = "macos")))
        && let Ok(out) = Command::new("xdg-user-dir")
            .arg("DOWNLOAD")
            .stderr(Stdio::null())
            .output()
    {
        let p = PathBuf::from(String::from_utf8_lossy(&out.stdout).trim());
        // xdg-user-dir answers $HOME when the folder is not set: that is not a downloads folder.
        if out.status.success() && p.is_absolute() && Some(&p) != home().as_ref() {
            return p;
        }
    }
    home().map_or_else(env::temp_dir, |h| h.join("Downloads"))
}

/// The folder a direct save goes to: the one set in Settings while it exists, else the default.
pub fn folder(save_dir: Option<&str>) -> PathBuf {
    match save_dir.map(PathBuf::from) {
        Some(p) if p.is_dir() => p,
        _ => default_dir(),
    }
}

/// `~/Downloads` rather than `/home/me/Downloads`, for messages.
pub fn display(path: &Path) -> String {
    if let Some(h) = home()
        && let Ok(rest) = path.strip_prefix(&h)
    {
        return if rest.as_os_str().is_empty() {
            "~".to_owned()
        } else {
            format!("~/{}", rest.display())
        };
    }
    path.display().to_string()
}

/// A file name the UI suggested, made safe: no folders, no control or reserved characters, no
/// leading dot, at most 120 characters, never empty.
pub fn clean_name(name: &str) -> String {
    let last = name.rsplit(['/', '\\']).next().unwrap_or(name);
    let s: String = last
        .chars()
        .map(|c| {
            if c.is_control() || "<>:\"|?*".contains(c) {
                '_'
            } else {
                c
            }
        })
        .collect();
    let s = s.trim().trim_start_matches('.').trim();
    let s = if s.chars().count() > NAME_MAX {
        // Keep the extension when cutting.
        let (stem, ext) = s
            .rsplit_once('.')
            .filter(|(_, e)| e.len() <= 8)
            .unwrap_or((s, ""));
        let keep = NAME_MAX - ext.len() - usize::from(!ext.is_empty());
        let stem: String = stem.chars().take(keep).collect();
        if ext.is_empty() {
            stem
        } else {
            format!("{stem}.{ext}")
        }
    } else {
        s.to_owned()
    };
    if s.is_empty() {
        "download".to_owned()
    } else {
        s
    }
}

/// `dir/name`, or `name (1).ext`, `name (2).ext`... when taken.
pub fn free_path(dir: &Path, name: &str) -> PathBuf {
    let first = dir.join(name);
    if fs::symlink_metadata(&first).is_err() {
        return first;
    }
    let (stem, ext) = match name.rsplit_once('.') {
        Some((s, e)) if !s.is_empty() => (s, format!(".{e}")),
        _ => (name, String::new()),
    };
    (1..)
        .map(|n| dir.join(format!("{stem} ({n}){ext}")))
        .find(|p| fs::symlink_metadata(p).is_err())
        .expect("some name is free")
}

/// Write `bytes` to `path`. `replace: false` never touches an existing file (a direct save);
/// `true` is for a path the user picked in the dialog, which already asked about replacing.
pub fn write(path: &Path, bytes: &[u8], replace: bool) -> Result<(), String> {
    let mut opts = fs::OpenOptions::new();
    opts.write(true);
    if replace {
        if fs::symlink_metadata(path).is_ok_and(|m| !m.is_file()) {
            return Err(format!("{}: not a regular file", path.display()));
        }
        opts.create(true).truncate(true);
    } else {
        opts.create_new(true);
    }
    let mut f = opts
        .open(path)
        .map_err(|e| format!("{}: {e}", display(path)))?;
    f.write_all(bytes)
        .map_err(|e| format!("{}: {e}", display(path)))
}

// ── Dialogs ───────────────────────────────────────────────────────────────

#[cfg_attr(not(all(unix, not(target_os = "macos"))), allow(dead_code))]
fn on_path(program: &str) -> bool {
    env::var_os("PATH").is_some_and(|p| env::split_paths(&p).any(|d| d.join(program).is_file()))
}

/// Whether a save dialog can open here (the settings page says so when it cannot).
pub fn has_dialog() -> bool {
    #[cfg(all(unix, not(target_os = "macos")))]
    return has_portal() || ["zenity", "kdialog", "yad"].iter().any(|p| on_path(p));
    #[cfg(not(all(unix, not(target_os = "macos"))))]
    return cfg!(any(target_os = "macos", windows));
}

/// Open the dialog and wait for the user. `Ok(None)`: they cancelled.
pub fn pick(dialog: &Dialog, title: &str) -> Result<Option<PathBuf>, PickError> {
    #[cfg(target_os = "macos")]
    return osascript(dialog, title);
    #[cfg(windows)]
    return Ok(rfd_dialog(dialog, title));
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        if has_portal() {
            return Ok(rfd_dialog(dialog, title));
        }
        for tool in ["zenity", "kdialog", "yad"] {
            if on_path(tool) {
                return cli_dialog(tool, dialog, title);
            }
        }
        Err(PickError::Unavailable)
    }
    #[cfg(not(any(unix, windows)))]
    {
        let _ = (dialog, title);
        Err(PickError::Unavailable)
    }
}

/// Whether the desktop portal offers a file chooser (asked once per process).
#[cfg(all(unix, not(target_os = "macos")))]
fn has_portal() -> bool {
    static PORTAL: std::sync::OnceLock<bool> = std::sync::OnceLock::new();
    *PORTAL.get_or_init(|| {
        on_path("gdbus")
            && Command::new("gdbus")
                .args([
                    "introspect",
                    "--session",
                    "--dest",
                    "org.freedesktop.portal.Desktop",
                    "--object-path",
                    "/org/freedesktop/portal/desktop",
                ])
                .stdin(Stdio::null())
                .stderr(Stdio::null())
                .output()
                .is_ok_and(|o| {
                    o.status.success()
                        && String::from_utf8_lossy(&o.stdout)
                            .contains("org.freedesktop.portal.FileChooser")
                })
    })
}

/// The portal (Linux/BSD) or the native dialog (Windows), through `rfd`. `None`: cancelled.
#[cfg(any(windows, all(unix, not(target_os = "macos"))))]
fn rfd_dialog(dialog: &Dialog, title: &str) -> Option<PathBuf> {
    match dialog {
        Dialog::Save { name, dir } => rfd::FileDialog::new()
            .set_title(title)
            .set_directory(dir)
            .set_file_name(*name)
            .save_file(),
        Dialog::Folder { dir } => rfd::FileDialog::new()
            .set_title(title)
            .set_directory(dir)
            .pick_folder(),
    }
}

#[cfg(all(unix, not(target_os = "macos")))]
fn cli_dialog(tool: &str, dialog: &Dialog, title: &str) -> Result<Option<PathBuf>, PickError> {
    let mut cmd = Command::new(tool);
    match (tool, dialog) {
        ("kdialog", Dialog::Save { name, dir }) => {
            cmd.args(["--title", title, "--getsavefilename"])
                .arg(dir.join(name));
        }
        ("kdialog", Dialog::Folder { dir }) => {
            cmd.args(["--title", title, "--getexistingdirectory"])
                .arg(dir);
        }
        // zenity and yad share these flags, but yad's dialog is `--file`.
        (_, Dialog::Save { name, dir }) => {
            let kind = if tool == "yad" {
                "--file"
            } else {
                "--file-selection"
            };
            cmd.args([kind, "--save", "--confirm-overwrite", "--title", title])
                .arg(format!("--filename={}", dir.join(name).display()));
        }
        (_, Dialog::Folder { dir }) => {
            let kind = if tool == "yad" {
                "--file"
            } else {
                "--file-selection"
            };
            cmd.args([kind, "--directory", "--title", title])
                .arg(format!("--filename={}/", dir.display()));
        }
    }
    let out = cmd
        .stdin(Stdio::null())
        .stderr(Stdio::null())
        .output()
        .map_err(|_| PickError::Unavailable)?;
    let path = String::from_utf8_lossy(&out.stdout).trim().to_owned();
    // Cancel exits non-zero with nothing printed.
    if !out.status.success() || path.is_empty() {
        return Ok(None);
    }
    Ok(Some(PathBuf::from(path)))
}

/// AppleScript string literal.
#[cfg(target_os = "macos")]
fn as_str(s: &str) -> String {
    format!("\"{}\"", s.replace('\\', "\\\\").replace('"', "\\\""))
}

#[cfg(target_os = "macos")]
fn osascript(dialog: &Dialog, title: &str) -> Result<Option<PathBuf>, PickError> {
    let script = match dialog {
        Dialog::Save { name, dir } => format!(
            "POSIX path of (choose file name with prompt {} default name {} default location (POSIX file {}))",
            as_str(title),
            as_str(name),
            as_str(&dir.to_string_lossy())
        ),
        Dialog::Folder { dir } => format!(
            "POSIX path of (choose folder with prompt {} default location (POSIX file {}))",
            as_str(title),
            as_str(&dir.to_string_lossy())
        ),
    };
    let out = Command::new("osascript")
        .args(["-e", &script])
        .stdin(Stdio::null())
        .output()
        .map_err(|_| PickError::Unavailable)?;
    let path = String::from_utf8_lossy(&out.stdout).trim().to_owned();
    // "User canceled" is error -128.
    if !out.status.success() || path.is_empty() {
        return Ok(None);
    }
    Ok(Some(PathBuf::from(path)))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_are_made_safe() {
        assert_eq!(clean_name("image-annotated.png"), "image-annotated.png");
        assert_eq!(clean_name("../../etc/passwd"), "passwd");
        assert_eq!(clean_name("C:\\x\\a.png"), "a.png");
        assert_eq!(clean_name(".bashrc"), "bashrc");
        assert_eq!(clean_name("a\nb?.png"), "a_b_.png");
        assert_eq!(clean_name("   "), "download");
        let long = format!("{}.png", "x".repeat(300));
        let c = clean_name(&long);
        assert_eq!(c.chars().count(), 120);
        assert!(c.ends_with(".png"));
    }

    #[test]
    fn a_direct_save_never_replaces_a_file() {
        let d = tempfile::tempdir().unwrap();
        let p = free_path(d.path(), "a.png");
        write(&p, b"1", false).unwrap();
        let q = free_path(d.path(), "a.png");
        assert_eq!(q.file_name().unwrap(), "a (1).png");
        write(&q, b"2", false).unwrap();
        assert_eq!(
            free_path(d.path(), "a.png").file_name().unwrap(),
            "a (2).png"
        );
        assert!(write(&p, b"3", false).is_err(), "create_new");
        write(&p, b"3", true).unwrap();
        assert_eq!(fs::read(&p).unwrap(), b"3");
        assert_eq!(free_path(d.path(), "README").file_name().unwrap(), "README");
    }

    #[test]
    fn folders_and_labels() {
        let d = tempfile::tempdir().unwrap();
        let s = d.path().to_string_lossy().into_owned();
        assert_eq!(folder(Some(&s)), d.path());
        assert_eq!(folder(Some("/no/such/folder")), default_dir());
        if let Some(h) = home() {
            assert_eq!(display(&h.join("Downloads")), "~/Downloads");
        }
        assert_eq!(display(Path::new("/tmp/x")), "/tmp/x");
    }
}
