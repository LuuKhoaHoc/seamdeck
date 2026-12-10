//! `--against <ref>`: BR-Q01 / AC-Q09, on throwaway git repos.

mod common;

use std::fs;
use std::path::{Path, PathBuf};

use common::{base, git};
use seamdeck_core::against::check_against;
use serde_json::{Value, json};

struct Repo {
    dir: tempfile::TempDir,
}

impl Repo {
    fn new() -> Self {
        let dir = tempfile::tempdir().unwrap();
        git(dir.path(), &["init", "-q"]);
        Self { dir }
    }
    fn file(&self) -> PathBuf {
        self.dir.path().join("docs/insights/ab/insight.json")
    }
    fn write(&self, doc: &Value) {
        let f = self.file();
        fs::create_dir_all(f.parent().unwrap()).unwrap();
        fs::write(f, serde_json::to_string_pretty(doc).unwrap()).unwrap();
    }
    fn commit(&self, msg: &str) {
        git(self.dir.path(), &["add", "-A"]);
        git(self.dir.path(), &["commit", "-q", "-m", msg]);
    }
    fn against(&self, r: &str) -> Result<Vec<String>, String> {
        check_against(&[self.file()], r).map(|v| v.into_iter().map(|d| d.message).collect())
    }
}

#[test]
fn removed_id_fails_and_names_the_id() {
    let r = Repo::new();
    r.write(&base());
    r.commit("one");
    let mut d = base();
    d["checks"].as_array_mut().unwrap().remove(1);
    r.write(&d);
    let msgs = r.against("HEAD").unwrap();
    assert_eq!(msgs.len(), 1, "{msgs:?}");
    assert!(msgs[0].contains("CHK-AB-02"), "{}", msgs[0]);
}

#[test]
fn ac_q09_removal_committed_then_compared_with_parent() {
    let r = Repo::new();
    r.write(&base());
    r.commit("one");
    let mut d = base();
    d["checks"].as_array_mut().unwrap().remove(1);
    r.write(&d);
    r.commit("agent regenerated the file");
    assert!(r.against("HEAD~1").unwrap()[0].contains("CHK-AB-02"));
    assert!(
        r.against("HEAD").unwrap().is_empty(),
        "same as HEAD: nothing to report"
    );
}

#[test]
fn retiring_keeps_the_id_and_passes() {
    let r = Repo::new();
    r.write(&base());
    r.commit("one");
    let mut d = base();
    d["checks"][1]["retired"] = json!(true);
    r.write(&d);
    assert!(r.against("HEAD").unwrap().is_empty());
}

#[test]
fn id_reused_for_different_text_fails() {
    let r = Repo::new();
    r.write(&base());
    r.commit("one");
    let mut d = base();
    d["checks"][1]["text"] = json!("something else entirely");
    r.write(&d);
    let msgs = r.against("HEAD").unwrap();
    assert_eq!(msgs.len(), 1);
    assert!(
        msgs[0].contains("CHK-AB-02") && msgs[0].contains("different"),
        "{}",
        msgs[0]
    );
}

#[test]
fn reordering_and_new_checks_are_fine() {
    let r = Repo::new();
    r.write(&base());
    r.commit("one");
    let mut d = base();
    d["checks"].as_array_mut().unwrap().reverse();
    d["checks"].as_array_mut().unwrap().push(json!({
        "id": "CHK-AB-03", "text": "new", "layer": "any", "how": "x", "status": "not_verified", "evidence": []
    }));
    r.write(&d);
    assert!(r.against("HEAD").unwrap().is_empty());
}

#[test]
fn file_that_is_new_since_the_ref_has_nothing_to_compare() {
    let r = Repo::new();
    fs::write(r.dir.path().join("README"), "x").unwrap();
    r.commit("empty");
    r.write(&base());
    assert!(r.against("HEAD").unwrap().is_empty());
}

#[test]
fn a_broken_new_file_is_left_to_validate() {
    let r = Repo::new();
    r.write(&base());
    r.commit("one");
    fs::write(r.file(), "{ not json").unwrap();
    assert!(r.against("HEAD").unwrap().is_empty());
}

#[test]
fn unknown_ref_and_option_looking_ref_are_usage_errors() {
    let r = Repo::new();
    r.write(&base());
    r.commit("one");
    assert!(
        r.against("no-such-ref")
            .unwrap_err()
            .contains("unknown git ref")
    );
    assert!(
        r.against("--output=/tmp/x")
            .unwrap_err()
            .contains("invalid git ref")
    );
    assert!(r.against("").is_err());
}

#[test]
fn ref_is_passed_as_argv_not_through_a_shell() {
    let r = Repo::new();
    r.write(&base());
    r.commit("one");
    let marker = r.dir.path().join("pwned");
    let evil = format!("HEAD; touch {}", marker.display());
    assert!(r.against(&evil).is_err());
    let evil2 = format!("$(touch {})", marker.display());
    assert!(r.against(&evil2).is_err());
    assert!(!marker.exists());
}

#[test]
fn outside_a_git_repo_is_a_usage_error() {
    let dir = tempfile::tempdir().unwrap();
    let f = dir.path().join("insight.json");
    fs::write(&f, base().to_string()).unwrap();
    let err = check_against(&[Path::new(&f).to_path_buf()], "HEAD").unwrap_err();
    assert!(err.contains("not inside a git repository"), "{err}");
}
