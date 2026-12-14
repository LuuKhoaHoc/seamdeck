//! The OS clipboard, for a UI whose own clipboard API is blocked (BR-X14).
//!
//! A sandboxed MCP App frame (Antigravity, Claude Desktop) may lack `clipboard-write`, so the page
//! asks core to put the text on the clipboard of the machine core runs on. The text goes to the
//! tool's stdin, never through a shell or argv.
use std::{
    io::Write,
    process::{Command, Stdio},
    time::{Duration, Instant},
};

/// Longest text accepted; a brief for an agent is a few KB.
pub const MAX_BYTES: usize = 1024 * 1024;
const WAIT: Duration = Duration::from_secs(3);

type Tool<'a> = (&'a str, Vec<&'a str>);

/// Clipboard writers to try, in order. Wayland first when a Wayland session is the display.
fn tools() -> Vec<Tool<'static>> {
    if cfg!(target_os = "macos") {
        vec![("pbcopy", vec![])]
    } else if cfg!(unix) {
        let mut v: Vec<Tool> = Vec::new();
        if std::env::var_os("WAYLAND_DISPLAY").is_some_and(|d| !d.is_empty()) {
            v.push(("wl-copy", vec![]));
        }
        v.push(("xclip", vec!["-selection", "clipboard", "-in"]));
        v.push(("xsel", vec!["--clipboard", "--input"]));
        v.push(("wl-copy", vec![]));
        v
    } else {
        Vec::new()
    }
}

/// Put `text` on the system clipboard.
pub fn copy(text: &str) -> Result<(), String> {
    if text.len() > MAX_BYTES {
        return Err(format!("text is over {} KB", MAX_BYTES / 1024));
    }
    copy_with(&tools(), text)
}

fn copy_with(tools: &[Tool<'_>], text: &str) -> Result<(), String> {
    if tools.is_empty() {
        return Err("the clipboard is not supported on this platform".to_owned());
    }
    let mut last = String::new();
    for (program, args) in tools {
        match run(program, args, text) {
            Ok(()) => return Ok(()),
            Err(e) => last = format!("{program}: {e}"),
        }
    }
    let names: Vec<&str> = tools.iter().map(|t| t.0).collect();
    Err(format!(
        "no clipboard tool worked (tried {}); last: {last}",
        names.join(", ")
    ))
}

/// Run one tool with `text` on stdin. Daemonising tools (`xclip`, `wl-copy`) return once the text
/// is handed over; all three streams must not be pipes, or the daemon would hold them open.
fn run(program: &str, args: &[&str], text: &str) -> Result<(), String> {
    let mut child = Command::new(program)
        .args(args)
        .stdin(Stdio::piped())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|e| format!("could not start: {e}"))?;
    let mut stdin = child.stdin.take().ok_or("no stdin")?;
    let sent = stdin.write_all(text.as_bytes());
    drop(stdin);
    let start = Instant::now();
    let status = loop {
        match child.try_wait().map_err(|e| e.to_string())? {
            Some(s) => break s,
            None if start.elapsed() > WAIT => {
                let _ = child.kill();
                let _ = child.wait();
                return Err("timed out".to_owned());
            }
            None => std::thread::sleep(Duration::from_millis(10)),
        }
    };
    // A tool that exits early closes the pipe, so the write fails too; its exit status is the cause.
    if !status.success() {
        return Err(format!("exited with {status}"));
    }
    sent.map_err(|e| format!("could not write: {e}"))
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;

    #[test]
    fn text_reaches_the_tool_on_stdin_untouched() {
        let d = tempfile::tempdir().unwrap();
        let out = d.path().join("clip.txt");
        let script = format!("cat > '{}'", out.display());
        let text = "line one\n\"quoted\" $(not run) `nor this` ; ü 漢字\n";
        run("sh", &["-c", &script], text).unwrap();
        assert_eq!(std::fs::read_to_string(out).unwrap(), text);
    }

    #[test]
    fn a_missing_tool_falls_through_to_the_next() {
        let d = tempfile::tempdir().unwrap();
        let out = d.path().join("clip.txt");
        let script = format!("cat > '{}'", out.display());
        let tools = vec![
            ("seamdeck-no-such-tool", vec![]),
            ("sh", vec!["-c", script.as_str()]),
        ];
        copy_with(&tools, "hello").unwrap();
        assert_eq!(std::fs::read_to_string(out).unwrap(), "hello");
    }

    #[test]
    fn when_every_tool_fails_the_error_names_them() {
        let tools = vec![("seamdeck-no-such-tool", vec![]), ("false", vec![])];
        let e = copy_with(&tools, "x").unwrap_err();
        assert!(e.contains("seamdeck-no-such-tool, false"), "{e}");
        assert!(e.contains("false: exited with"), "{e}");
    }

    #[test]
    fn a_tool_that_hangs_is_cut_off() {
        let start = Instant::now();
        let e = run("sleep", &["30"], "x").unwrap_err();
        assert_eq!(e, "timed out");
        assert!(start.elapsed() < Duration::from_secs(10));
    }

    #[test]
    fn oversized_text_is_refused_before_any_tool_runs() {
        let e = copy(&"a".repeat(MAX_BYTES + 1)).unwrap_err();
        assert!(e.contains("KB"), "{e}");
    }
}
