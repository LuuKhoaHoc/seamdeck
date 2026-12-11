//! The demo fixture, round-trip stability and agreement between the typed validator and the
//! generated JSON Schema.

mod common;

use std::fs;
use std::path::Path;

use common::{base, fixtures_root, full, repo_root};
use seamdeck_core::canonical::to_canonical_string;
use seamdeck_core::model::{CHECK_ID_PATTERN, TOPIC_PATTERN};
use seamdeck_core::scan::{discover, validate_files};
use seamdeck_core::schema::{insight_schema_string, write_all};
use seamdeck_core::validate::{parse_source, validate_source};
use serde_json::{Value, json};

#[test]
fn demo_fixture_counts() {
    let files = discover(Some(&fixtures_root())).unwrap();
    assert_eq!(files.len(), 4, "3 valid topics + 1 broken");
    let report = validate_files(&files);
    assert_eq!(report.topics.len(), 3);
    assert_eq!(report.check_count(), 20);
    assert_eq!(report.retired_count(), 3);
    assert_eq!(report.invalid_files, 1);
    assert_eq!(report.diagnostics.len(), 1);
    let d = &report.diagnostics[0];
    assert!(d.file.ends_with("broken-draft/insight.json"));
    assert_eq!(d.rule, "json");
}

#[test]
fn demo_fixture_has_open_item_blocking_a_check() {
    let report = validate_files(&discover(Some(&fixtures_root())).unwrap());
    let blocked: usize = report
        .topics
        .iter()
        .flat_map(|(_, t)| &t.open_items)
        .map(|o| o.blocks.as_ref().map_or(0, Vec::len))
        .sum();
    assert!(blocked >= 3, "blocked check refs: {blocked}");
}

#[test]
fn fixture_files_are_in_canonical_form_and_round_trip() {
    let report = validate_files(&discover(Some(&fixtures_root())).unwrap());
    for (file, doc) in &report.topics {
        let on_disk = fs::read_to_string(file).unwrap();
        let canon = to_canonical_string(doc);
        assert_eq!(on_disk, canon, "{} is not canonical", file.display());

        // write -> read -> write is the identity, and the value survives
        let again = parse_source(file, &canon).unwrap().insight;
        assert_eq!(&again, doc);
        assert_eq!(to_canonical_string(&again), canon);
    }
}

#[test]
fn canonical_output_sorts_keys_and_omits_absent_optionals() {
    let doc = validate_source(Path::new("t"), &base().to_string())
        .unwrap()
        .insight;
    let text = to_canonical_string(&doc);
    let top: Vec<&str> = text
        .lines()
        .filter(|l| l.starts_with("  \""))
        .map(|l| l.trim().split('"').nth(1).unwrap())
        .collect();
    assert_eq!(
        top,
        [
            "brief",
            "checks",
            "decisions",
            "open_items",
            "refs",
            "topic",
            "version"
        ]
    );
    assert!(!text.contains("null"));
    assert!(!text.contains("retired"));
    assert!(text.ends_with("}\n"));
}

type Mutation = (&'static str, Box<dyn Fn(&mut Value)>);

fn schema_value() -> Value {
    serde_json::from_str(&insight_schema_string()).unwrap()
}

#[test]
fn pattern_constants_match_the_generated_schema() {
    let s = schema_value();
    assert_eq!(s["properties"]["topic"]["pattern"], TOPIC_PATTERN);
    assert_eq!(
        s["$defs"]["Check"]["properties"]["id"]["pattern"],
        CHECK_ID_PATTERN
    );
}

#[test]
fn valid_fixtures_satisfy_the_generated_schema() {
    let validator = jsonschema::validator_for(&schema_value()).unwrap();
    let report = validate_files(&discover(Some(&fixtures_root())).unwrap());
    for (file, _) in &report.topics {
        let v: Value = serde_json::from_str(&fs::read_to_string(file).unwrap()).unwrap();
        assert!(
            validator.is_valid(&v),
            "{} violates the schema",
            file.display()
        );
    }
}

#[test]
fn schema_and_validator_agree_on_structural_mutations() {
    let validator = jsonschema::validator_for(&schema_value()).unwrap();
    let mutations: Vec<Mutation> = vec![
        ("bad topic", Box::new(|d| d["topic"] = json!("a"))),
        (
            "bad check id",
            Box::new(|d| d["checks"][0]["id"] = json!("CHK-AB-1")),
        ),
        (
            "bad status",
            Box::new(|d| d["checks"][0]["status"] = json!("blocked")),
        ),
        (
            "bad layer",
            Box::new(|d| d["checks"][0]["layer"] = json!("ops")),
        ),
        (
            "bad by.kind",
            Box::new(|d| d["checks"][0]["by"]["kind"] = json!("robot")),
        ),
        (
            "missing by.kind",
            Box::new(|d| d["checks"][0]["by"] = json!({"name": "x"})),
        ),
        ("version 0", Box::new(|d| d["version"] = json!(0))),
        ("version 1.5", Box::new(|d| d["version"] = json!(1.5))),
        ("version string", Box::new(|d| d["version"] = json!("1"))),
        (
            "decision.by string",
            Box::new(|d| {
                d["decisions"] = json!([{"id": "D-01", "decision": "x", "why": "y", "by": "PO",
                    "at": "2026-12-01"}]);
            }),
        ),
        (
            "decision.by without kind",
            Box::new(|d| {
                d["decisions"] = json!([{"id": "D-01", "decision": "x", "why": "y",
                    "by": {"name": "PO"}, "at": "2026-12-01"}]);
            }),
        ),
        (
            "null optional",
            Box::new(|d| d["checks"][0]["covers"] = json!(null)),
        ),
        (
            "missing brief",
            Box::new(|d| {
                d.as_object_mut().unwrap().remove("brief");
            }),
        ),
    ];
    assert!(
        validator.is_valid(&base()),
        "baseline must satisfy the schema"
    );
    for (name, mutate) in mutations {
        let mut d = base();
        mutate(&mut d);
        let schema_ok = validator.is_valid(&d);
        let typed_ok = validate_source(Path::new("t"), &d.to_string()).is_ok();
        assert!(!schema_ok, "schema accepted: {name}");
        assert!(!typed_ok, "validator accepted: {name}");
    }
}

#[test]
fn schema_and_validator_agree_on_lenient_inputs_s5() {
    // Both accept: the schema does not forbid extra keys (the reader only warns about them)
    // and a newer integer version is allowed.
    let validator = jsonschema::validator_for(&schema_value()).unwrap();
    let lenient: Vec<Mutation> = vec![
        ("unknown top field", Box::new(|d| d["x"] = json!(1))),
        (
            "unknown check field",
            Box::new(|d| d["checks"][0]["steps"] = json!(["a"])),
        ),
        ("version 2", Box::new(|d| d["version"] = json!(2))),
        (
            "date-only checked_at",
            Box::new(|d| d["checks"][0]["checked_at"] = json!("2026-12-08")),
        ),
    ];
    for (name, mutate) in lenient {
        let mut d = base();
        mutate(&mut d);
        assert!(validator.is_valid(&d), "schema rejected: {name}");
        assert!(
            validate_source(Path::new("t"), &d.to_string()).is_ok(),
            "validator rejected: {name}"
        );
    }
}

#[test]
fn schema_is_lenient_and_has_no_null_s5_s9() {
    let text = insight_schema_string();
    assert!(
        !text.contains("additionalProperties"),
        "S5: no deny-unknown in the schema"
    );
    assert!(!text.contains("\"null\""), "S9: no null type anywhere");
    assert!(
        !text.contains("\"const\""),
        "S5: version is no longer pinned"
    );
    let s = schema_value();
    assert_eq!(s["properties"]["version"]["type"], "integer");
    assert_eq!(s["properties"]["version"]["minimum"], 1);
}

#[test]
fn schema_formats_for_s2_are_enforced_when_format_validation_is_on() {
    let validator = jsonschema::options()
        .should_validate_formats(true)
        .build(&schema_value())
        .unwrap();
    for (at, ok) in [
        ("2026-12-08", true),
        ("2026-12-08T10:00:00+07:00", true),
        ("2026-02-30", false),
        ("yesterday", false),
        ("2026-12-08T10:00:00", false),
    ] {
        let mut d = base();
        d["checks"][0]["checked_at"] = json!(at);
        assert_eq!(validator.is_valid(&d), ok, "checked_at {at:?}");
    }
}

/// S9 on both sides, driven by the schema itself: for every optional property the schema
/// knows, `null` makes the schema AND the validator fail. A new optional field with no
/// matching entry in `common::full()` fails here.
#[test]
fn optional_fields_are_exactly_the_ones_the_schema_says_and_null_fails_both_s9() {
    let validator = jsonschema::validator_for(&schema_value()).unwrap();
    let s = schema_value();
    // `$defs` name -> where an instance of it lives in `full()`
    let places: [(&str, &[&str]); 5] = [
        ("Brief", &["/brief"]),
        ("Check", &["/checks/0"]),
        ("Actor", &["/checks/0/by", "/decisions/0/by"]),
        ("OpenItem", &["/open_items/0"]),
        ("Decision", &["/decisions/0"]),
    ];
    assert!(
        validator.is_valid(&full()),
        "full() must satisfy the schema"
    );
    let mut checked = 0;
    for (def, pointers) in places {
        let props = s["$defs"][def]["properties"].as_object().unwrap();
        let required: Vec<&str> = s["$defs"][def]["required"]
            .as_array()
            .map(|r| r.iter().map(|v| v.as_str().unwrap()).collect())
            .unwrap_or_default();
        for ptr in pointers {
            let present = full().pointer(ptr).unwrap().as_object().unwrap().clone();
            for key in props.keys().filter(|k| !required.contains(&k.as_str())) {
                assert!(present.contains_key(key), "full() lacks {def}.{key}");
                let mut d = full();
                d.pointer_mut(ptr).unwrap()[key.as_str()] = json!(null);
                assert!(
                    !validator.is_valid(&d),
                    "schema accepted null at {ptr}/{key}"
                );
                assert!(
                    validate_source(Path::new("t"), &d.to_string()).is_err(),
                    "validator accepted null at {ptr}/{key}"
                );
                checked += 1;
            }
        }
    }
    assert_eq!(checked, 4 + 6 + 3 + 2 + 2 + 3);
}

#[test]
fn committed_schema_dir_matches_generator() {
    // Same property CI checks with `git diff --exit-code schema/`, but available in `cargo test`.
    let tmp = tempfile::tempdir().unwrap();
    write_all(tmp.path()).unwrap();
    let committed = repo_root().join("schema");
    assert_eq!(
        tree(tmp.path()),
        tree(&committed),
        "run `cargo run -- schema` and commit schema/"
    );
}

fn tree(dir: &Path) -> Vec<(String, String)> {
    fn walk(base: &Path, dir: &Path, out: &mut Vec<(String, String)>) {
        for e in fs::read_dir(dir).unwrap() {
            let p = e.unwrap().path();
            if p.is_dir() {
                walk(base, &p, out);
            } else {
                let rel = p.strip_prefix(base).unwrap().to_string_lossy().into_owned();
                out.push((rel, fs::read_to_string(&p).unwrap()));
            }
        }
    }
    let mut out = Vec::new();
    walk(dir, dir, &mut out);
    out.sort();
    out
}

#[test]
fn write_all_removes_stale_ts_files() {
    let tmp = tempfile::tempdir().unwrap();
    fs::create_dir_all(tmp.path().join("ts")).unwrap();
    fs::write(tmp.path().join("ts/Gone.ts"), "stale").unwrap();
    fs::write(tmp.path().join("ts/keep.txt"), "not generated").unwrap();
    write_all(tmp.path()).unwrap();
    assert!(!tmp.path().join("ts/Gone.ts").exists());
    assert!(tmp.path().join("ts/keep.txt").exists());
    assert!(tmp.path().join("ts/Insight.ts").exists());
}

#[test]
fn topic_ids_must_be_unique_across_files_br_q02() {
    let tmp = tempfile::tempdir().unwrap();
    for dir in ["one", "two"] {
        fs::create_dir_all(tmp.path().join("docs/insights").join(dir)).unwrap();
        fs::write(
            tmp.path()
                .join("docs/insights")
                .join(dir)
                .join("insight.json"),
            base().to_string(),
        )
        .unwrap();
    }
    let report = validate_files(&discover(Some(tmp.path())).unwrap());
    assert_eq!(report.topics.len(), 1);
    assert_eq!(report.invalid_files, 1);
    assert_eq!(report.diagnostics[0].rule, "BR-Q02");
    assert!(report.diagnostics[0].file.ends_with("two/insight.json"));
}

#[cfg(unix)]
#[test]
fn symlinked_insight_files_are_never_followed() {
    let tmp = tempfile::tempdir().unwrap();
    let real = tmp.path().join("real.json");
    fs::write(&real, base().to_string()).unwrap();
    let topic = tmp.path().join("docs/insights/x");
    fs::create_dir_all(&topic).unwrap();
    std::os::unix::fs::symlink(&real, topic.join("insight.json")).unwrap();
    assert!(discover(Some(tmp.path())).unwrap().is_empty());
}
