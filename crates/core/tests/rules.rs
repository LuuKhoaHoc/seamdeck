//! One test per business rule: each asserts the rule id and the JSON pointer.

mod common;

use std::path::Path;

use common::base;
use common::full;
use seamdeck_core::Diagnostic;
use seamdeck_core::validate::{covers_glob_error, is_timestamp_or_date, validate_source};
use serde_json::{Value, json};

fn all(doc: &Value) -> Vec<Diagnostic> {
    let src = serde_json::to_string(doc).unwrap();
    match validate_source(Path::new("t.json"), &src) {
        Ok(p) => p.warnings,
        Err(d) => d,
    }
}

/// `(pointer, rule)` of every error. Warnings are not included.
fn run(doc: &Value) -> Vec<(String, &'static str)> {
    all(doc)
        .into_iter()
        .filter(Diagnostic::is_error)
        .map(|d| (d.pointer, d.rule))
        .collect()
}

/// `(pointer, rule)` of every warning.
fn warnings(doc: &Value) -> Vec<(String, &'static str)> {
    all(doc)
        .into_iter()
        .filter(|d| !d.is_error())
        .map(|d| (d.pointer, d.rule))
        .collect()
}

fn has(found: &[(String, &'static str)], pointer: &str, rule: &str) -> bool {
    found.iter().any(|(p, r)| p == pointer && *r == rule)
}

#[test]
fn base_document_is_valid() {
    assert_eq!(run(&base()), vec![]);
}

#[test]
fn invalid_json_is_reported_with_position() {
    let err = validate_source(Path::new("t.json"), "{ \"version\": ").unwrap_err();
    assert_eq!(err.len(), 1);
    assert_eq!(err[0].rule, "json");
    assert!(err[0].message.contains("line 1"), "{}", err[0].message);
}

// ---- S5: lenient reading -------------------------------------------------------------

#[test]
fn s5_newer_version_is_read_with_a_warning() {
    for v in [json!(2), json!(7), json!(u64::MAX)] {
        let mut d = base();
        d["version"] = v.clone();
        assert_eq!(run(&d), vec![], "version {v}");
        assert_eq!(
            warnings(&d),
            vec![("/version".to_string(), "newer-version")],
            "version {v}"
        );
    }
    // the known part is really read
    let mut d = base();
    d["version"] = json!(2);
    let src = d.to_string();
    let parsed = validate_source(Path::new("t.json"), &src).unwrap();
    assert_eq!(parsed.insight.version, 2);
    assert_eq!(parsed.insight.checks.len(), 2);
}

#[test]
fn s5_version_below_one_or_not_an_integer_is_an_error() {
    for bad in [
        json!(0),
        json!(-1),
        json!(1.5),
        json!(1.0),
        json!(1e30),
        json!("1"),
        json!(null),
        json!(true),
        json!([1]),
    ] {
        let mut d = base();
        d["version"] = bad.clone();
        assert_eq!(
            run(&d),
            vec![("/version".to_string(), "version")],
            "version {bad}"
        );
        assert_eq!(warnings(&d), vec![], "version {bad}");
    }
    // a missing version is a missing required field, reported by the typed layer
    let mut d = base();
    d.as_object_mut().unwrap().remove("version");
    assert_eq!(run(&d), vec![("".to_string(), "schema")]);
}

#[test]
fn s5_unknown_fields_are_warnings_at_every_level() {
    let mut d = base();
    d["brand_new_field"] = json!(true);
    d["brief"]["mood"] = json!("x");
    d["checks"][0]["steps"] = json!(["open page"]); // BR-N10 is now a warning, not a wall
    d["checks"][0]["by"]["email"] = json!("x");
    d["checks"][0]["qc"] = json!({"verdict": "pass"}); // 03 wins over 02: warned, not stored
    d["open_items"] = json!([{"id": "OI-01", "kind": "risk", "text": "t", "owner": "BE",
        "status": "open", "extra": 1}]);
    d["decisions"] = json!([{"id": "D-01", "decision": "d", "why": "w",
        "by": {"kind": "human", "x": 1}, "at": "2026-12-01", "extra": 1}]);
    assert_eq!(run(&d), vec![], "unknown fields never fail validation");
    let mut got = warnings(&d);
    got.sort();
    let mut want: Vec<(String, &str)> = [
        "/brand_new_field",
        "/brief/mood",
        "/checks/0/steps",
        "/checks/0/by/email",
        "/checks/0/qc",
        "/open_items/0/extra",
        "/decisions/0/by/x",
        "/decisions/0/extra",
    ]
    .iter()
    .map(|p| (p.to_string(), "unknown-field"))
    .collect();
    want.sort();
    assert_eq!(got, want);
}

#[test]
fn s5_unknown_field_message_names_the_key_and_unknown_subtrees_are_not_inspected() {
    let mut d = base();
    d["future"] = json!({"nested": null, "list": [null]});
    let found = all(&d);
    assert_eq!(found.len(), 1, "{found:?}");
    assert!(
        found[0].message.contains("`future`"),
        "{}",
        found[0].message
    );
    assert!(!found[0].is_error());
    // an unknown key whose value is null is still just an unknown key
    let mut d = base();
    d["future"] = json!(null);
    assert_eq!(run(&d), vec![]);
    assert_eq!(warnings(&d), vec![("/future".to_string(), "unknown-field")]);
}

#[test]
fn s5_typo_in_a_required_field_still_fails_on_the_missing_field() {
    let mut d = base();
    let c = d["checks"][0].as_object_mut().unwrap();
    let ev = c.remove("evidence").unwrap();
    c.insert("evidnce".into(), ev);
    assert_eq!(run(&d), vec![("/checks/0".to_string(), "schema")]);
    assert_eq!(
        warnings(&d),
        vec![("/checks/0/evidnce".to_string(), "unknown-field")]
    );
}

#[test]
fn topic_format_br_q02() {
    for bad in ["a", "A", "ab", "ABCDEFG", "A-B", "1A", ""] {
        let mut d = base();
        d["topic"] = json!(bad);
        assert!(
            has(&run(&d), "/topic", "BR-Q02"),
            "topic {bad:?} should be rejected"
        );
    }
    for good in ["AB", "A1", "ABCDEF", "Z9Z9Z9"] {
        let mut d = base();
        d["topic"] = json!(good);
        for c in d["checks"].as_array_mut().unwrap() {
            let n = c["id"]
                .as_str()
                .unwrap()
                .rsplit('-')
                .next()
                .unwrap()
                .to_string();
            c["id"] = json!(format!("CHK-{good}-{n}"));
        }
        assert_eq!(run(&d), vec![], "topic {good:?} should be accepted");
    }
}

#[test]
fn check_id_format_and_topic_match_br_q01() {
    for bad in [
        "CHK-AB-1",
        "CHK-AB-",
        "chk-ab-01",
        "CHK-AB-0a",
        "CHK--01",
        "X-AB-01",
        "CHK-AB-01 ",
    ] {
        let mut d = base();
        d["checks"][1]["id"] = json!(bad);
        assert!(
            has(&run(&d), "/checks/1/id", "BR-Q01"),
            "id {bad:?} should be rejected"
        );
    }
    let mut d = base();
    d["checks"][1]["id"] = json!("CHK-ZZ-02");
    assert!(
        has(&run(&d), "/checks/1/id", "BR-Q01"),
        "id of another topic"
    );
    let mut d = base();
    d["checks"][1]["id"] = json!("CHK-AB-100");
    assert_eq!(run(&d), vec![], "3+ digits are allowed");
}

#[test]
fn duplicate_check_id() {
    let mut d = base();
    d["checks"][1]["id"] = json!("CHK-AB-01");
    assert!(has(&run(&d), "/checks/1/id", "BR-Q01"));
}

#[test]
fn pass_or_fail_needs_evidence_and_checked_at_br_n03() {
    for status in ["pass", "fail"] {
        let mut d = base();
        d["checks"][0]["status"] = json!(status);
        d["checks"][0]["evidence"] = json!([]);
        d["checks"][0].as_object_mut().unwrap().remove("checked_at");
        let found = run(&d);
        assert!(
            has(&found, "/checks/0/evidence", "BR-N03"),
            "{status}: {found:?}"
        );
        assert!(
            has(&found, "/checks/0/checked_at", "BR-N03"),
            "{status}: {found:?}"
        );
    }
    // not_verified needs neither
    let mut d = base();
    d["checks"][0]["status"] = json!("not_verified");
    d["checks"][0]["evidence"] = json!([]);
    d["checks"][0].as_object_mut().unwrap().remove("checked_at");
    assert_eq!(run(&d), vec![]);
}

#[test]
fn pass_or_fail_needs_by_kind_br_s02() {
    let mut d = base();
    d["checks"][0].as_object_mut().unwrap().remove("by");
    assert!(has(&run(&d), "/checks/0/by", "BR-S02"));

    // `by` present but without `kind`: structural error at the object
    let mut d = base();
    d["checks"][0]["by"] = json!({"name": "x"});
    let found = run(&d);
    assert!(has(&found, "/checks/0/by", "schema"), "{found:?}");

    let mut d = base();
    d["checks"][0]["by"] = json!({"kind": "robot"});
    assert!(has(&run(&d), "/checks/0/by/kind", "schema"));

    let mut d = base();
    d["checks"][0]["by"] = json!({"kind": "human", "name": "a", "harness": "omp", "session": "s"});
    assert_eq!(run(&d), vec![]);
}

#[test]
fn covers_rules_br_s01() {
    for bad in [
        "/etc/**",
        "../x/**",
        "src/../x",
        "C:\\x",
        "~/x",
        "src/[",
        "",
        "\\abs",
        // hidden inside `{a,b}` alternatives (review round 1)
        "{/etc,src}/**",
        "src/{..,x}/*",
        "{a,{b,/c}}",
        "{src,C:/x}",
        "{~,src}/x",
        "src\\x",
        "{..}/x",
    ] {
        assert!(
            covers_glob_error(bad).is_some(),
            "{bad:?} should be rejected"
        );
        let mut d = base();
        d["checks"][0]["covers"] = json!([bad]);
        assert!(has(&run(&d), "/checks/0/covers/0", "BR-S01"), "{bad:?}");
    }
    for good in [
        "apps/crm/src/partner/**",
        "src/*.rs",
        "**/*.test.ts",
        "a/b{c,d}/e",
        "src/**/*.{ts,tsx}",
        "{apps,packages}/{a,b}/**",
        "file.txt",
    ] {
        assert!(
            covers_glob_error(good).is_none(),
            "{good:?} should be accepted"
        );
    }
    // missing or empty = unknown, valid
    let mut d = base();
    d["checks"][0]["covers"] = json!([]);
    assert_eq!(run(&d), vec![]);
}

#[test]
fn evidence_must_be_http_url() {
    for bad in [
        "not a url",
        "javascript:alert(1)",
        "ftp://example.com/x",
        "/tmp/shot.png",
        "file:///etc/passwd",
        "https://",
    ] {
        let mut d = base();
        d["checks"][0]["evidence"] = json!([bad]);
        assert!(has(&run(&d), "/checks/0/evidence/0", "evidence"), "{bad:?}");
    }
}

#[test]
fn timestamps_and_commit_format() {
    let mut d = base();
    d["checks"][0]["checked_at"] = json!("yesterday");
    d["checks"][0]["commit"] = json!("xyz");
    let found = run(&d);
    assert!(has(&found, "/checks/0/checked_at", "time"));
    assert!(has(&found, "/checks/0/commit", "commit"));

    let mut d = base();
    d["checks"][0]["commit"] = json!("3f2a9c1");
    assert_eq!(run(&d), vec![]);
}

#[test]
fn open_item_rules_br_n06() {
    let mut d = base();
    d["open_items"] = json!([
        {"id": "OI-01", "kind": "blocker", "text": "x", "owner": " ", "status": "open"},
        {"id": "OI-02", "kind": "question", "text": "y", "owner": "PO", "status": "resolved"},
        {"id": "OI-03", "kind": "risk", "text": "z", "owner": "BE", "status": "open", "blocks": ["CHK-AB-02", "CHK-AB-99"]}
    ]);
    let found = run(&d);
    assert!(has(&found, "/open_items/0/owner", "BR-N06"), "{found:?}");
    assert!(
        has(&found, "/open_items/1/resolution", "BR-N06"),
        "{found:?}"
    );
    assert!(has(&found, "/open_items/2/blocks/1", "blocks"), "{found:?}");
    assert!(!found.iter().any(|(p, _)| p == "/open_items/2/blocks/0"));

    // missing owner / kind are structural errors
    let mut d = base();
    d["open_items"] = json!([{"id": "OI-01", "kind": "blocker", "text": "x", "status": "open"}]);
    assert!(has(&run(&d), "/open_items/0", "schema"));
    let mut d = base();
    d["open_items"] = json!([{"id": "OI-01", "text": "x", "owner": "BE", "status": "open"}]);
    assert!(has(&run(&d), "/open_items/0", "schema"));
}

#[test]
fn blocks_may_point_at_a_retired_check() {
    let mut d = base();
    d["checks"][1]["retired"] = json!(true);
    d["open_items"] = json!([{"id": "OI-01", "kind": "blocker", "text": "x", "owner": "BE", "status": "open", "blocks": ["CHK-AB-02"]}]);
    assert_eq!(run(&d), vec![]);
}

fn decision(by: Value, at: &str) -> Value {
    let mut d = base();
    d["decisions"] = json!([{"id": "D-01", "decision": "x", "why": "y", "by": by, "at": at}]);
    d
}

// ---- S2: date-time or date -------------------------------------------------------------

#[test]
fn s2_checked_at_and_decision_at_accept_date_time_or_plain_date() {
    let human = json!({"kind": "human"});
    for good in [
        "2026-12-08T10:00:00+07:00",
        "2026-12-08T03:00:00Z",
        "2026-12-08T10:00:00.123+07:00",
        "2026-12-08",
        "2024-02-29",
    ] {
        let mut d = decision(human.clone(), good);
        d["checks"][0]["checked_at"] = json!(good);
        assert_eq!(run(&d), vec![], "{good:?}");
    }
    for bad in [
        "yesterday",
        "",
        "2026-02-30",
        "2026-13-01",
        "2026-1-5",
        "20261208",
        "2026/12/08",
        "2026-12-08 ",
        "2026-12-08T10:00:00", // date-time without an offset is not RFC 3339
        "+2026-12-08",
        "٢٠٢٦-١٢-٠٨",
    ] {
        let mut d = decision(human.clone(), bad);
        d["checks"][0]["checked_at"] = json!(bad);
        let found = run(&d);
        assert!(has(&found, "/decisions/0/at", "time"), "{bad:?}: {found:?}");
        assert!(
            has(&found, "/checks/0/checked_at", "time"),
            "{bad:?}: {found:?}"
        );
        assert!(!is_timestamp_or_date(bad), "{bad:?}");
    }
}

// ---- S10: decision.by is an actor ------------------------------------------------------

#[test]
fn s10_decision_by_is_an_object_with_a_required_kind() {
    let ok = decision(
        json!({"kind": "human", "name": "PO", "harness": "x", "session": "s"}),
        "2026-12-01",
    );
    assert_eq!(run(&ok), vec![]);
    assert_eq!(
        run(&decision(json!({"kind": "agent"}), "2026-12-01")),
        vec![]
    );

    // the old plain string is now an error, at the field
    let found = run(&decision(json!("PO"), "2026-12-01"));
    assert!(has(&found, "/decisions/0/by", "schema"), "{found:?}");
    // `kind` is required, and must be agent|human
    let found = run(&decision(json!({"name": "PO"}), "2026-12-01"));
    assert!(has(&found, "/decisions/0/by", "schema"), "{found:?}");
    let found = run(&decision(json!({"kind": "robot"}), "2026-12-01"));
    assert!(has(&found, "/decisions/0/by/kind", "schema"), "{found:?}");
    // and it is required at all
    let mut d = decision(json!({"kind": "human"}), "2026-12-01");
    d["decisions"][0].as_object_mut().unwrap().remove("by");
    assert_eq!(run(&d), vec![("/decisions/0".to_string(), "schema")]);
}

// ---- S9: no null -----------------------------------------------------------------------

#[test]
fn s9_null_is_rejected_for_every_optional_field() {
    // (pointer of the parent object, optional keys it has in `full()`)
    let parents: [(&str, &[&str]); 7] = [
        ("/brief", &["actors", "in_scope", "out_of_scope", "sources"]),
        (
            "/checks/0",
            &[
                "commit",
                "checked_at",
                "by",
                "covers",
                "automated",
                "retired",
            ],
        ),
        ("/checks/0/by", &["name", "harness", "session"]),
        ("/open_items/0", &["blocks", "resolution"]),
        ("/decisions/0", &["supersedes", "sources"]),
        ("/decisions/0/by", &["name", "harness", "session"]),
        ("", &[]),
    ];
    assert_eq!(
        run(&full()),
        vec![],
        "baseline: every optional field present"
    );
    assert_eq!(warnings(&full()), vec![]);
    let mut n = 0;
    for (parent, keys) in parents {
        for key in keys {
            let mut d = full();
            d.pointer_mut(parent).unwrap()[*key] = json!(null);
            let ptr = format!("{parent}/{key}");
            assert_eq!(run(&d), vec![(ptr.clone(), "null")], "{ptr}");
            n += 1;
        }
    }
    assert_eq!(n, 4 + 6 + 3 + 2 + 2 + 3, "keep in step with `full()`");
}

#[test]
fn s9_null_in_a_required_field_is_a_type_error_and_absent_optionals_are_fine() {
    let mut d = base();
    d["brief"]["goal"] = json!(null);
    assert_eq!(run(&d), vec![("/brief/goal".to_string(), "schema")]);
    // omitting an optional key is how "unknown" is written
    assert_eq!(run(&base()), vec![]);
    // all null positions in one file are reported, not just the first
    let mut d = full();
    d["brief"]["actors"] = json!(null);
    d["checks"][0]["covers"] = json!(null);
    d["decisions"][0]["supersedes"] = json!(null);
    assert_eq!(run(&d).len(), 3);
}

#[test]
fn every_problem_is_reported_not_just_the_first() {
    let mut d = base();
    d["checks"][0]["evidence"] = json!([]);
    d["checks"][0]["covers"] = json!(["/abs"]);
    d["checks"][1]["id"] = json!("CHK-AB-01");
    assert!(run(&d).len() >= 3);
}

#[test]
fn covers_brace_expansion_is_bounded() {
    let many = "{a,b,c,d}".repeat(5); // 4^5 = 1024 variants
    assert_eq!(
        covers_glob_error(&many),
        Some("too many `{a,b}` alternatives")
    );
}

/// BR-N05: a check that an *open* item blocks must stay `not_verified`.
#[test]
fn br_n05_blocked_check_cannot_be_judged() {
    let blocked = |status: &str, item: &str, retired: bool| {
        let mut d = base();
        d["checks"][0]["status"] = json!(status);
        if retired {
            d["checks"][0]["retired"] = json!(true);
        }
        let mut oi = json!({"id": "OI-01", "kind": "risk", "owner": "BE", "text": "x",
            "status": item, "blocks": ["CHK-AB-01"]});
        if item == "resolved" {
            oi["resolution"] = json!("done");
        }
        d["open_items"] = json!([oi]);
        run(&d)
    };
    for status in ["pass", "fail"] {
        assert!(
            has(
                &blocked(status, "open", false),
                "/open_items/0/blocks/0",
                "BR-N05"
            ),
            "{status}"
        );
        // resolved item: no longer blocks
        assert!(blocked(status, "resolved", false).is_empty(), "{status}");
        // retired check: out of the active set
        assert!(blocked(status, "open", true).is_empty(), "{status}");
    }
    let mut d = base();
    d["checks"][1]["status"] = json!("not_verified");
    d["open_items"] = json!([{"id": "OI-01", "kind": "risk", "owner": "BE", "text": "x",
        "status": "open", "blocks": ["CHK-AB-02"]}]);
    assert!(run(&d).is_empty(), "{:?}", run(&d));
}
