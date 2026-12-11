//! End-to-end Work through `seamdeck call` / `seamdeck host`: the guard runs in core, the host's
//! capability comes from work.json, and a token never leaves the process (AC-W01, AC-W03, AC-X05).

use std::fs;
use std::io::{BufRead, BufReader, Read, Write};
use std::net::TcpListener;
use std::path::{Path, PathBuf};
use std::process::{Command, Output};
use std::sync::mpsc;
use std::thread;

use serde_json::{Value, json};

struct Env {
    _dir: tempfile::TempDir,
    config_home: PathBuf,
    bin_dir: PathBuf,
}

impl Env {
    fn new() -> Self {
        let dir = tempfile::tempdir().unwrap();
        let config_home = dir.path().join("config");
        let bin_dir = dir.path().join("bin");
        fs::create_dir_all(&bin_dir).unwrap();
        Env {
            config_home,
            bin_dir,
            _dir: dir,
        }
    }

    fn work_json(&self) -> PathBuf {
        self.config_home.join("seamdeck/work.json")
    }

    fn cmd(&self) -> Command {
        let mut c = Command::new(env!("CARGO_BIN_EXE_seamdeck"));
        c.env_clear()
            .env("HOME", self._dir.path())
            .env("XDG_CONFIG_HOME", &self.config_home)
            .env("PATH", &self.bin_dir);
        c
    }

    fn call(&self, host: &str, method: &str, params: Value) -> Output {
        self.cmd()
            .args(["call", method, &params.to_string(), "--host", host])
            .output()
            .unwrap()
    }
}

fn json_of(bytes: &[u8]) -> Value {
    serde_json::from_slice(bytes)
        .unwrap_or_else(|e| panic!("{e}: {}", String::from_utf8_lossy(bytes)))
}

/// A fake `glab` that records its argv in `$MARK` and prints a reply.
#[cfg(unix)]
fn fake_glab(dir: &Path) -> PathBuf {
    use std::os::unix::fs::PermissionsExt;
    let mark = dir.join("glab-ran");
    let p = dir.join("glab");
    fs::write(
        &p,
        format!(
            "#!/bin/sh\nprintf '%s\\n' \"$@\" > '{}'\necho '[{{\"iid\":36}}]'\n",
            mark.display()
        ),
    )
    .unwrap();
    fs::set_permissions(&p, fs::Permissions::from_mode(0o755)).unwrap();
    mark
}

#[test]
fn ping_reports_the_contract_version_and_read_only_by_default() {
    let env = Env::new();
    let o = env.call("codex", "ping", json!({}));
    assert!(o.status.success(), "{}", String::from_utf8_lossy(&o.stderr));
    let v = json_of(&o.stdout);
    assert_eq!(v["version"], "1.0.0");
    assert_eq!(v["capabilities"]["write"], false);
    let o = env.call("codex", "nope", json!({}));
    assert_eq!(o.status.code(), Some(1));
    assert_eq!(json_of(&o.stderr)["code"], -32601);
}

#[cfg(unix)]
#[test]
fn ac_w01_w03_write_runs_only_on_the_host_where_the_user_turned_it_on() {
    let env = Env::new();
    let mark = fake_glab(&env.bin_dir);
    let write = json!({"tool": "glab", "args": ["api", "-X", "PUT", "projects/1/issues/2", "-f", "labels=DOING"]});

    // read-only everywhere: refused in core, glab never started
    let o = env.call("codex", "work.cli", write.clone());
    assert_eq!(o.status.code(), Some(1));
    assert_eq!(json_of(&o.stderr)["data"]["kind"], "PermissionError");
    assert!(!mark.exists(), "glab ran on a refused write");

    // the user turns write on for hermes only
    let o = env
        .cmd()
        .args(["host", "hermes", "--write", "on"])
        .output()
        .unwrap();
    assert!(o.status.success());
    assert_eq!(
        String::from_utf8_lossy(&o.stdout).trim(),
        "hermes: write on, insight-delete off"
    );

    let o = env.call("codex", "work.cli", write.clone());
    assert_eq!(json_of(&o.stderr)["data"]["kind"], "PermissionError");
    assert!(!mark.exists());

    let o = env.call("hermes", "work.cli", write);
    assert!(o.status.success(), "{}", String::from_utf8_lossy(&o.stderr));
    assert_eq!(json_of(&o.stdout)["output"], "[{\"iid\":36}]\n");
    assert_eq!(
        fs::read_to_string(&mark).unwrap(),
        "api\n-X\nPUT\nprojects/1/issues/2\n-f\nlabels=DOING\n"
    );

    // a read works read-only
    fs::remove_file(&mark).unwrap();
    let o = env.call(
        "codex",
        "work.cli",
        json!({"tool": "glab", "args": ["api", "user"]}),
    );
    assert!(o.status.success());
    assert!(mark.exists());
}

#[test]
fn hosts_cannot_grant_themselves_write_through_config_set() {
    let env = Env::new();
    let o = env.call(
        "codex",
        "work.config.set",
        json!({"connections": [], "views": [], "hosts": {"codex": {"write": true}}}),
    );
    assert!(o.status.success(), "{}", String::from_utf8_lossy(&o.stderr));
    let ping = json_of(&env.call("codex", "ping", json!({})).stdout);
    assert_eq!(ping["capabilities"]["write"], false);
}

#[test]
fn ac_w07_import_once_then_work_json_wins() {
    let env = Env::new();
    let legacy = json!({
        "connections": [{"id": "c1", "name": "GL", "platform": "gitlab", "via": "token",
            "host": "gitlab.example.com", "tokenEnv": "GITLAB_TOKEN", "token": "glpat-zzz"}],
        "views": [{"id": "v1", "connId": "c1", "name": "Inv", "kind": "issues", "project": "acme/inv"}],
        "active": "v1",
    });
    let o = env.call("omp", "work.config.import", legacy.clone());
    let v = json_of(&o.stdout);
    assert_eq!(
        (v["imported"].clone(), v["views"].clone()),
        (json!(true), json!(1))
    );
    let text = fs::read_to_string(env.work_json()).unwrap();
    assert!(!text.contains("glpat"), "{text}");
    let o = env.call("omp", "work.config.import", legacy);
    assert_eq!(json_of(&o.stdout)["imported"], false);
    let got = json_of(&env.call("omp", "work.config.get", json!({})).stdout);
    assert_eq!(got["views"][0]["project"], "acme/inv");
    assert_eq!(got["active"], "v1");
}

/// One-shot HTTP server: returns the request head it saw.
fn mock(status: &str, body: &'static str) -> (u16, mpsc::Receiver<String>) {
    let l = TcpListener::bind("127.0.0.1:0").unwrap();
    let port = l.local_addr().unwrap().port();
    let (tx, rx) = mpsc::channel();
    let status = status.to_owned();
    thread::spawn(move || {
        let (s, _) = l.accept().unwrap();
        let mut r = BufReader::new(s.try_clone().unwrap());
        let mut head = String::new();
        let mut len = 0usize;
        loop {
            let mut line = String::new();
            r.read_line(&mut line).unwrap();
            if let Some(v) = line.to_ascii_lowercase().strip_prefix("content-length:") {
                len = v.trim().parse().unwrap();
            }
            if line == "\r\n" || line.is_empty() {
                break;
            }
            head.push_str(&line);
        }
        let mut b = vec![0; len];
        r.read_exact(&mut b).unwrap();
        let mut s = s;
        write!(
            s,
            "HTTP/1.1 {status}\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}",
            body.len()
        )
        .unwrap();
        tx.send(head).unwrap();
    });
    (port, rx)
}

fn http_env(port: u16) -> Env {
    let env = Env::new();
    let cfg = json!({"version": 1, "connections": [{"id": "m", "name": "Mock", "platform": "gitlab",
        "via": "token", "host": format!("127.0.0.1:{port}"), "tokenEnv": "MOCK_GITLAB_TOKEN"}]});
    fs::create_dir_all(env.work_json().parent().unwrap()).unwrap();
    fs::write(env.work_json(), cfg.to_string()).unwrap();
    env
}

const TOKEN: &str = "glpat-test-0123456789";

#[test]
fn ac_x05_http_sends_the_token_only_in_the_header() {
    let (port, seen) = mock("200 OK", r#"[{"iid":1}]"#);
    let env = http_env(port);
    let o = env
        .cmd()
        .env("MOCK_GITLAB_TOKEN", TOKEN)
        .args([
            "call",
            "work.http",
            &json!({"url": format!("http://127.0.0.1:{port}/api/v4/projects/1/issues"),
                "auth": "private-token", "tokenEnv": "MOCK_GITLAB_TOKEN"})
            .to_string(),
            "--host",
            "web",
        ])
        .output()
        .unwrap();
    assert!(o.status.success(), "{}", String::from_utf8_lossy(&o.stderr));
    let head = seen.recv().unwrap();
    assert!(head.starts_with("GET /api/v4/projects/1/issues "), "{head}");
    assert!(
        head.to_ascii_lowercase()
            .contains(&format!("private-token: {TOKEN}")),
        "{head}"
    );
    assert_eq!(json_of(&o.stdout)["output"], r#"[{"iid":1}]"#);
    for bytes in [&o.stdout, &o.stderr] {
        assert!(!String::from_utf8_lossy(bytes).contains(TOKEN));
    }
    assert!(!fs::read_to_string(env.work_json()).unwrap().contains(TOKEN));
}

#[test]
fn http_errors_never_echo_the_token_and_writes_need_the_capability() {
    let (port, _seen) = mock(
        "401 Unauthorized",
        r#"{"message":"bad token glpat-test-0123456789"}"#,
    );
    let env = http_env(port);
    let url = format!("http://127.0.0.1:{port}/api/v4/user");
    let run = |method: &str| {
        env.cmd()
            .env("MOCK_GITLAB_TOKEN", TOKEN)
            .args([
                "call",
                "work.http",
                &json!({"url": url, "method": method, "auth": "private-token", "tokenEnv": "MOCK_GITLAB_TOKEN"})
                    .to_string(),
                "--host",
                "web",
            ])
            .output()
            .unwrap()
    };
    let o = run("PUT");
    assert_eq!(json_of(&o.stderr)["data"]["kind"], "PermissionError");
    let o = run("GET");
    let err = String::from_utf8_lossy(&o.stderr).into_owned();
    assert!(err.contains("HTTP 401") && err.contains("***"), "{err}");
    assert!(!err.contains(TOKEN), "{err}");
}
