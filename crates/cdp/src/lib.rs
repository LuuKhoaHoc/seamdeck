//! Codex desktop host (spec 01 §4, P2c): replaces the Python `controller.py` + `ws.py` +
//! `launcher.py` of the codex-work / codex-insights / codex-fast plugins.
//!
//! Codex desktop is an Electron app started with `--remote-debugging-port` (9230). Its CSP blocks
//! fetch to localhost, so the UI cannot reach `seamdeck serve` over HTTP. Instead this module keeps
//! one CDP connection to Codex's page (AC-X07), injects `host.js` on every load, and answers the
//! page through a CDP binding: the page calls `__seamdeckBind(json)`, we run the command and call
//! `window.__seamdeckReply(id, ok, data)` back. Core commands go through [`rpc::dispatch`] with
//! the host id `codex`, so capabilities (`work.write`, `insight.delete`) are Codex's own.
//!
//! Commands the page may send: `rpc {method, params}`, `codex.load {name: ui|mermaid}`,
//! `codex.project`, `codex.open {url}`, `codex.fast {on?}` (only with the `fast` feature). Nothing
//! the page sends is ever evaluated: replies are embedded as JSON literals.

use std::collections::HashMap;
use std::io::ErrorKind;
use std::net::TcpStream;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::mpsc::{self, Receiver, Sender};
use std::sync::{Arc, Mutex};
use std::time::{Duration, SystemTime};
use std::{fs, thread};

use seamdeck_core::rpc::{self, Context, Settings};
use serde_json::{Value, json};
use tungstenite::{Message, WebSocket};

/// Where Codex desktop and the UI bundle are.
#[derive(Clone, Debug)]
pub struct Options {
    /// Codex's DevTools port on 127.0.0.1.
    pub port: u16,
    /// Directory with `host.js`, `seamdeck.js`, `seamdeck.css`, `mermaid.js` (`ui/dist/codex`).
    pub ui: PathBuf,
    /// `work`, `insight`, `fast`.
    pub features: Vec<String>,
    /// `~/.codex`.
    pub codex_home: PathBuf,
    /// The per-client switch file a local proxy reads (Fast).
    pub fast_state: PathBuf,
}

impl Options {
    pub fn new(ui: PathBuf) -> Self {
        let home = std::env::var_os("HOME")
            .map(PathBuf::from)
            .unwrap_or_default();
        let codex_home = std::env::var_os("CODEX_HOME")
            .map(PathBuf::from)
            .unwrap_or_else(|| home.join(".codex"));
        Options {
            port: 9230,
            ui,
            features: vec!["work".into(), "insight".into()],
            codex_home,
            fast_state: home.join(".local/state/router-mux/fast.json"),
        }
    }
}

/// The `originator` header Codex desktop sends; the key in the Fast switch file.
const FAST_KEY: &str = "codex_desktop";
const CALL_TIMEOUT: Duration = Duration::from_secs(60);

/// Keep Codex supplied until the process ends: wait for it, attach, serve, re-attach after it
/// closes. Logs one line per state change on stderr.
pub fn run(opts: Options, settings: Arc<Settings>) -> ! {
    let mut said = String::new();
    let mut say = |s: String| {
        if s != said {
            eprintln!("[codex] {s}");
            said = s;
        }
    };
    loop {
        match page_ws_url(opts.port) {
            Ok(Some(url)) => match attach(&url, &opts, &settings) {
                Ok(()) => say("Codex closed its page; waiting".into()),
                Err(e) => say(format!("lost Codex: {e}")),
            },
            Ok(None) => say(format!("waiting for Codex on port {}", opts.port)),
            Err(_) => say(format!("waiting for Codex on port {}", opts.port)),
        }
        thread::sleep(Duration::from_secs(3));
    }
}

/// The DevTools websocket of Codex's main page (`app://...`), if Codex is up.
pub fn page_ws_url(port: u16) -> Result<Option<String>, String> {
    let body = ureq::get(&format!("http://127.0.0.1:{port}/json/list"))
        .config()
        .timeout_global(Some(Duration::from_secs(2)))
        .build()
        .call()
        .map_err(|e| e.to_string())?
        .body_mut()
        .read_to_string()
        .map_err(|e| e.to_string())?;
    let list: Value = serde_json::from_str(&body).map_err(|e| e.to_string())?;
    Ok(list.as_array().into_iter().flatten().find_map(|t| {
        let page =
            t["type"] == "page" && t["url"].as_str().is_some_and(|u| u.starts_with("app://"));
        page.then(|| t["webSocketDebuggerUrl"].as_str().map(str::to_owned))
            .flatten()
    }))
}

/// One CDP session: an IO thread owns the socket; callers queue messages and wait for replies.
#[derive(Clone)]
struct Cdp {
    out: Sender<String>,
    pending: Arc<Mutex<HashMap<u64, Sender<Value>>>>,
    next: Arc<AtomicU64>,
}

impl Cdp {
    fn call(&self, method: &str, params: Value) -> Result<Value, String> {
        let id = self.next.fetch_add(1, Ordering::SeqCst);
        let (tx, rx) = mpsc::channel();
        self.pending.lock().unwrap().insert(id, tx);
        let msg = json!({"id": id, "method": method, "params": params}).to_string();
        if self.out.send(msg).is_err() {
            self.pending.lock().unwrap().remove(&id);
            return Err("connection closed".into());
        }
        let r = rx.recv_timeout(CALL_TIMEOUT).map_err(|_| {
            self.pending.lock().unwrap().remove(&id);
            format!("{method}: no answer")
        })?;
        if let Some(e) = r.get("error") {
            return Err(format!(
                "{method}: {}",
                e["message"].as_str().unwrap_or("failed")
            ));
        }
        Ok(r["result"].clone())
    }

    /// Evaluate a script in the page and return its value. Scripts are this crate's own files
    /// and JSON literals, never text from the page.
    fn eval(&self, expr: &str) -> Result<Value, String> {
        let r = self.call(
            "Runtime.evaluate",
            json!({"expression": expr, "returnByValue": true, "awaitPromise": true}),
        )?;
        if let Some(ex) = r.get("exceptionDetails") {
            let d = ex["exception"]["description"]
                .as_str()
                .or(ex["text"].as_str());
            return Err(d.unwrap_or("script failed").chars().take(300).collect());
        }
        Ok(r["result"]["value"].clone())
    }
}

fn attach(url: &str, opts: &Options, settings: &Arc<Settings>) -> Result<(), String> {
    let (ws, _) = tungstenite::connect(url).map_err(|e| e.to_string())?;
    let mut ws = ws;
    if let tungstenite::stream::MaybeTlsStream::Plain(s) = ws.get_mut() {
        s.set_read_timeout(Some(Duration::from_millis(20)))
            .map_err(|e| e.to_string())?;
        let _ = s.set_nodelay(true);
    }
    let (out_tx, out_rx) = mpsc::channel::<String>();
    let (ev_tx, ev_rx) = mpsc::channel::<Value>();
    let cdp = Cdp {
        out: out_tx,
        pending: Arc::default(),
        next: Arc::new(AtomicU64::new(1)),
    };
    let pending = Arc::clone(&cdp.pending);
    let io = thread::spawn(move || pump(ws, out_rx, pending, ev_tx));

    let host = format!(
        "window.__seamdeckCodex={};\n{}",
        json!({"features": opts.features, "locale": codex_locale(&opts.codex_home)}),
        read_text(&opts.ui.join("host.js"))?
    );
    cdp.call("Runtime.enable", json!({}))?;
    cdp.call("Page.enable", json!({}))?;
    cdp.call("Runtime.addBinding", json!({"name": "__seamdeckBind"}))?;
    // The Python runtime's binding and boot script, if it injected into this page before.
    let _ = cdp.eval("window.__cdxTabs&&window.__cdxTabs.dispose&&window.__cdxTabs.dispose(),window.__cdxFast&&window.__cdxFast.dispose&&window.__cdxFast.dispose(),0");
    cdp.call(
        "Page.addScriptToEvaluateOnNewDocument",
        json!({"source": host}),
    )?;
    cdp.eval(&host)?;
    eprintln!("[codex] injected ({})", opts.features.join(", "));

    let ctx = Arc::new(Ctx {
        cdp: cdp.clone(),
        opts: opts.clone(),
        settings: Arc::clone(settings),
    });
    for ev in ev_rx {
        if ev["method"] == "Runtime.bindingCalled" && ev["params"]["name"] == "__seamdeckBind" {
            let payload = ev["params"]["payload"].as_str().unwrap_or("").to_owned();
            let ctx = Arc::clone(&ctx);
            thread::spawn(move || ctx.handle(&payload));
        }
    }
    drop(cdp);
    io.join().map_err(|_| "io thread panicked".to_string())?
}

/// Owns the socket: reads with a short timeout, then sends what callers queued.
fn pump(
    mut ws: WebSocket<tungstenite::stream::MaybeTlsStream<TcpStream>>,
    out: Receiver<String>,
    pending: Arc<Mutex<HashMap<u64, Sender<Value>>>>,
    events: Sender<Value>,
) -> Result<(), String> {
    loop {
        match ws.read() {
            Ok(Message::Text(t)) => {
                let Ok(m) = serde_json::from_str::<Value>(t.as_str()) else {
                    continue;
                };
                if let Some(id) = m["id"].as_u64() {
                    if let Some(tx) = pending.lock().unwrap().remove(&id) {
                        let _ = tx.send(m);
                    }
                } else if m.get("method").is_some() {
                    let _ = events.send(m);
                }
            }
            Ok(Message::Close(_)) => return Ok(()),
            Ok(_) => {}
            Err(tungstenite::Error::Io(e))
                if matches!(e.kind(), ErrorKind::WouldBlock | ErrorKind::TimedOut) => {}
            Err(tungstenite::Error::ConnectionClosed | tungstenite::Error::AlreadyClosed) => {
                return Ok(());
            }
            Err(e) => return Err(e.to_string()),
        }
        loop {
            match out.try_recv() {
                Ok(m) => ws.send(Message::text(m)).map_err(|e| e.to_string())?,
                Err(mpsc::TryRecvError::Empty) => break,
                // Every caller is gone: the session is over.
                Err(mpsc::TryRecvError::Disconnected) => return Ok(()),
            }
        }
    }
}

struct Ctx {
    cdp: Cdp,
    opts: Options,
    settings: Arc<Settings>,
}

impl Ctx {
    fn handle(&self, payload: &str) {
        let Ok(req) = serde_json::from_str::<Value>(payload) else {
            return;
        };
        let Some(id) = req["id"].as_u64() else { return };
        let cmd = req["cmd"].as_str().unwrap_or("");
        let args = &req["args"];
        let (ok, data) = match self.command(cmd, args) {
            Ok(v) => (true, v),
            Err(e) => (false, e),
        };
        if !ok {
            eprintln!("[codex] {cmd}: {}", data["message"].as_str().unwrap_or(""));
        }
        let reply = format!("window.__seamdeckReply&&window.__seamdeckReply({id},{ok},{data})");
        if let Err(e) = self.cdp.eval(&reply) {
            eprintln!("[codex] reply to {cmd} failed: {e}");
        }
    }

    fn command(&self, cmd: &str, args: &Value) -> Result<Value, Value> {
        let fail =
            |kind: &str, message: String| json!({"code": -32000, "kind": kind, "message": message});
        match cmd {
            "rpc" => {
                let method = args["method"].as_str().unwrap_or("");
                let empty = json!({});
                let params = if args["params"].is_object() {
                    &args["params"]
                } else {
                    &empty
                };
                let ctx = Context {
                    host: "codex".into(),
                    config_path: self.settings.config_path.clone(),
                    audit_path: self.settings.audit_path.clone(),
                    transport: "cdp",
                };
                rpc::dispatch(&ctx, method, params)
                    .map_err(|e| json!({"code": e.code, "kind": e.kind, "message": e.message}))
            }
            "codex.load" => {
                let name = args["name"].as_str().unwrap_or("");
                self.load(name)
                    .map(|()| Value::Null)
                    .map_err(|e| fail("Load", e))
            }
            "codex.project" => Ok(project(&self.opts.codex_home).map_or(Value::Null, |p| json!(p))),
            "codex.open" => open_external(args["url"].as_str().unwrap_or(""))
                .map(|()| Value::Null)
                .map_err(|e| fail("Open", e)),
            "codex.fast" if self.opts.features.iter().any(|f| f == "fast") => {
                fast(&self.opts.fast_state, args["on"].as_bool()).map_err(|e| fail("Fast", e))
            }
            "codex.fast" => Err(fail(
                "NotEnabled",
                "Fast is not enabled (seamdeck serve --codex-features fast)".into(),
            )),
            _ => Err(fail("MethodNotFound", format!("unknown command {cmd}"))),
        }
    }

    /// Put the UI bundle (or Mermaid) in the page once per build: the files' mtimes are the version.
    fn load(&self, name: &str) -> Result<(), String> {
        let files: &[&str] = match name {
            "ui" => &["seamdeck.css", "seamdeck.js"],
            "mermaid" => &["mermaid.js"],
            _ => return Err(format!("nothing called {name}")),
        };
        let paths: Vec<PathBuf> = files.iter().map(|f| self.opts.ui.join(f)).collect();
        let version = paths
            .iter()
            .map(|p| mtime(p).map(|t| t.to_string()))
            .collect::<Result<Vec<_>, _>>()?
            .join("|");
        let key = json!(format!("__seamdeckLoaded_{name}"));
        let v = json!(version);
        if self.cdp.eval(&format!("window[{key}]==={v}"))? == json!(true) {
            return Ok(());
        }
        for p in &paths {
            let text = read_text(p)?;
            if p.extension().is_some_and(|e| e == "css") {
                let css = json!(text);
                self.cdp.eval(&format!(
                    "(()=>{{let s=document.getElementById('sd-ui-css');if(!s){{s=document.createElement('style');s.id='sd-ui-css';document.head.appendChild(s)}}s.textContent={css};return 1}})()"
                ))?;
            } else {
                // Our own bundle from `--codex-ui`, never text from the page.
                self.cdp.eval(&text)?;
            }
        }
        self.cdp.eval(&format!("window[{key}]={v}"))?;
        Ok(())
    }
}

fn read_text(p: &Path) -> Result<String, String> {
    fs::read_to_string(p).map_err(|e| format!("{}: {e}", p.display()))
}

fn mtime(p: &Path) -> Result<u128, String> {
    let t = fs::metadata(p)
        .and_then(|m| m.modified())
        .map_err(|e| format!("{}: {e}", p.display()))?;
    Ok(t.duration_since(SystemTime::UNIX_EPOCH)
        .map_or(0, |d| d.as_millis()))
}

/// Codex's language: `[desktop] localeOverride` in config.toml, else the system's (`LANG`).
pub fn codex_locale(codex_home: &Path) -> String {
    let text = fs::read_to_string(codex_home.join("config.toml")).unwrap_or_default();
    let mut in_desktop = false;
    let mut want = String::new();
    for line in text.lines() {
        let l = line.trim();
        if l.starts_with('[') {
            in_desktop = l == "[desktop]";
        } else if in_desktop && let Some(rest) = l.strip_prefix("localeOverride") {
            let v = rest.trim_start().trim_start_matches('=').trim();
            want = v.trim_matches('"').trim_matches('\'').to_owned();
        }
    }
    if matches!(want.to_lowercase().as_str(), "" | "auto" | "system") {
        want = ["LC_ALL", "LC_MESSAGES", "LANG"]
            .iter()
            .find_map(|k| std::env::var(k).ok().filter(|v| !v.is_empty()))
            .unwrap_or_else(|| "en".into());
        want = want.split('.').next().unwrap_or("en").to_owned();
    }
    let out = want.replace('_', "-");
    if out.is_empty() || out == "C" || out == "POSIX" {
        "en".into()
    } else {
        out
    }
}

/// The root of the project Codex has open: the first root that has insights, else the first
/// root that exists (from Codex's `.codex-global-state.json`).
pub fn project(codex_home: &Path) -> Option<String> {
    let st: Value = serde_json::from_str(
        &fs::read_to_string(codex_home.join(".codex-global-state.json")).ok()?,
    )
    .ok()?;
    let projects = &st["local-projects"];
    let mut keys: Vec<&String> = st
        .as_object()?
        .keys()
        .filter(|k| k.starts_with("electron-owner-value:selected-project:"))
        .collect();
    keys.sort_by_key(|k| k.ends_with(":signed-out"));
    for k in keys {
        let Some(pid) = st[k.as_str()]["projectId"].as_str() else {
            continue;
        };
        let roots: Vec<&str> = projects[pid]["rootPaths"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(Value::as_str)
            .filter(|r| Path::new(r).is_dir())
            .collect();
        if let Some(r) = roots
            .iter()
            .find(|r| Path::new(r).join("docs/insights").is_dir())
        {
            return Some((*r).to_owned());
        }
        if let Some(r) = roots.first() {
            return Some((*r).to_owned());
        }
    }
    None
}

/// Open an http(s) link in the system browser.
fn open_external(url: &str) -> Result<(), String> {
    if !(url.starts_with("https://") || url.starts_with("http://")) {
        return Err("only http(s) links open".into());
    }
    let opener = if cfg!(target_os = "macos") {
        "open"
    } else {
        "xdg-open"
    };
    std::process::Command::new(opener)
        .arg(url)
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .spawn()
        .map(drop)
        .map_err(|e| format!("{opener}: {e}"))
}

/// Read, or set and read back, Codex desktop's Fast switch.
pub fn fast(file: &Path, set: Option<bool>) -> Result<Value, String> {
    let mut d: serde_json::Map<String, Value> = fs::read_to_string(file)
        .ok()
        .and_then(|t| serde_json::from_str(&t).ok())
        .unwrap_or_default();
    if let Some(on) = set {
        d.insert(FAST_KEY.into(), json!(on));
        if let Some(dir) = file.parent() {
            fs::create_dir_all(dir).map_err(|e| format!("{}: {e}", dir.display()))?;
        }
        let tmp = file.with_extension("json.tmp");
        fs::write(&tmp, Value::Object(d.clone()).to_string())
            .map_err(|e| format!("{}: {e}", tmp.display()))?;
        fs::rename(&tmp, file).map_err(|e| format!("{}: {e}", file.display()))?;
    }
    Ok(json!({"on": d.get(FAST_KEY).and_then(Value::as_bool).unwrap_or(false)}))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn locale_from_codex_config() {
        let d = tempfile::tempdir().unwrap();
        fs::write(d.path().join("config.toml"), "model = \"x\"\n[desktop]\nlocaleOverride = \"vi-VN\"\n[other]\nlocaleOverride = \"fr\"\n").unwrap();
        assert_eq!(codex_locale(d.path()), "vi-VN");
    }

    #[test]
    fn project_prefers_a_root_with_insights() {
        let d = tempfile::tempdir().unwrap();
        let (a, b) = (d.path().join("a"), d.path().join("b"));
        fs::create_dir_all(&a).unwrap();
        fs::create_dir_all(b.join("docs/insights")).unwrap();
        let st = json!({
            "electron-owner-value:selected-project:signed-out": {"projectId": "p"},
            "local-projects": {"p": {"rootPaths": [a, d.path().join("gone"), b]}},
        });
        fs::write(d.path().join(".codex-global-state.json"), st.to_string()).unwrap();
        assert_eq!(project(d.path()).unwrap(), b.to_str().unwrap());
        fs::remove_dir_all(b.join("docs")).unwrap();
        assert_eq!(project(d.path()).unwrap(), a.to_str().unwrap());
    }

    #[test]
    fn fast_switch_keeps_other_clients() {
        let d = tempfile::tempdir().unwrap();
        let f = d.path().join("s/fast.json");
        assert_eq!(fast(&f, None).unwrap(), json!({"on": false}));
        fs::create_dir_all(f.parent().unwrap()).unwrap();
        fs::write(&f, r#"{"cli": true}"#).unwrap();
        assert_eq!(fast(&f, Some(true)).unwrap(), json!({"on": true}));
        let saved: Value = serde_json::from_str(&fs::read_to_string(&f).unwrap()).unwrap();
        assert_eq!(saved, json!({"cli": true, "codex_desktop": true}));
    }

    #[test]
    fn external_links_are_http_only() {
        assert!(open_external("file:///etc/passwd").is_err());
        assert!(open_external("javascript:alert(1)").is_err());
    }
}
