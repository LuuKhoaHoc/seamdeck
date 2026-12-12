//! `seamdeck export` (spec 03 BR-Q08, P2k): the check table of one topic, for the MR
//! description (Markdown) or for QC's sheet (CSV). Read-only.
//!
//! Columns are fixed: `ID, Check, Layer, How, Dev, Dev evidence, QC, QC evidence`. QC fills the
//! QC columns in its own tool and pastes the table back on the MR (spec 03 §4.3); seamdeck never
//! writes them. Retired checks are left out.

use std::path::Path;

use serde_json::Value;

use crate::context::{self, Selector};
use crate::insight;
use crate::scan::DEFAULT_ROOT;
use crate::work::WorkError;

pub const COLUMNS: [&str; 8] = [
    "ID",
    "Check",
    "Layer",
    "How",
    "Dev",
    "Dev evidence",
    "QC",
    "QC evidence",
];

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Format {
    /// GitHub/GitLab Markdown table with a one-line heading.
    Mr,
    /// UTF-8 with BOM and CRLF so Excel and Sheets read Vietnamese right (BR-Q08).
    Csv,
}

impl Format {
    pub fn parse(s: &str) -> Option<Self> {
        match s {
            "mr" | "md" | "markdown" => Some(Self::Mr),
            "csv" => Some(Self::Csv),
            _ => None,
        }
    }
}

fn s<'a>(v: &'a Value, k: &str) -> &'a str {
    v[k].as_str().unwrap_or("")
}

/// One row per live check, in file order.
pub fn rows(doc: &Value) -> Vec<[String; 8]> {
    doc["checks"]
        .as_array()
        .into_iter()
        .flatten()
        .filter(|c| c["retired"] != true)
        .map(|c| {
            let status = s(c, "status");
            let dev = match c["commit"].as_str() {
                Some(sha) if status != "not_verified" => {
                    format!("{status} @{}", &sha[..sha.len().min(7)])
                }
                _ => status.to_owned(),
            };
            let evidence: Vec<&str> = c["evidence"]
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(Value::as_str)
                .collect();
            [
                s(c, "id").to_owned(),
                s(c, "text").to_owned(),
                s(c, "layer").to_owned(),
                s(c, "how").to_owned(),
                dev,
                evidence.join(" "),
                String::new(),
                String::new(),
            ]
        })
        .collect()
}

fn md_cell(x: &str) -> String {
    x.replace('\\', "\\\\")
        .replace('|', "\\|")
        .replace(['\r', '\n'], " ")
}

fn csv_cell(x: &str) -> String {
    if x.contains([',', '"', '\n', '\r']) {
        format!("\"{}\"", x.replace('"', "\"\""))
    } else {
        x.to_owned()
    }
}

/// Render the table of one topic document.
pub fn render(doc: &Value, format: Format) -> String {
    let rows = rows(doc);
    match format {
        Format::Mr => {
            let refs: Vec<&str> = doc["refs"]
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(Value::as_str)
                .collect();
            let mut out = format!(
                "**Checks · {}**{}\n\n| {} |\n|{}\n",
                s(doc, "topic"),
                if refs.is_empty() {
                    String::new()
                } else {
                    format!(" ({})", refs.join(", "))
                },
                COLUMNS.join(" | "),
                "---|".repeat(COLUMNS.len())
            );
            for r in &rows {
                let cells: Vec<String> = r.iter().map(|c| md_cell(c)).collect();
                out.push_str(&format!("| {} |\n", cells.join(" | ")));
            }
            out
        }
        Format::Csv => {
            let mut out = String::from("\u{feff}");
            let line = |cells: Vec<String>| cells.join(",") + "\r\n";
            out.push_str(&line(COLUMNS.iter().map(|c| csv_cell(c)).collect()));
            for r in &rows {
                out.push_str(&line(r.iter().map(|c| csv_cell(c)).collect()));
            }
            out
        }
    }
}

/// The table of the topic `sel` names (same matching as `seamdeck_context`).
pub fn export(project: &Path, sel: &Selector, format: Format) -> Result<String, WorkError> {
    let all = insight::read(project)?;
    let (by, value, hits) = context::select(project, &all, sel);
    match hits.as_slice() {
        [one] => Ok(render(&one["insight"], format)),
        [] => Err(WorkError::Invalid(format!(
            "no topic in {DEFAULT_ROOT} matches {by} \"{value}\""
        ))),
        many => Err(WorkError::Invalid(format!(
            "{} topics match {by} \"{value}\"; pass one topic",
            many.len()
        ))),
    }
}
