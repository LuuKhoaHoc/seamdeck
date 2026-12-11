//! `seamdeck` binary: a thin shell over `seamdeck-core`. No business logic here (BR-X08).

use std::path::PathBuf;
use std::process::ExitCode;

use clap::{Parser, Subcommand};
use seamdeck_core::{against, scan, schema};

/// Exit codes: 0 ok (warnings allowed), 1 validation errors found, 2 usage or environment error.
/// Warnings go to stderr and never change the exit code.
#[derive(Parser)]
#[command(name = "seamdeck", version, about)]
struct Cli {
    #[command(subcommand)]
    command: Command,
}

#[derive(Subcommand)]
enum Command {
    /// Validate insight.json files (default: docs/insights/*/insight.json).
    Validate {
        /// An insight.json, a topic dir, a repo root, or an insights root.
        path: Option<PathBuf>,
        /// Also fail if a check id disappeared (or its topic file was deleted), compared with
        /// this git ref. An id whose text changed is a warning.
        #[arg(long, value_name = "GIT_REF")]
        against: Option<String>,
    },
    /// Write schema/insight.schema.json and schema/ts/*.ts from the Rust types.
    Schema {
        /// Output directory.
        #[arg(long, default_value = "schema")]
        out: PathBuf,
    },
}

fn main() -> ExitCode {
    match Cli::parse().command {
        Command::Validate { path, against } => validate(path, against),
        Command::Schema { out } => write_schema(out),
    }
}

fn validate(path: Option<PathBuf>, against_ref: Option<String>) -> ExitCode {
    let found = match scan::discover_scope(path.as_deref()) {
        Ok(f) => f,
        Err(e) => return usage_error(&format!("{}: {e}", display(&path))),
    };
    // With `--against`, an empty scan can still be a finding: every topic may have been deleted.
    if found.files.is_empty() && path.is_some() && against_ref.is_none() {
        return usage_error(&format!("no insight.json found under {}", display(&path)));
    }

    let report = scan::validate_files(&found.files);
    let mut problems = report.diagnostics.clone();

    if let Some(git_ref) = &against_ref {
        match against::check_against(&found.files, found.root.as_deref(), git_ref) {
            Ok(d) => problems.extend(d),
            Err(e) => return usage_error(&e),
        }
    }

    for d in &problems {
        let level = if d.is_error() { "error" } else { "warning" };
        eprintln!("{level}: {d}");
    }
    let errors = problems.iter().filter(|d| d.is_error()).count();
    let retired = report.retired_count();
    println!(
        "topics: {}, checks: {} ({} retired), invalid files: {}, errors: {}, warnings: {}",
        report.topics.len(),
        report.check_count(),
        retired,
        report.invalid_files,
        errors,
        problems.len() - errors,
    );
    if errors == 0 {
        ExitCode::SUCCESS
    } else {
        ExitCode::from(1)
    }
}

fn write_schema(out: PathBuf) -> ExitCode {
    match schema::write_all(&out) {
        Ok(files) => {
            for f in files {
                println!("wrote {}", f.display());
            }
            ExitCode::SUCCESS
        }
        Err(e) => usage_error(&format!("cannot write {}: {e}", out.display())),
    }
}

fn display(p: &Option<PathBuf>) -> String {
    p.as_deref()
        .map_or_else(|| "docs/insights".to_string(), |p| p.display().to_string())
}

fn usage_error(msg: &str) -> ExitCode {
    eprintln!("seamdeck: {msg}");
    ExitCode::from(2)
}
