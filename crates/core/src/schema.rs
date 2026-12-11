//! Generated artifacts (BR-X11, D11): JSON Schema via `schemars`, TypeScript via `ts-rs`.
//! Both come from the Rust types in [`crate::model`]; nothing is hand-written.

use std::fs;
use std::io;
use std::path::{Path, PathBuf};

use schemars::Schema;
use schemars::generate::SchemaSettings;
use schemars::transform::RecursiveTransform;
use serde_json::Value;
use ts_rs::{Config, TS};

use crate::canonical::sorted_pretty;
use crate::model::Insight;

pub const SCHEMA_FILE: &str = "insight.schema.json";
pub const TS_DIR: &str = "ts";

/// The JSON Schema of `insight.json` v1, as stable pretty-printed text.
///
/// An optional field is "may be absent", never "may be `null`" (S9): `schemars` models
/// `Option<T>` as `T | null`, so the `null` branch is stripped from the output. The reader
/// enforces the same rule, see [`crate::validate::parse_source`].
pub fn insight_schema_string() -> String {
    let schema = SchemaSettings::default()
        .with_transform(RecursiveTransform(strip_null))
        .into_generator()
        .into_root_schema_for::<Insight>();
    sorted_pretty(serde_json::to_value(schema).expect("schema serializes"))
}

/// `{"type": ["array", "null"]}` -> `{"type": "array"}`; `{"anyOf": [X, {"type": "null"}]}` -> `X`.
fn strip_null(schema: &mut Schema) {
    let Some(obj) = schema.as_object_mut() else {
        return;
    };
    if let Some(Value::Array(types)) = obj.get_mut("type") {
        types.retain(|t| t != "null");
        if types.len() == 1 {
            let only = types.remove(0);
            obj.insert("type".into(), only);
        }
    }
    if let Some(Value::Array(variants)) = obj.get_mut("anyOf") {
        variants.retain(|v| v != &serde_json::json!({"type": "null"}));
        if variants.len() == 1 {
            let Value::Object(only) = variants.remove(0) else {
                return;
            };
            obj.remove("anyOf");
            obj.extend(only);
        }
    }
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
