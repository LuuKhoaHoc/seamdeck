//! Find `insight.json` files and validate them together (cross-file rule: BR-Q02).

use std::collections::HashMap;
use std::fs;
use std::io;
use std::path::{Path, PathBuf};

use crate::diagnostic::Diagnostic;
use crate::model::Insight;
use crate::validate::{Parsed, validate_source};

pub const INSIGHT_FILE: &str = "insight.json";
/// Default root, relative to the repo root.
pub const DEFAULT_ROOT: &str = "docs/insights";
/// Every file seamdeck reads below the root is at most this large (BR-I03).
pub const MAX_FILE_BYTES: u64 = 2 * 1024 * 1024;

/// What a CLI target resolved to.
#[derive(Debug, Default)]
pub struct Discovery {
    /// Sorted `insight.json` files that exist now.
    pub files: Vec<PathBuf>,
    /// The insights root that was scanned (`<root>/*/insight.json`), when the target was a
    /// directory scan. `None` for a single file or a single topic dir. `--against` uses it to
    /// find topic files that existed at the ref but are gone now (S7). May not exist on disk.
    pub root: Option<PathBuf>,
}

/// Resolve a CLI target to a sorted list of `insight.json` files.
///
/// Symlinks are never followed (BR-I02): the target itself, every directory seamdeck adds
/// below it (`docs`, `docs/insights`, topic dirs) and every `insight.json` must be real. A
/// symlink anywhere on that path is an error, not a silent skip. Ancestors of the target are the
/// caller's choice and are not inspected. The tree is assumed not to change while scanning;
/// the final open of each file is still no-follow (see [`read_insight`]).
///
/// - `None`: `docs/insights/*/insight.json` under the current directory (may be empty).
/// - a file: that file.
/// - a directory containing `insight.json`: that topic.
/// - a directory containing `docs/insights/`: every topic below it.
/// - any other directory: treated as an insights root (`<dir>/*/insight.json`).
pub fn discover(target: Option<&Path>) -> io::Result<Vec<PathBuf>> {
    discover_scope(target).map(|d| d.files)
}

/// Like [`discover`], also returning the scanned insights root.
pub fn discover_scope(target: Option<&Path>) -> io::Result<Discovery> {
    // `root` = `base/rel`; every component of `rel` must be a real dir (or the scan is empty).
    let scan = |base: &Path, rel: &Path, root: PathBuf| -> io::Result<Discovery> {
        Ok(Discovery {
            files: if real_dir_below(base, rel)? {
                topics_in(&root)?
            } else {
                Vec::new()
            },
            root: Some(root),
        })
    };
    let one = |f: PathBuf| Discovery {
        files: vec![f],
        root: None,
    };
    let Some(target) = target else {
        return scan(
            Path::new("."),
            Path::new(DEFAULT_ROOT),
            PathBuf::from(DEFAULT_ROOT),
        );
    };
    let meta = fs::symlink_metadata(target)?;
    if meta.file_type().is_symlink() {
        return Err(symlink_error(target));
    }
    if meta.is_file() {
        return Ok(one(target.to_path_buf()));
    }
    let single = target.join(INSIGHT_FILE);
    if real_file(&single)? {
        return Ok(one(single));
    }
    if real_dir_below(target, Path::new(DEFAULT_ROOT))? {
        return scan(target, Path::new(DEFAULT_ROOT), target.join(DEFAULT_ROOT));
    }
    scan(target, Path::new(""), target.to_path_buf())
}

fn symlink_error(p: &Path) -> io::Error {
    io::Error::new(
        io::ErrorKind::InvalidInput,
        format!("refusing to follow a symlink: {}", p.display()),
    )
}

/// `Ok(true)`: every component of `rel` below `base` is a real directory. `Ok(false)`: one is
/// missing or not a directory. `Err`: one is a symlink.
pub(crate) fn real_dir_below(base: &Path, rel: &Path) -> io::Result<bool> {
    let mut p = base.to_path_buf();
    for c in rel.components() {
        p.push(c);
        match fs::symlink_metadata(&p) {
            Ok(m) if m.file_type().is_symlink() => return Err(symlink_error(&p)),
            Ok(m) if m.is_dir() => {}
            Ok(_) => return Ok(false),
            Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(false),
            Err(e) => return Err(e),
        }
    }
    Ok(true)
}

/// `Ok(true)`: a regular file. `Ok(false)`: absent or not a file. `Err`: a symlink.
fn real_file(p: &Path) -> io::Result<bool> {
    match fs::symlink_metadata(p) {
        Ok(m) if m.file_type().is_symlink() => Err(symlink_error(p)),
        Ok(m) => Ok(m.is_file()),
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(false),
        Err(e) => Err(e),
    }
}

fn topics_in(root: &Path) -> io::Result<Vec<PathBuf>> {
    let mut out = Vec::new();
    for entry in fs::read_dir(root)? {
        let entry = entry?;
        let kind = entry.file_type()?;
        if kind.is_symlink() {
            return Err(symlink_error(&entry.path()));
        }
        if kind.is_dir() {
            let f = entry.path().join(INSIGHT_FILE);
            if real_file(&f)? {
                out.push(f);
            }
        }
    }
    out.sort();
    Ok(out)
}

/// Read an `insight.json` without following a symlink at the last component, even if the file
/// was swapped for a link after discovery (`O_NOFOLLOW` on Unix; elsewhere a re-check).
pub fn read_insight(p: &Path) -> io::Result<String> {
    String::from_utf8(read_limited(p)?)
        .map_err(|_| io::Error::new(io::ErrorKind::InvalidData, "not UTF-8 text"))
}

/// Read a file below the root: no symlink at the last component, at most [`MAX_FILE_BYTES`].
pub fn read_limited(p: &Path) -> io::Result<Vec<u8>> {
    #[cfg(unix)]
    let file = {
        use std::os::unix::fs::OpenOptionsExt;
        fs::OpenOptions::new()
            .read(true)
            .custom_flags(libc::O_NOFOLLOW)
            .open(p)
            .map_err(|e| {
                if e.raw_os_error() == Some(libc::ELOOP) {
                    symlink_error(p)
                } else {
                    e
                }
            })?
    };
    #[cfg(not(unix))]
    let file = {
        if fs::symlink_metadata(p)?.file_type().is_symlink() {
            return Err(symlink_error(p));
        }
        fs::File::open(p)?
    };
    let len = file.metadata()?.len();
    if len > MAX_FILE_BYTES {
        return Err(io::Error::other(format!(
            "file is {:.1} MB, larger than the 2 MB limit (BR-I03)",
            len as f64 / 1048576.0
        )));
    }
    let mut buf = Vec::with_capacity(len as usize);
    io::Read::read_to_end(&mut io::Read::take(file, MAX_FILE_BYTES + 1), &mut buf)?;
    if buf.len() as u64 > MAX_FILE_BYTES {
        return Err(io::Error::other(
            "file grew past the 2 MB limit while reading (BR-I03)",
        ));
    }
    Ok(buf)
}

#[derive(Debug, Default)]
pub struct Report {
    /// Valid topics, in file order.
    pub topics: Vec<(PathBuf, Insight)>,
    /// Files with at least one error (including a duplicate topic id).
    pub invalid_files: usize,
    /// Errors and warnings, in file order.
    pub diagnostics: Vec<Diagnostic>,
}

impl Report {
    pub fn check_count(&self) -> usize {
        self.topics.iter().map(|(_, t)| t.checks.len()).sum()
    }
    pub fn retired_count(&self) -> usize {
        self.topics
            .iter()
            .flat_map(|(_, t)| &t.checks)
            .filter(|c| c.retired == Some(true))
            .count()
    }
    pub fn error_count(&self) -> usize {
        self.diagnostics.iter().filter(|d| d.is_error()).count()
    }
    pub fn warning_count(&self) -> usize {
        self.diagnostics.len() - self.error_count()
    }
    /// No errors. Warnings do not count (S5, S7).
    pub fn is_ok(&self) -> bool {
        self.error_count() == 0
    }
}

/// Validate every file; topic ids must be unique across the set (BR-Q02).
pub fn validate_files(files: &[PathBuf]) -> Report {
    let mut report = Report::default();
    let mut topic_owner: HashMap<String, PathBuf> = HashMap::new();

    for file in files {
        let src = match read_insight(file) {
            Ok(s) => s,
            Err(e) => {
                report.invalid_files += 1;
                report
                    .diagnostics
                    .push(Diagnostic::new(file, "", "io", e.to_string()));
                continue;
            }
        };
        match validate_source(file, &src) {
            Err(diags) => {
                report.invalid_files += 1;
                report.diagnostics.extend(diags);
            }
            Ok(Parsed {
                insight: doc,
                warnings,
            }) => {
                report.diagnostics.extend(warnings);
                if let Some(first) = topic_owner.get(&doc.topic) {
                    report.invalid_files += 1;
                    report.diagnostics.push(Diagnostic::new(
                        file,
                        "/topic",
                        "BR-Q02",
                        format!(
                            "topic `{}` is already used by {}",
                            doc.topic,
                            first.display()
                        ),
                    ));
                } else {
                    topic_owner.insert(doc.topic.clone(), file.clone());
                    report.topics.push((file.clone(), doc));
                }
            }
        }
    }
    report
}
