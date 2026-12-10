//! `seamdeck` binary: a thin shell over `seamdeck-core`. No business logic here (BR-X08).

use std::path::PathBuf;
use std::process::ExitCode;

use clap::{Parser, Subcommand};
use seamdeck_core::{against, scan, schema};

/// Exit codes: 0 ok, 1 validation problems found, 2 usage or environment error.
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
        /// Also fail if a check id disappeared or was reused, compared with this git ref.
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
    let files = match scan::discover(path.as_deref()) {
        Ok(f) => f,
        Err(e) => return usage_error(&format!("{}: {e}", display(&path))),
    };
    if files.is_empty() && path.is_some() {
        return usage_error(&format!("no insight.json found under {}", display(&path)));
    }

    let report = scan::validate_files(&files);
    let mut problems = report.diagnostics.clone();

    if let Some(git_ref) = &against_ref {
        match against::check_against(&files, git_ref) {
            Ok(d) => problems.extend(d),
            Err(e) => return usage_error(&e),
        }
    }

    for d in &problems {
        eprintln!("error: {d}");
    }
    let retired = report.retired_count();
    println!(
        "topics: {}, checks: {} ({} retired), invalid files: {}, errors: {}",
        report.topics.len(),
        report.check_count(),
        retired,
        report.invalid_files,
        problems.len(),
    );
    if problems.is_empty() {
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
