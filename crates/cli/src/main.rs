//! `seamdeck` binary: a thin shell over `seamdeck-core`. No business logic here (BR-X08).

use std::io::Write;
use std::path::PathBuf;
use std::process::ExitCode;

use clap::{Parser, Subcommand};
use seamdeck_core::work::config;
use seamdeck_core::{against, rpc, scan, schema};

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
    /// Run one command of the host contract and print its JSON result (exit 1 on a command error).
    Call {
        /// e.g. ping, work.cli, work.http, work.config.get
        method: String,
        /// Parameters as a JSON object.
        #[arg(default_value = "{}")]
        params: String,
        /// The host the call speaks for; its capabilities come from work.json.
        #[arg(long, default_value = "cli")]
        host: String,
    },
    /// Run the per-user JSON-RPC server that out-of-process hosts share (one per user).
    Serve {
        /// Directory for serve.sock and serve.lock (default: $XDG_RUNTIME_DIR/seamdeck).
        #[arg(long)]
        dir: Option<PathBuf>,
    },
    /// Open the UI in a browser tab: serves ui/dist and a token-protected JSON-RPC endpoint on
    /// 127.0.0.1 (host id `web`).
    Web {
        /// Port on 127.0.0.1 (0: any free port).
        #[arg(long, default_value_t = 0)]
        port: u16,
        /// Directory with the built UI (index.html, seamdeck.js, seamdeck.css).
        #[arg(long, default_value = "ui/dist")]
        ui: PathBuf,
        /// Project whose docs/insights/ the Insight page opens first (default: the current
        /// directory when it has one). The page can switch to another.
        #[arg(long)]
        project: Option<PathBuf>,
    },
    /// Show or change what a host may do (off until turned on here or in the settings page).
    Host {
        /// Host id: omp, codex, hermes, web, cli...
        id: String,
        /// Let Work change the tracker from this host (move, edit, comment, merge...).
        #[arg(long, value_name = "on|off", value_parser = on_off)]
        write: Option<bool>,
        /// Let this host delete insight files.
        #[arg(long, value_name = "on|off", value_parser = on_off)]
        insight_delete: Option<bool>,
    },
}

fn on_off(s: &str) -> Result<bool, String> {
    match s {
        "on" => Ok(true),
        "off" => Ok(false),
        _ => Err("expected on or off".into()),
    }
}

fn main() -> ExitCode {
    match Cli::parse().command {
        Command::Validate { path, against } => validate(path, against),
        Command::Schema { out } => write_schema(out),
        Command::Call {
            method,
            params,
            host,
        } => call(&method, &params, host),
        Command::Serve { dir } => serve(dir),
        Command::Web { port, ui, project } => web(port, &ui, project),
        Command::Host {
            id,
            write,
            insight_delete,
        } => host(&id, write, insight_delete),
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

fn work_json() -> Result<PathBuf, ExitCode> {
    config::default_path().ok_or_else(|| usage_error("cannot find the config directory (set HOME)"))
}

fn call(method: &str, params: &str, host: String) -> ExitCode {
    let params: serde_json::Value = match serde_json::from_str(params) {
        Ok(v @ serde_json::Value::Object(_)) => v,
        _ => return usage_error("params must be a JSON object"),
    };
    let config_path = match work_json() {
        Ok(p) => p,
        Err(code) => return code,
    };
    let ctx = rpc::Context {
        host,
        config_path,
        audit_path: config::default_audit_path(),
        transport: "call",
    };
    match rpc::dispatch(&ctx, method, &params) {
        Ok(v) => {
            println!("{}", serde_json::to_string_pretty(&v).unwrap_or_default());
            ExitCode::SUCCESS
        }
        Err(e) => {
            eprintln!(
                "{}",
                serde_json::to_string_pretty(&e.to_json()).unwrap_or_default()
            );
            ExitCode::from(1)
        }
    }
}

fn web(port: u16, ui: &std::path::Path, project: Option<PathBuf>) -> ExitCode {
    let config_path = match work_json() {
        Ok(p) => p,
        Err(code) => return code,
    };
    let w = match seamdeck_core::web::bind(port, ui) {
        Ok(w) => w,
        Err(e) => return usage_error(&e),
    };
    // stdout may be a pipe that closes early; the server keeps running either way
    let mut out = std::io::stdout();
    let project = project
        .or_else(|| {
            std::env::current_dir()
                .ok()
                .filter(|d| d.join("docs/insights").is_dir())
        })
        .and_then(|p| std::fs::canonicalize(p).ok());
    let link = match &project {
        Some(p) => format!("{}&project={}", w.url(), percent(&p.to_string_lossy())),
        None => w.url(),
    };
    let _ = writeln!(out, "seamdeck web: open {link}");
    let _ = out.flush();
    eprintln!("(the link holds a one-run token; anyone with it can act as the `web` host)");
    let settings = rpc::Settings {
        config_path,
        audit_path: config::default_audit_path(),
    };
    match w.run(settings) {
        Ok(()) => ExitCode::SUCCESS,
        Err(e) => usage_error(&e),
    }
}

#[cfg(unix)]
fn serve(dir: Option<PathBuf>) -> ExitCode {
    use seamdeck_core::rpc::Settings;
    use seamdeck_core::serve::{self, Start};
    let Some(dir) = dir.or_else(serve::default_dir) else {
        return usage_error("cannot find a runtime directory (set XDG_RUNTIME_DIR or HOME)");
    };
    let config_path = match work_json() {
        Ok(p) => p,
        Err(code) => return code,
    };
    match serve::bind(&dir) {
        Ok(Start::AlreadyRunning(sock)) => {
            println!("seamdeck serve is already running on {}", sock.display());
            ExitCode::SUCCESS
        }
        Ok(Start::Serving(server)) => {
            println!("seamdeck serve listening on {}", server.socket().display());
            let settings = Settings {
                config_path,
                audit_path: config::default_audit_path(),
            };
            match server.run(settings) {
                Ok(()) => ExitCode::SUCCESS,
                Err(e) => usage_error(&e),
            }
        }
        Err(e) => usage_error(&e),
    }
}

#[cfg(not(unix))]
fn serve(_dir: Option<PathBuf>) -> ExitCode {
    usage_error("seamdeck serve is not available on Windows yet (named pipe transport is planned)")
}

fn host(id: &str, write: Option<bool>, insight_delete: Option<bool>) -> ExitCode {
    let path = match work_json() {
        Ok(p) => p,
        Err(code) => return code,
    };
    let audit = config::default_audit_path();
    match rpc::set_host(&path, audit.as_deref(), "cli", id, write, insight_delete) {
        Ok(h) => {
            let on = |b: bool| if b { "on" } else { "off" };
            println!(
                "{id}: write {}, insight-delete {}",
                on(h.write),
                on(h.insight_delete)
            );
            ExitCode::SUCCESS
        }
        Err(e) => usage_error(&e),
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

/// Percent-encode a path for the URL fragment (unreserved characters and `/` stay).
fn percent(s: &str) -> String {
    s.bytes()
        .map(|b| {
            if b.is_ascii_alphanumeric() || b"-._~/".contains(&b) {
                (b as char).to_string()
            } else {
                format!("%{b:02X}")
            }
        })
        .collect()
}
