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

/// Resolve a CLI target to a sorted list of `insight.json` files. Symlinks are never followed.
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
    let scan = |root: &Path| -> io::Result<Discovery> {
        Ok(Discovery {
            files: if is_real_dir(root) {
                topics_in(root)?
            } else {
                Vec::new()
            },
            root: Some(root.to_path_buf()),
        })
    };
    let one = |f: PathBuf| Discovery {
        files: vec![f],
        root: None,
    };
    let Some(target) = target else {
        return scan(Path::new(DEFAULT_ROOT));
    };
    let meta = fs::symlink_metadata(target)?;
    if meta.file_type().is_symlink() {
        return Err(io::Error::new(
            io::ErrorKind::InvalidInput,
            "refusing to follow a symlink",
        ));
    }
    if meta.is_file() {
        return Ok(one(target.to_path_buf()));
    }
    let single = target.join(INSIGHT_FILE);
    if is_real_file(&single) {
        return Ok(one(single));
    }
    let nested = target.join(DEFAULT_ROOT);
    if is_real_dir(&nested) {
        return scan(&nested);
    }
    scan(target)
}

fn is_real_dir(p: &Path) -> bool {
    fs::symlink_metadata(p).is_ok_and(|m| m.is_dir())
}
fn is_real_file(p: &Path) -> bool {
    fs::symlink_metadata(p).is_ok_and(|m| m.is_file())
}

fn topics_in(root: &Path) -> io::Result<Vec<PathBuf>> {
    let mut out = Vec::new();
    for entry in fs::read_dir(root)? {
        let entry = entry?;
        if entry.file_type()?.is_dir() {
            let f = entry.path().join(INSIGHT_FILE);
            if is_real_file(&f) {
                out.push(f);
            }
        }
    }
    out.sort();
    Ok(out)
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
        let src = match fs::read_to_string(file) {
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
