//! Parse and validate one `insight.json` document.
//!
//! Two layers: structural (serde, strict: unknown fields and wrong types are errors, reported
//! with a JSON pointer) and semantic (the business rules below). The semantic layer reports
//! every problem it finds, not just the first one.

use std::collections::{HashMap, HashSet};
use std::path::Path;

use chrono::DateTime;
use serde_json::Value;
use url::Url;

use crate::diagnostic::Diagnostic;
use crate::model::{Check, Insight, OpenItemStatus, SUPPORTED_VERSION, Status};

/// `^[A-Z][A-Z0-9]{1,5}$`
pub fn is_topic_id(s: &str) -> bool {
    let b = s.as_bytes();
    (2..=6).contains(&b.len())
        && b[0].is_ascii_uppercase()
        && b[1..]
            .iter()
            .all(|c| c.is_ascii_uppercase() || c.is_ascii_digit())
}

/// `^CHK-[A-Z][A-Z0-9]{1,5}-[0-9]{2,}$`. Returns the topic part.
pub fn check_id_topic(id: &str) -> Option<&str> {
    let rest = id.strip_prefix("CHK-")?;
    let (topic, num) = rest.rsplit_once('-')?;
    (is_topic_id(topic) && num.len() >= 2 && num.bytes().all(|c| c.is_ascii_digit()))
        .then_some(topic)
}

/// Parse and validate a document. `Ok` means zero problems.
pub fn validate_source(file: &Path, src: &str) -> Result<Insight, Vec<Diagnostic>> {
    let insight = parse_source(file, src)?;
    let diags = validate_insight(file, &insight);
    if diags.is_empty() {
        Ok(insight)
    } else {
        Err(diags)
    }
}

/// Structural layer only: JSON syntax, version, strict shape.
pub fn parse_source(file: &Path, src: &str) -> Result<Insight, Vec<Diagnostic>> {
    let value: Value = serde_json::from_str(src).map_err(|e| {
        vec![Diagnostic::new(
            file,
            "",
            "json",
            format!(
                "invalid JSON at line {}, column {}: {e}",
                e.line(),
                e.column()
            ),
        )]
    })?;

    if let Some(v) = value.get("version").and_then(Value::as_i64)
        && v != i64::from(SUPPORTED_VERSION)
    {
        return Err(vec![Diagnostic::new(
            file,
            "/version",
            "version",
            format!("unsupported version {v}; this build supports {SUPPORTED_VERSION}"),
        )]);
    }

    serde_path_to_error::deserialize::<_, Insight>(value).map_err(|e| {
        vec![Diagnostic::new(
            file,
            pointer_of(e.path()),
            "schema",
            e.inner().to_string(),
        )]
    })
}

fn pointer_of(path: &serde_path_to_error::Path) -> String {
    use serde_path_to_error::Segment;
    let mut out = String::new();
    for seg in path.iter() {
        out.push('/');
        match seg {
            Segment::Seq { index } => out.push_str(&index.to_string()),
            Segment::Map { key } => out.push_str(&key.replace('~', "~0").replace('/', "~1")),
            Segment::Enum { variant } => out.push_str(variant),
            Segment::Unknown => out.push('?'),
        }
    }
    out
}

/// Semantic layer. All rules, all problems.
pub fn validate_insight(file: &Path, doc: &Insight) -> Vec<Diagnostic> {
    let mut d = Vec::new();
    let mut push = |ptr: String, rule: &'static str, msg: String| {
        d.push(Diagnostic::new(file, ptr, rule, msg));
    };

    if !is_topic_id(&doc.topic) {
        push(
            "/topic".into(),
            "BR-Q02",
            format!("topic `{}` must match ^[A-Z][A-Z0-9]{{1,5}}$", doc.topic),
        );
    }
    for (i, r) in doc.refs.iter().enumerate() {
        if r.trim().is_empty() {
            push(format!("/refs/{i}"), "refs", "empty ref".into());
        }
    }
    if doc.brief.goal.trim().is_empty() {
        push(
            "/brief/goal".into(),
            "brief",
            "goal must not be empty".into(),
        );
    }

    // Check ids: format, topic match, uniqueness.
    let mut first_seen: HashMap<&str, usize> = HashMap::new();
    for (i, c) in doc.checks.iter().enumerate() {
        match check_id_topic(&c.id) {
            None => push(
                format!("/checks/{i}/id"),
                "BR-Q01",
                format!("check id `{}` must match CHK-<TOPIC>-NN", c.id),
            ),
            Some(t) if t != doc.topic => push(
                format!("/checks/{i}/id"),
                "BR-Q01",
                format!(
                    "check id `{}` does not belong to topic `{}`",
                    c.id, doc.topic
                ),
            ),
            Some(_) => {}
        }
        if let Some(prev) = first_seen.insert(&c.id, i) {
            push(
                format!("/checks/{i}/id"),
                "BR-Q01",
                format!("duplicate check id `{}` (first at /checks/{prev})", c.id),
            );
        }
        validate_check(c, i, &mut push);
    }

    let known: HashSet<&str> = doc.checks.iter().map(|c| c.id.as_str()).collect();

    for (i, o) in doc.open_items.iter().enumerate() {
        if o.owner.trim().is_empty() {
            push(
                format!("/open_items/{i}/owner"),
                "BR-N06",
                "open item needs an owner".into(),
            );
        }
        if o.text.trim().is_empty() {
            push(
                format!("/open_items/{i}/text"),
                "BR-N06",
                "empty text".into(),
            );
        }
        if o.status == OpenItemStatus::Resolved
            && o.resolution.as_deref().is_none_or(|r| r.trim().is_empty())
        {
            push(
                format!("/open_items/{i}/resolution"),
                "BR-N06",
                format!("open item `{}` is resolved but has no resolution", o.id),
            );
        }
        for (j, b) in o.blocks.iter().flatten().enumerate() {
            if !known.contains(b.as_str()) {
                push(
                    format!("/open_items/{i}/blocks/{j}"),
                    "blocks",
                    format!("blocks `{b}` but no such check exists in this topic"),
                );
            }
        }
    }

    for (i, dec) in doc.decisions.iter().enumerate() {
        if DateTime::parse_from_rfc3339(&dec.at).is_err() {
            push(
                format!("/decisions/{i}/at"),
                "time",
                format!("`{}` is not an RFC 3339 date-time", dec.at),
            );
        }
    }
    d
}

fn validate_check(c: &Check, i: usize, push: &mut impl FnMut(String, &'static str, String)) {
    if c.text.trim().is_empty() {
        push(
            format!("/checks/{i}/text"),
            "check",
            "text must not be empty".into(),
        );
    }
    if c.how.trim().is_empty() {
        push(
            format!("/checks/{i}/how"),
            "check",
            "how must not be empty".into(),
        );
    }

    let judged = matches!(c.status, Status::Pass | Status::Fail);
    if judged {
        if c.evidence.is_empty() {
            push(
                format!("/checks/{i}/evidence"),
                "BR-N03",
                format!(
                    "`{}` is {} but has no evidence",
                    c.id,
                    status_word(c.status)
                ),
            );
        }
        if c.checked_at.is_none() {
            push(
                format!("/checks/{i}/checked_at"),
                "BR-N03",
                format!(
                    "`{}` is {} but has no checked_at",
                    c.id,
                    status_word(c.status)
                ),
            );
        }
        if c.by.is_none() {
            push(
                format!("/checks/{i}/by"),
                "BR-S02",
                format!("`{}` is {} but has no by.kind", c.id, status_word(c.status)),
            );
        }
    }

    for (j, e) in c.evidence.iter().enumerate() {
        if !is_http_url(e) {
            push(
                format!("/checks/{i}/evidence/{j}"),
                "evidence",
                format!("`{e}` is not an http(s) URL"),
            );
        }
    }
    if let Some(t) = &c.checked_at
        && DateTime::parse_from_rfc3339(t).is_err()
    {
        push(
            format!("/checks/{i}/checked_at"),
            "time",
            format!("`{t}` is not an RFC 3339 date-time"),
        );
    }
    if let Some(sha) = &c.commit
        && (!(7..=40).contains(&sha.len()) || !sha.bytes().all(|b| b.is_ascii_hexdigit()))
    {
        push(
            format!("/checks/{i}/commit"),
            "commit",
            format!("`{sha}` is not a 7-40 char hex commit id"),
        );
    }
    for (j, g) in c.covers.iter().flatten().enumerate() {
        if let Some(why) = covers_glob_error(g) {
            push(
                format!("/checks/{i}/covers/{j}"),
                "BR-S01",
                format!("`{g}`: {why}"),
            );
        }
    }
}

fn status_word(s: Status) -> &'static str {
    match s {
        Status::NotVerified => "not_verified",
        Status::Pass => "pass",
        Status::Fail => "fail",
    }
}

fn is_http_url(s: &str) -> bool {
    Url::parse(s).is_ok_and(|u| matches!(u.scheme(), "http" | "https") && u.has_host())
}

/// BR-S01: `covers` globs are repo-relative: no absolute path, no `..`, valid glob syntax.
pub fn covers_glob_error(glob: &str) -> Option<&'static str> {
    if glob.trim().is_empty() {
        return Some("empty glob");
    }
    let b = glob.as_bytes();
    if glob.starts_with(['/', '\\', '~'])
        || (b.len() >= 2 && b[1] == b':' && b[0].is_ascii_alphabetic())
    {
        return Some("absolute path not allowed (must be relative to the repo root)");
    }
    if glob.split(['/', '\\']).any(|seg| seg == "..") {
        return Some("`..` not allowed");
    }
    if globset::Glob::new(glob).is_err() {
        return Some("invalid glob syntax");
    }
    None
}
