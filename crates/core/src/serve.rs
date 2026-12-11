//! `seamdeck serve`: the one JSON-RPC 2.0 server each user runs (BR-X07). Hosts that live in
//! another process (Hermes shim, MCP, web, Codex bridge) all talk to it.
//!
//! Wire format: one JSON object per line, both ways (no batches). The first request on a
//! connection must be `hello {host, requires?}`; it fixes the host id for that connection and
//! checks the contract version (BR-X02). Every later request is routed by [`rpc::dispatch`].
//!
//! Only the user can reach it: the runtime directory is 0700 and owned by the user, the socket is
//! 0600. A second `serve` sees the lock held and leaves the running one alone.

use std::fs::{self, File, OpenOptions, TryLockError};
use std::io::{BufRead, BufReader, Read, Write};
use std::os::unix::fs::{DirBuilderExt, MetadataExt, OpenOptionsExt, PermissionsExt};
use std::os::unix::net::{UnixListener, UnixStream};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::thread;

use serde_json::{Value, json};

use crate::rpc::{self, Context, RpcError};

/// A request line longer than this closes the connection.
pub const MAX_LINE: usize = 8 * 1024 * 1024;
/// Open connections beyond this are refused.
pub const MAX_CONNECTIONS: usize = 64;

/// `$XDG_RUNTIME_DIR/seamdeck`; without it (macOS), `$TMPDIR/seamdeck-<uid>`.
pub fn default_dir() -> Option<PathBuf> {
    if let Some(d) = std::env::var_os("XDG_RUNTIME_DIR").map(PathBuf::from)
        && d.is_absolute()
    {
        return Some(d.join("seamdeck"));
    }
    let uid = fs::metadata(std::env::var_os("HOME")?).ok()?.uid();
    Some(std::env::temp_dir().join(format!("seamdeck-{uid}")))
}

pub fn socket_path(dir: &Path) -> PathBuf {
    dir.join("serve.sock")
}

/// Where `serve` reads its settings from.
#[derive(Debug, Clone)]
pub struct Settings {
    pub config_path: PathBuf,
    pub audit_path: Option<PathBuf>,
}

pub enum Start {
    Serving(Server),
    /// Another `serve` holds the lock; its socket.
    AlreadyRunning(PathBuf),
}

pub struct Server {
    listener: UnixListener,
    socket: PathBuf,
    _lock: File,
}

/// Take the lock and bind the socket, or report the `serve` that already runs.
pub fn bind(dir: &Path) -> Result<Start, String> {
    let at = |e: std::io::Error| format!("{}: {e}", dir.display());
    fs::DirBuilder::new()
        .recursive(true)
        .mode(0o700)
        .create(dir)
        .map_err(at)?;
    let lock_path = dir.join("serve.lock");
    let lock = OpenOptions::new()
        .read(true)
        .write(true)
        .create(true)
        .truncate(false)
        .mode(0o600)
        .custom_flags(libc::O_NOFOLLOW)
        .open(&lock_path)
        .map_err(|e| format!("{}: {e}", lock_path.display()))?;
    // The directory must be ours and closed to others, or someone else could swap the socket.
    let d = fs::symlink_metadata(dir).map_err(at)?;
    let mine = lock.metadata().map_err(at)?.uid();
    if !d.is_dir() || d.uid() != mine || d.mode() & 0o077 != 0 {
        return Err(format!(
            "{}: must be a directory owned by you with mode 0700",
            dir.display()
        ));
    }
    let socket = socket_path(dir);
    match lock.try_lock() {
        Ok(()) => {}
        Err(TryLockError::WouldBlock) => return Ok(Start::AlreadyRunning(socket)),
        Err(TryLockError::Error(e)) => return Err(format!("{}: {e}", lock_path.display())),
    }
    let _ = lock.set_len(0);
    let _ = (&lock).write_all(format!("{}\n", std::process::id()).as_bytes());
    // Holding the lock, so a socket left here is from a `serve` that died.
    if fs::symlink_metadata(&socket).is_ok() {
        fs::remove_file(&socket).map_err(|e| format!("{}: {e}", socket.display()))?;
    }
    let listener = UnixListener::bind(&socket).map_err(|e| format!("{}: {e}", socket.display()))?;
    fs::set_permissions(&socket, fs::Permissions::from_mode(0o600))
        .map_err(|e| format!("{}: {e}", socket.display()))?;
    Ok(Start::Serving(Server {
        listener,
        socket,
        _lock: lock,
    }))
}

impl Server {
    pub fn socket(&self) -> &Path {
        &self.socket
    }

    /// Accept connections until the process ends; one thread per connection.
    pub fn run(&self, settings: Settings) -> Result<(), String> {
        let settings = Arc::new(settings);
        let open = Arc::new(AtomicUsize::new(0));
        for stream in self.listener.incoming() {
            let Ok(mut stream) = stream else { continue };
            if open.fetch_add(1, Ordering::SeqCst) >= MAX_CONNECTIONS {
                open.fetch_sub(1, Ordering::SeqCst);
                let e = error(Value::Null, -32000, "Busy", "too many open connections");
                let _ = writeln!(stream, "{e}");
                continue;
            }
            let (settings, open) = (Arc::clone(&settings), Arc::clone(&open));
            thread::spawn(move || {
                let _ = handle(stream, &settings);
                open.fetch_sub(1, Ordering::SeqCst);
            });
        }
        Ok(())
    }
}

impl Drop for Server {
    fn drop(&mut self) {
        let _ = fs::remove_file(&self.socket);
    }
}

fn handle(stream: UnixStream, settings: &Settings) -> std::io::Result<()> {
    let mut reader = BufReader::new(stream.try_clone()?);
    let mut out = stream;
    let mut host: Option<String> = None;
    loop {
        let mut line = Vec::new();
        let n = (&mut reader)
            .take(MAX_LINE as u64 + 1)
            .read_until(b'\n', &mut line)?;
        if n == 0 {
            return Ok(());
        }
        if line.len() > MAX_LINE {
            let e = error(
                Value::Null,
                -32600,
                "InvalidRequest",
                "request larger than 8 MB",
            );
            return writeln!(out, "{e}");
        }
        if line.iter().all(u8::is_ascii_whitespace) {
            continue;
        }
        if let Some(reply) = respond(&line, &mut host, settings) {
            writeln!(out, "{reply}")?;
        }
    }
}

fn error(id: Value, code: i64, kind: &str, message: &str) -> Value {
    json!({"jsonrpc": "2.0", "id": id,
        "error": {"code": code, "message": message, "data": {"kind": kind}}})
}

/// Answer one request line. None for a notification (a request without `id`).
pub fn respond(line: &[u8], host: &mut Option<String>, settings: &Settings) -> Option<Value> {
    let req: Value = match serde_json::from_slice(line) {
        Ok(v) => v,
        Err(e) => return Some(error(Value::Null, -32700, "ParseError", &e.to_string())),
    };
    let Value::Object(o) = &req else {
        let m = "a request is one JSON object (batches are not supported)";
        return Some(error(Value::Null, -32600, "InvalidRequest", m));
    };
    let id = o.get("id").cloned();
    let reply_id = id.clone().unwrap_or(Value::Null);
    let method = match (o.get("jsonrpc"), o.get("method")) {
        (Some(Value::String(v)), Some(Value::String(m))) if v == "2.0" => m.as_str(),
        _ => {
            let m = "a request needs \"jsonrpc\": \"2.0\" and a method";
            return Some(error(reply_id, -32600, "InvalidRequest", m));
        }
    };
    let empty = json!({});
    let params = match o.get("params") {
        None | Some(Value::Null) => &empty,
        Some(p @ Value::Object(_)) => p,
        Some(_) => {
            return Some(error(
                reply_id,
                -32602,
                "InvalidParams",
                "params must be an object",
            ));
        }
    };
    let result = match (method, host.as_deref()) {
        ("hello", None) => hello(params, host, settings),
        ("hello", Some(_)) => Err(RpcError {
            code: -32600,
            kind: "InvalidRequest",
            message: "hello was already sent on this connection".into(),
        }),
        (_, None) => Err(RpcError {
            code: -32000,
            kind: "HelloRequired",
            message: "send hello {host} first".into(),
        }),
        (m, Some(h)) => rpc::dispatch(&context(h, settings), m, params),
    };
    let id = id?;
    Some(match result {
        Ok(v) => json!({"jsonrpc": "2.0", "id": id, "result": v}),
        Err(e) => json!({"jsonrpc": "2.0", "id": id, "error": e.to_json()}),
    })
}

fn context(host: &str, s: &Settings) -> Context {
    Context {
        host: host.to_owned(),
        config_path: s.config_path.clone(),
        audit_path: s.audit_path.clone(),
        transport: "serve",
    }
}

fn hello(params: &Value, host: &mut Option<String>, s: &Settings) -> Result<Value, RpcError> {
    let h = params.get("host").and_then(Value::as_str).unwrap_or("");
    if let Some(req) = params.get("requires") {
        let req = req.as_str().ok_or_else(|| RpcError {
            code: -32602,
            kind: "InvalidParams",
            message: "requires must be a string like \">=1.0 <2\"".into(),
        })?;
        rpc::check_requires(req)?;
    }
    let pong = rpc::dispatch(&context(h, s), "ping", &json!({}))?;
    *host = Some(h.to_owned());
    Ok(pong)
}
