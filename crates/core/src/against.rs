//! `--against <git-ref>`: compare check ids with the same file at a ref (BR-Q01, AC-Q09).
//!
//! An id that is gone, or an id now carrying different text, is an error. Git is called with
//! `std::process::Command` and an argv, never through a shell.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

use serde_json::Value;

use crate::diagnostic::Diagnostic;

const RULE: &str = "BR-Q01";

/// Compare each file with itself at `git_ref`. `Err` is a usage/environment problem (not a
/// git repo, unknown ref); `Ok(diags)` lists every vanished or reused id.
pub fn check_against(files: &[PathBuf], git_ref: &str) -> Result<Vec<Diagnostic>, String> {
    if git_ref.is_empty() || git_ref.starts_with('-') {
        return Err(format!("invalid git ref `{git_ref}`"));
    }
    let mut diags = Vec::new();
    // toplevel -> (canonical toplevel, resolved commit sha)
    let mut repos: HashMap<PathBuf, (PathBuf, String)> = HashMap::new();

    for file in files {
        let canon = file
            .canonicalize()
            .map_err(|e| format!("{}: {e}", file.display()))?;
        let dir = canon.parent().unwrap_or(Path::new("."));
        let top = PathBuf::from(
            git(dir, &["rev-parse", "--show-toplevel"])
                .map_err(|e| format!("{}: not inside a git repository ({e})", file.display()))?,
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
            repos.insert(top.clone(), (top.clone(), sha));
        }
        let (_, sha) = &repos[&top];
        let rel = canon
            .strip_prefix(&top)
            .map_err(|_| format!("{} is outside its repository", file.display()))?
            .to_string_lossy()
            .replace('\\', "/");

        // New file at this ref: every id is new, nothing to compare.
        let listed = git(&top, &["ls-tree", "--name-only", sha, "--", &rel])?;
        if listed.trim().is_empty() {
            continue;
        }
        let old_src = git(&top, &["show", &format!("{sha}:{rel}")])?;

        // Loose read on both sides: ids are compared even if the rest of a file is invalid.
        let Ok(old) = serde_json::from_str::<Value>(&old_src) else {
            continue; // old file was not JSON, no ids to protect
        };
        let Ok(new_src) = std::fs::read_to_string(file) else {
            continue; // reported by validate
        };
        let Ok(new) = serde_json::from_str::<Value>(&new_src) else {
            continue; // reported by validate
        };
        diags.extend(compare(file, git_ref, &old, &new));
    }
    Ok(diags)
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
            Some((i, text)) if text.trim() != old_text.trim() => out.push(Diagnostic::new(
                file,
                format!("/checks/{i}/text"),
                RULE,
                format!("{id} changed text since {git_ref}; an id must not be reused for a different check (old: {old_text:?}, new: {text:?})"),
            )),
            Some(_) => {}
        }
    }
    out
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
