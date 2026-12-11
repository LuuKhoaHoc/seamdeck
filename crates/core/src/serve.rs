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

use serde_json::Value;

use crate::rpc::{self, Settings, error};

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
        if let Some(reply) = rpc::respond(&line, &mut host, settings, "serve") {
            writeln!(out, "{reply}")?;
        }
    }
}
