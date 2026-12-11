//! `--against <git-ref>`: compare check ids with the same file at a ref (BR-Q01, AC-Q09, S7).
//!
//! - an id that is gone: error (also when the id was `retired`: ids are kept forever);
//! - a whole topic file that is gone: error for every id it had (unless the id lives on in
//!   another current file);
//! - an id now carrying different text: warning `check-text-changed`. Text is compared after
//!   whitespace normalisation (trim + collapse every whitespace run into one space), so
//!   reformatting never warns.
//!
//! Git is called with `std::process::Command` and an argv, never through a shell.

use std::collections::{HashMap, HashSet};
use std::path::{Component, Path, PathBuf};
use std::process::{Command, Stdio};

use serde_json::Value;

use crate::diagnostic::Diagnostic;
use crate::scan::INSIGHT_FILE;

const RULE: &str = "BR-Q01";
const TEXT_CHANGED: &str = "check-text-changed";

/// Compare every file in `files` with itself at `git_ref`. When `root` is the insights
/// directory that was scanned (see [`crate::scan::Discovery::root`]), topic files that existed
/// at the ref under it but are gone now are reported too.
///
/// `Err` is a usage/environment problem (not a git repo, unknown ref); `Ok(diags)` lists
/// every vanished id (errors) and every reused id (warnings).
pub fn check_against(
    files: &[PathBuf],
    root: Option<&Path>,
    git_ref: &str,
) -> Result<Vec<Diagnostic>, String> {
    if git_ref.is_empty() || git_ref.starts_with('-') {
        return Err(format!("invalid git ref `{git_ref}`"));
    }
    let mut diags = Vec::new();
    // toplevel -> resolved commit sha
    let mut repos: HashMap<PathBuf, String> = HashMap::new();
    let mut current_ids: HashSet<String> = HashSet::new();

    for file in files {
        let canon = file
            .canonicalize()
            .map_err(|e| format!("{}: {e}", file.display()))?;
        let dir = canon.parent().unwrap_or(Path::new("."));
        let top =
            toplevel(dir, git_ref, &mut repos).map_err(|e| format!("{}: {e}", file.display()))?;
        let sha = repos[&top].clone();
        let rel = git_path(
            canon
                .strip_prefix(&top)
                .map_err(|_| format!("{} is outside its repository", file.display()))?,
        )?;

        // Loose read of the new side: ids are compared even if the rest of a file is invalid.
        let new = std::fs::read_to_string(file)
            .ok()
            .and_then(|s| serde_json::from_str::<Value>(&s).ok());
        if let Some(new) = &new {
            current_ids.extend(checks(new).filter_map(|(id, _)| id.map(str::to_owned)));
        }

        // New file at this ref: every id is new, nothing to compare.
        let listed = git(&top, &["ls-tree", "--name-only", &sha, "--", &rel])?;
        if listed.trim().is_empty() {
            continue;
        }
        let old_src = git(&top, &["show", &format!("{sha}:{rel}")])?;
        let Ok(old) = serde_json::from_str::<Value>(&old_src) else {
            continue; // old file was not JSON, no ids to protect
        };
        let Some(new) = new else {
            continue; // unreadable or not JSON: reported by validate
        };
        diags.extend(compare(file, git_ref, &old, &new));
    }

    if let Some(root) = root {
        diags.extend(deleted_topics(root, git_ref, &current_ids, &mut repos)?);
    }
    Ok(diags)
}

/// Git toplevel of `dir`, resolving `git_ref` once per repository.
fn toplevel(
    dir: &Path,
    git_ref: &str,
    repos: &mut HashMap<PathBuf, String>,
) -> Result<PathBuf, String> {
    let top = PathBuf::from(
        git(dir, &["rev-parse", "--show-toplevel"])
            .map_err(|e| format!("not inside a git repository ({e})"))?,
    );
    let top = top.canonicalize().map_err(|e| e.to_string())?;
    if !repos.contains_key(&top) {
        let spec = format!("{git_ref}^{{commit}}");
        let sha = git(
            &top,
            &[
                "rev-parse",
                "--verify",
                "--quiet",
                "--end-of-options",
                &spec,
            ],
        )
        .map_err(|_| format!("unknown git ref `{git_ref}`"))?;
        repos.insert(top.clone(), sha);
    }
    Ok(top)
}

/// S7: `<root>/<dir>/insight.json` at the ref that no longer exists on disk. Every check id
/// it had is an error, unless that id is still present in a current file (topic dir renamed).
fn deleted_topics(
    root: &Path,
    git_ref: &str,
    current_ids: &HashSet<String>,
    repos: &mut HashMap<PathBuf, String>,
) -> Result<Vec<Diagnostic>, String> {
    // The root itself may be gone: start from its nearest existing ancestor.
    let cwd = std::env::current_dir().map_err(|e| e.to_string())?;
    let abs = cwd.join(root);
    let mut anchor = abs.as_path();
    let mut tail: Vec<&std::ffi::OsStr> = Vec::new();
    while !anchor.exists() {
        match (anchor.file_name(), anchor.parent()) {
            (Some(name), Some(parent)) => {
                tail.push(name);
                anchor = parent;
            }
            _ => return Ok(Vec::new()),
        }
    }
    let mut base = anchor.canonicalize().map_err(|e| e.to_string())?;
    base.extend(tail.iter().rev());

    let top = toplevel(
        if anchor.is_dir() {
            anchor
        } else {
            anchor.parent().unwrap_or(anchor)
        },
        git_ref,
        repos,
    )?;
    let sha = repos[&top].clone();
    let Ok(rel_root) = base.strip_prefix(&top) else {
        return Ok(Vec::new());
    };
    let pathspec = if rel_root.as_os_str().is_empty() {
        ".".to_string()
    } else {
        git_path(rel_root)?
    };

    let listing = git(
        &top,
        &["ls-tree", "-r", "-z", "--name-only", &sha, "--", &pathspec],
    )?;
    let mut out = Vec::new();
    for path in listing.split('\0').filter(|p| !p.is_empty()) {
        // exactly <root>/<dir>/insight.json, like `scan::topics_in`
        let Ok(below) = Path::new(path).strip_prefix(rel_root) else {
            continue;
        };
        let parts: Vec<_> = below.components().collect();
        let [Component::Normal(_), Component::Normal(name)] = parts.as_slice() else {
            continue;
        };
        if *name != INSIGHT_FILE || std::fs::symlink_metadata(top.join(path)).is_ok() {
            continue; // other file, or the file still exists
        }
        let Ok(old_src) = git(&top, &["show", &format!("{sha}:{path}")]) else {
            continue;
        };
        let Ok(old) = serde_json::from_str::<Value>(&old_src) else {
            continue;
        };
        for (id, _) in checks(&old) {
            let Some(id) = id else { continue };
            if current_ids.contains(id) {
                continue;
            }
            out.push(Diagnostic::new(
                &top.join(path),
                "/checks",
                RULE,
                format!(
                    "{id} existed at {git_ref} in {path} but that file is gone; restore it, or keep the file with `retired: true` on the check"
                ),
            ));
        }
    }
    Ok(out)
}

fn compare(file: &Path, git_ref: &str, old: &Value, new: &Value) -> Vec<Diagnostic> {
    let new_checks: HashMap<&str, (usize, &str)> = checks(new)
        .enumerate()
        .filter_map(|(i, (id, text))| Some((id?, (i, text))))
        .collect();
    let mut out = Vec::new();
    for (old_id, old_text) in checks(old) {
        let Some(id) = old_id else { continue };
        match new_checks.get(id) {
            None => out.push(Diagnostic::new(
                file,
                "/checks",
                RULE,
                format!("{id} existed at {git_ref} but is gone; keep the id and set `retired: true` instead"),
            )),
            Some((i, text)) if normalize_ws(text) != normalize_ws(old_text) => {
                out.push(Diagnostic::warning(
                    file,
                    format!("/checks/{i}/text"),
                    TEXT_CHANGED,
                    format!("{id} has different text since {git_ref}; check that it is still the same check (old: {old_text:?}, new: {text:?})"),
                ));
            }
            Some(_) => {}
        }
    }
    out
}

/// Trim and collapse every whitespace run into a single space (S7).
fn normalize_ws(s: &str) -> String {
    s.split_whitespace().collect::<Vec<_>>().join(" ")
}

/// `(id, text)` of every entry in `checks[]`, tolerant of wrong shapes.
fn checks(doc: &Value) -> impl Iterator<Item = (Option<&str>, &str)> {
    doc.get("checks")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .map(|c| {
            (
                c.get("id").and_then(Value::as_str),
                c.get("text").and_then(Value::as_str).unwrap_or(""),
            )
        })
}

/// Run `git -C <dir> <args>`; stdout trimmed of the trailing newline on success.
/// A repo-relative path as git spells it: components joined by `/`, taken from the OS path
/// (so a `\\` inside a Unix file name stays part of the name). Non-UTF-8 names cannot be passed
/// to git as text here and are a usage error rather than a silent lossy lookup.
fn git_path(rel: &Path) -> Result<String, String> {
    let mut parts = Vec::new();
    for c in rel.components() {
        match c {
            Component::Normal(s) => parts.push(
                s.to_str()
                    .ok_or_else(|| format!("{}: path is not valid UTF-8", rel.display()))?,
            ),
            Component::CurDir => {}
            _ => return Err(format!("{}: not a repo-relative path", rel.display())),
        }
    }
    Ok(parts.join("/"))
}

fn git(dir: &Path, args: &[&str]) -> Result<String, String> {
    let out = Command::new("git")
        .arg("-C")
        .arg(dir)
        .args(args)
        .env("GIT_OPTIONAL_LOCKS", "0")
        .stdin(Stdio::null())
        .output()
        .map_err(|e| format!("cannot run git: {e}"))?;
    if !out.status.success() {
        return Err(String::from_utf8_lossy(&out.stderr).trim().to_string());
    }
    Ok(String::from_utf8_lossy(&out.stdout)
        .trim_end_matches('\n')
        .to_string())
}
