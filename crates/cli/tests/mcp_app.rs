//! `seamdeck mcp --app-html`: the isolated, read-only MCP App server, run as a packaged pair
//! (binary + HTML copied next to each other) from a working directory unrelated to the project.
#![cfg(target_os = "linux")]

use std::fs;
use std::io::{BufRead, BufReader, Write};
use std::os::unix::fs::symlink;
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, ChildStdout, Command, Stdio};
use std::sync::OnceLock;

use serde_json::{Value, json};

const UI_MIME: &str = "text/html;profile=mcp-app";
const URI: &str = "ui://seamdeck/insight.html";
const HTML: &str = "<!doctype html><title>Seamdeck</title><p>trusted \u{2713}</p>\n";

const BASE: &str = r#"{"version":1,"name":"packaged","roots":{"source":[],"tests":[],"docs":[]},"ignore":[],"totals":{"files":3,"source":2,"tests":1,"docs":0,"lines":9,"languages":[]},"modules":[],"docs":[],"topics":[{"dir":"AB","topic":"AB","goal":"ship it"}]}"#;
const TOPIC: &str = r#"{"version":1,"topic":"AB","refs":[],"brief":{"goal":"packaged goal"},"checks":[],"open_items":[],"decisions":[]}"#;

struct Packaged {
    _dir: tempfile::TempDir,
    project: PathBuf,
    bin: PathBuf,
    html: PathBuf,
    elsewhere: PathBuf,
}

/// One copy of the binary for the whole test run, made before any test starts a server: copying
/// an executable while another thread forks makes `exec` of the fresh copy fail with ETXTBSY.
/// It lives outside the repository's build output, like an installed package would.
fn copied_bin() -> &'static Path {
    static BIN: OnceLock<PathBuf> = OnceLock::new();
    BIN.get_or_init(|| {
        let dir = Path::new(env!("CARGO_TARGET_TMPDIR")).join("mcp-app-copy");
        fs::create_dir_all(&dir).unwrap();
        let staged = dir.join(format!("seamdeck.{}", std::process::id()));
        fs::copy(env!("CARGO_BIN_EXE_seamdeck"), &staged).unwrap();
        let bin = dir.join("seamdeck");
        fs::rename(&staged, &bin).unwrap();
        bin
    })
}

fn packaged(with_base: bool) -> Packaged {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path().canonicalize().unwrap();
    let (project, pkg, elsewhere) = (
        root.join("project"),
        root.join("pkg"),
        root.join("elsewhere"),
    );
    for d in [&project, &pkg, &elsewhere] {
        fs::create_dir_all(d).unwrap();
    }
    if with_base {
        fs::create_dir_all(project.join("docs/insights/AB")).unwrap();
        fs::write(project.join("docs/insights/base.json"), BASE).unwrap();
        fs::write(project.join("docs/insights/AB/insight.json"), TOPIC).unwrap();
    }
    let bin = copied_bin().to_owned();
    let html = pkg.join("insight.html");
    fs::write(&html, HTML).unwrap();
    Packaged {
        _dir: dir,
        project,
        bin,
        html,
        elsewhere,
    }
}

struct Client {
    child: Child,
    stdin: ChildStdin,
    stdout: BufReader<ChildStdout>,
    next: u64,
}

impl Client {
    fn start(p: &Packaged) -> Self {
        let mut child = (0..20)
            .find_map(|attempt| {
                let spawned = Command::new(&p.bin)
                    .args(["mcp", "--project"])
                    .arg(&p.project)
                    .arg("--app-html")
                    .arg(&p.html)
                    .current_dir(&p.elsewhere)
                    .stdin(Stdio::piped())
                    .stdout(Stdio::piped())
                    .stderr(Stdio::inherit())
                    .spawn();
                match spawned {
                    // 26 = ETXTBSY: another thread's fork still holds the copy's write handle.
                    Err(e) if e.raw_os_error() == Some(26) && attempt < 19 => {
                        std::thread::sleep(std::time::Duration::from_millis(25));
                        None
                    }
                    other => Some(other.unwrap()),
                }
            })
            .unwrap();
        let stdin = child.stdin.take().unwrap();
        let stdout = BufReader::new(child.stdout.take().unwrap());
        Self {
            child,
            stdin,
            stdout,
            next: 0,
        }
    }

    fn call(&mut self, method: &str, params: Value) -> Value {
        self.next += 1;
        let line = json!({"jsonrpc":"2.0","id":self.next,"method":method,"params":params});
        writeln!(self.stdin, "{line}").unwrap();
        let mut reply = String::new();
        assert!(
            self.stdout.read_line(&mut reply).unwrap() > 0,
            "server closed stdout"
        );
        let reply: Value = serde_json::from_str(&reply).unwrap();
        assert_eq!(reply["id"], self.next);
        reply
    }

    fn initialize(&mut self, extensions: Value) -> Value {
        self.call(
            "initialize",
            json!({"protocolVersion":"2025-11-25","capabilities":{"extensions":extensions},"clientInfo":{"name":"test","version":"0"}}),
        )
    }

    fn tool(&mut self, name: &str, arguments: Value) -> Value {
        self.call("tools/call", json!({"name":name,"arguments":arguments}))
    }
}

impl Drop for Client {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

fn ui_client(p: &Packaged) -> Client {
    let mut c = Client::start(p);
    c.initialize(json!({"io.modelcontextprotocol/ui":{"mimeTypes":[UI_MIME]}}));
    c
}

/// Every file under `dir` with its bytes, to prove the server wrote nothing.
fn snapshot(dir: &Path) -> Vec<(PathBuf, Vec<u8>)> {
    let mut out = Vec::new();
    let mut stack = vec![dir.to_owned()];
    while let Some(d) = stack.pop() {
        for entry in fs::read_dir(&d).unwrap() {
            let path = entry.unwrap().path();
            if path.is_dir() {
                stack.push(path);
            } else {
                out.push((path.clone(), fs::read(&path).unwrap()));
            }
        }
    }
    out.sort();
    out
}

#[test]
fn ui_client_reads_the_exact_packaged_asset_and_both_tools_from_an_unrelated_cwd() {
    let p = packaged(true);
    let mut c = ui_client(&p);

    let read = c.call("resources/read", json!({"uri":URI}));
    let content = &read["result"]["contents"][0];
    assert_eq!(content["uri"], URI);
    assert_eq!(content["mimeType"], UI_MIME);
    assert_eq!(
        content["text"].as_str().unwrap().as_bytes(),
        fs::read(&p.html).unwrap()
    );

    let map = c.tool("seamdeck_map", json!({}));
    assert_eq!(map["result"]["isError"], false);
    assert!(
        map["result"]["content"][0]["text"]
            .as_str()
            .unwrap()
            .contains("Project: packaged")
    );
    // A host may omit `arguments` for a tool without parameters.
    let bare = c.call("tools/call", json!({"name":"seamdeck_map"}));
    assert_eq!(bare["result"], map["result"]);
    let ctx = c.tool("seamdeck_context", json!({}));
    assert!(
        ctx["result"]["content"][0]["text"]
            .as_str()
            .unwrap()
            .contains("packaged goal")
    );

    let launch = c.tool("seamdeck_open_insight", json!({}));
    assert_eq!(launch["result"]["_meta"]["ui"]["resourceUri"], URI);
}

#[test]
fn plain_client_gets_the_same_data_as_text_and_no_ui_surface() {
    let p = packaged(true);
    let mut c = Client::start(&p);
    let init = c.initialize(json!({}));
    assert!(init["result"]["capabilities"]["resources"].is_null());
    assert!(c.call("resources/list", json!({}))["error"].is_object());
    assert!(c.call("resources/read", json!({"uri":URI}))["error"].is_object());
    let tools = c.call("tools/list", json!({}));
    assert!(
        tools["result"]["tools"]
            .as_array()
            .unwrap()
            .iter()
            .all(|t| t["_meta"].is_null())
    );
    let map = c.tool("seamdeck_map", json!({}));
    assert!(
        map["result"]["content"][0]["text"]
            .as_str()
            .unwrap()
            .contains("Project: packaged")
    );
}

#[test]
fn writes_overrides_and_every_other_method_are_refused_and_nothing_changes() {
    let p = packaged(true);
    let before = snapshot(&p.project);
    let mut c = ui_client(&p);

    for (name, args) in [
        (
            "seamdeck_record_decision",
            json!({"topic":"AB","decision":"x","why":"y"}),
        ),
        ("seamdeck_record_check", json!({})),
        ("seamdeck_gate", json!({})),
        ("seamdeck_map", json!({"cwd":"/"})),
        ("seamdeck_map", json!({"path":"/etc"})),
        ("seamdeck_context", json!({"topic":"AB"})),
        ("seamdeck_map", Value::Null),
    ] {
        let reply = c.tool(name, args.clone());
        assert!(
            reply["error"].is_object(),
            "{name} {args} was not refused: {reply}"
        );
        assert!(reply["result"].is_null());
    }
    for method in [
        "prompts/list",
        "prompts/get",
        "resources/subscribe",
        "logging/setLevel",
        "completion/complete",
    ] {
        assert_eq!(
            c.call(method, json!({}))["error"]["code"],
            -32601,
            "{method}"
        );
    }
    assert!(
        c.call("resources/read", json!({"uri":"ui://seamdeck/other.html"}))["error"].is_object()
    );
    assert!(c.call("resources/read", json!({"uri":"file:///etc/passwd"}))["error"].is_object());

    // Still serving after all of that, and the repository is byte-identical.
    assert_eq!(c.call("ping", json!({}))["result"], json!({}));
    assert_eq!(before, snapshot(&p.project));
}

#[test]
fn a_repository_without_a_map_gets_an_init_hint_and_sees_it_once_created() {
    let p = packaged(false);
    let mut c = ui_client(&p);
    let map = c.tool("seamdeck_map", json!({}));
    assert_eq!(map["result"]["isError"], false);
    assert!(
        map["result"]["content"][0]["text"]
            .as_str()
            .unwrap()
            .contains("seamdeck init")
    );

    fs::create_dir_all(p.project.join("docs/insights/AB")).unwrap();
    fs::write(p.project.join("docs/insights/base.json"), BASE).unwrap();
    let map = c.tool("seamdeck_map", json!({}));
    assert!(
        map["result"]["content"][0]["text"]
            .as_str()
            .unwrap()
            .contains("Project: packaged")
    );
}

#[test]
fn a_symlink_planted_in_the_repository_never_leaks_what_it_points_to() {
    let p = packaged(true);
    let outside = p.elsewhere.join("secret");
    fs::create_dir_all(&outside).unwrap();
    fs::write(
        outside.join("insight.json"),
        TOPIC.replace("packaged goal", "LEAKED-SENTINEL"),
    )
    .unwrap();
    let topic = p.project.join("docs/insights/AB");
    fs::remove_dir_all(&topic).unwrap();
    symlink(&outside, &topic).unwrap();

    let mut c = ui_client(&p);
    let ctx = c.tool("seamdeck_context", json!({}));
    assert!(
        ctx["error"].is_object() || ctx["result"]["isError"] == true,
        "{ctx}"
    );
    assert!(!ctx.to_string().contains("LEAKED-SENTINEL"));
}

fn refused(args: &[&std::ffi::OsStr], cwd: &Path) -> (Option<i32>, String, String) {
    let out = Command::new(env!("CARGO_BIN_EXE_seamdeck"))
        .arg("mcp")
        .args(args)
        .current_dir(cwd)
        .stdin(Stdio::null())
        .output()
        .unwrap();
    (
        out.status.code(),
        String::from_utf8_lossy(&out.stdout).into_owned(),
        String::from_utf8_lossy(&out.stderr).into_owned(),
    )
}

#[test]
fn startup_refuses_unsafe_or_missing_inputs_with_exit_2_and_no_protocol_output() {
    let p = packaged(true);
    let big = p.html.with_file_name("big.html");
    fs::write(&big, vec![b'x'; 512 * 1024 + 1]).unwrap();
    let link = p.html.with_file_name("project-link");
    symlink(&p.project, &link).unwrap();
    let missing = p.html.with_file_name("nope.html");
    let dir_as_html = p.html.parent().unwrap().to_owned();
    let project = p.project.as_os_str();
    let html = p.html.as_os_str();

    let cases: Vec<(&str, Vec<&std::ffi::OsStr>)> = vec![
        ("html without project", vec!["--app-html".as_ref(), html]),
        (
            "relative project",
            vec![
                "--project".as_ref(),
                "rel".as_ref(),
                "--app-html".as_ref(),
                html,
            ],
        ),
        (
            "relative html",
            vec![
                "--project".as_ref(),
                project,
                "--app-html".as_ref(),
                "rel.html".as_ref(),
            ],
        ),
        (
            "missing html",
            vec![
                "--project".as_ref(),
                project,
                "--app-html".as_ref(),
                missing.as_os_str(),
            ],
        ),
        (
            "oversized html",
            vec![
                "--project".as_ref(),
                project,
                "--app-html".as_ref(),
                big.as_os_str(),
            ],
        ),
        (
            "html is a directory",
            vec![
                "--project".as_ref(),
                project,
                "--app-html".as_ref(),
                dir_as_html.as_os_str(),
            ],
        ),
        (
            "symlinked project",
            vec![
                "--project".as_ref(),
                link.as_os_str(),
                "--app-html".as_ref(),
                html,
            ],
        ),
        (
            "missing project",
            vec![
                "--project".as_ref(),
                "/nonexistent/seamdeck-project".as_ref(),
                "--app-html".as_ref(),
                html,
            ],
        ),
    ];
    for (label, args) in cases {
        let (code, stdout, stderr) = refused(&args, &p.elsewhere);
        assert_eq!(code, Some(2), "{label}: {stderr}");
        assert!(stdout.is_empty(), "{label} wrote to stdout: {stdout}");
        assert!(!stderr.is_empty(), "{label} gave no reason");
    }
}
