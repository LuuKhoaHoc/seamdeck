//! `--against <ref>`: BR-Q01 / AC-Q09, on throwaway git repos.

mod common;

use std::fs;
use std::path::{Path, PathBuf};

use common::{base, git};
use seamdeck_core::Diagnostic;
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
    fn topic(&self, dir: &str) -> PathBuf {
        self.dir
            .path()
            .join("docs/insights")
            .join(dir)
            .join("insight.json")
    }
    fn root(&self) -> PathBuf {
        self.dir.path().join("docs/insights")
    }
    fn write_at(&self, file: &Path, doc: &Value) {
        fs::create_dir_all(file.parent().unwrap()).unwrap();
        fs::write(file, serde_json::to_string_pretty(doc).unwrap()).unwrap();
    }
    /// Error messages (warnings excluded).
    fn against(&self, r: &str) -> Result<Vec<String>, String> {
        self.all(r).map(|v| {
            v.into_iter()
                .filter(Diagnostic::is_error)
                .map(|d| d.message)
                .collect()
        })
    }
    fn all(&self, r: &str) -> Result<Vec<Diagnostic>, String> {
        check_against(&[self.file()], None, r)
    }
    /// A directory scan of `docs/insights`: current files + the root.
    fn scan(&self, r: &str) -> Vec<Diagnostic> {
        let files = seamdeck_core::scan::discover(Some(&self.root())).unwrap();
        check_against(&files, Some(&self.root()), r).unwrap()
    }
}

/// A second topic `CD` with two checks.
fn other_topic() -> Value {
    let mut d = base();
    d["topic"] = json!("CD");
    d["checks"][0]["id"] = json!("CHK-CD-01");
    d["checks"][1]["id"] = json!("CHK-CD-02");
    d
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
fn s7_id_kept_with_different_text_is_a_warning_not_an_error() {
    let r = Repo::new();
    r.write(&base());
    r.commit("one");
    let mut d = base();
    d["checks"][1]["text"] = json!("something else entirely");
    r.write(&d);
    assert!(r.against("HEAD").unwrap().is_empty(), "no errors");
    let all = r.all("HEAD").unwrap();
    assert_eq!(all.len(), 1, "{all:?}");
    assert!(!all[0].is_error());
    assert_eq!(all[0].rule, "check-text-changed");
    assert_eq!(all[0].pointer, "/checks/1/text");
    assert!(all[0].message.contains("CHK-AB-02"), "{}", all[0].message);
}

#[test]
fn s7_whitespace_only_changes_are_ignored() {
    let r = Repo::new();
    let mut d = base();
    d["checks"][1]["text"] = json!("must export\tCSV with   headers");
    r.write(&d);
    r.commit("one");
    for same in [
        "must export CSV with headers",
        "  must export CSV with headers\n",
        "must\nexport\u{a0}CSV  with\theaders",
    ] {
        let mut d = base();
        d["checks"][1]["text"] = json!(same);
        r.write(&d);
        assert_eq!(r.all("HEAD").unwrap().len(), 0, "{same:?}");
    }
    // a real change is still seen, also when it is only inside the text
    let mut d = base();
    d["checks"][1]["text"] = json!("must export CSV with header");
    r.write(&d);
    assert_eq!(r.all("HEAD").unwrap().len(), 1);
}

#[test]
fn s7_deleting_a_retired_check_is_still_an_error() {
    let r = Repo::new();
    let mut d = base();
    d["checks"][1]["retired"] = json!(true);
    r.write(&d);
    r.commit("one");
    d["checks"].as_array_mut().unwrap().remove(1);
    r.write(&d);
    let msgs = r.against("HEAD").unwrap();
    assert_eq!(msgs.len(), 1);
    assert!(msgs[0].contains("CHK-AB-02"), "{}", msgs[0]);
}

#[test]
fn s7_deleting_a_whole_topic_file_errors_for_every_vanished_id() {
    let r = Repo::new();
    r.write_at(&r.topic("ab"), &base());
    r.write_at(&r.topic("cd"), &other_topic());
    r.commit("two topics");
    fs::remove_dir_all(r.topic("cd").parent().unwrap()).unwrap();

    let found = r.scan("HEAD");
    assert!(found.iter().all(Diagnostic::is_error), "{found:?}");
    let mut ids: Vec<&str> = found
        .iter()
        .map(|d| {
            assert_eq!(d.rule, "BR-Q01");
            assert!(d.file.ends_with("cd/insight.json"), "{:?}", d.file);
            d.message.split(' ').next().unwrap()
        })
        .collect();
    ids.sort();
    assert_eq!(ids, ["CHK-CD-01", "CHK-CD-02"]);
}

#[test]
fn s7_deleting_every_topic_and_the_root_dir_is_still_found() {
    let r = Repo::new();
    r.write_at(&r.topic("cd"), &other_topic());
    r.commit("one topic");
    fs::remove_dir_all(r.root()).unwrap();
    let found = check_against(&[], Some(&r.root()), "HEAD").unwrap();
    assert_eq!(found.len(), 2, "{found:?}");
    assert!(found.iter().all(Diagnostic::is_error));
}

#[test]
fn s7_a_renamed_topic_dir_does_not_lose_its_ids() {
    let r = Repo::new();
    r.write_at(&r.topic("cd"), &other_topic());
    r.commit("one");
    fs::rename(r.root().join("cd"), r.root().join("cd-renamed")).unwrap();
    assert!(r.scan("HEAD").is_empty());
}

#[test]
fn s7_without_a_scanned_root_a_missing_file_is_not_looked_for() {
    // `validate <file> --against` only knows the file it was given
    let r = Repo::new();
    r.write_at(&r.topic("ab"), &base());
    r.write_at(&r.topic("cd"), &other_topic());
    r.commit("two");
    fs::remove_dir_all(r.topic("cd").parent().unwrap()).unwrap();
    assert!(
        check_against(&[r.topic("ab")], None, "HEAD")
            .unwrap()
            .is_empty()
    );
}

#[test]
fn s7_a_topic_that_was_never_at_the_ref_is_not_reported() {
    let r = Repo::new();
    r.write_at(&r.topic("ab"), &base());
    r.commit("one");
    r.write_at(&r.topic("cd"), &other_topic());
    fs::remove_dir_all(r.topic("cd").parent().unwrap()).unwrap();
    assert!(r.scan("HEAD").is_empty());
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
    let err = check_against(&[Path::new(&f).to_path_buf()], None, "HEAD").unwrap_err();
    assert!(err.contains("not inside a git repository"), "{err}");
}
