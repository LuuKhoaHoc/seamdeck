//! Generated artifacts (BR-X11, D11): JSON Schema via `schemars`, TypeScript via `ts-rs`.
//! Both come from the Rust types in [`crate::model`]; nothing is hand-written.

use std::fs;
use std::io;
use std::path::{Path, PathBuf};

use ts_rs::{Config, TS};

use crate::canonical::sorted_pretty;
use crate::model::Insight;

pub const SCHEMA_FILE: &str = "insight.schema.json";
pub const TS_DIR: &str = "ts";

/// The JSON Schema of `insight.json` v1, as stable pretty-printed text.
pub fn insight_schema_string() -> String {
    let schema = schemars::schema_for!(Insight);
    sorted_pretty(serde_json::to_value(schema).expect("schema serializes"))
}

/// Write `<out>/insight.schema.json` and `<out>/ts/*.ts`. Stale `*.ts` files in `<out>/ts`
/// are removed first, so deleting a Rust type shows up as a diff. Returns the files written.
pub fn write_all(out: &Path) -> io::Result<Vec<PathBuf>> {
    fs::create_dir_all(out)?;
    let schema_path = out.join(SCHEMA_FILE);
    fs::write(&schema_path, insight_schema_string())?;

    let ts_dir = out.join(TS_DIR);
    if ts_dir.is_dir() {
        for entry in fs::read_dir(&ts_dir)? {
            let p = entry?.path();
            if p.extension().is_some_and(|e| e == "ts") {
                fs::remove_file(p)?;
            }
        }
    }
    fs::create_dir_all(&ts_dir)?;
    Insight::export_all(&Config::new().with_out_dir(&ts_dir))
        .map_err(|e| io::Error::other(e.to_string()))?;

    let mut written = vec![schema_path];
    let mut ts_files: Vec<PathBuf> = fs::read_dir(&ts_dir)?
        .map(|e| e.map(|e| e.path()))
        .collect::<io::Result<_>>()?;
    ts_files.sort();
    written.extend(ts_files);
    Ok(written)
}
