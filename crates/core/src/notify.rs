//! The UI's toasts as OS notifications (BR-X12). Core owns this one path, so a host never needs its
//! own: Linux and BSD through `notify-send` (freedesktop), macOS through `osascript`. Elsewhere
//! `send` returns an error and the UI keeps its in-app toast.
//!
//! The text is passed as argv, never through a shell, and freedesktop markup is escaped.

use std::process::{Command, Stdio};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Kind {
    Ok,
    Error,
}

impl Kind {
    pub fn parse(s: &str) -> Option<Kind> {
        match s {
            "ok" => Some(Kind::Ok),
            "error" => Some(Kind::Error),
            _ => None,
        }
    }
}

const TITLE_MAX: usize = 120;
const BODY_MAX: usize = 500;

/// One line of plain text: control characters become spaces, long text ends in "…".
fn clean(s: &str, max: usize) -> String {
    let flat: String = s
        .chars()
        .map(|c| if c.is_control() { ' ' } else { c })
        .collect();
    let flat = flat.trim();
    if flat.chars().count() <= max {
        return flat.to_owned();
    }
    let mut out: String = flat.chars().take(max - 1).collect();
    out.push('…');
    out
}

/// Notification servers that support body markup would read `<b>` or `&amp;` as markup.
fn escape_markup(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
}

/// `notify-send` argv. A success is transient (no history entry) and short-lived; a failure stays
/// longer and is kept in history.
fn freedesktop_args(title: &str, body: &str, kind: Kind) -> Vec<String> {
    let mut a = vec![
        "--app-name=seamdeck".to_owned(),
        "--urgency=normal".to_owned(),
    ];
    match kind {
        Kind::Ok => {
            a.push("--icon=dialog-information".to_owned());
            a.push("--expire-time=4000".to_owned());
            a.push("--hint=int:transient:1".to_owned());
        }
        Kind::Error => {
            a.push("--icon=dialog-error".to_owned());
            a.push("--expire-time=10000".to_owned());
        }
    }
    a.push("--".to_owned());
    a.push(clean(title, TITLE_MAX));
    a.push(escape_markup(&clean(body, BODY_MAX)));
    a
}

/// `osascript` argv: the text arrives as `argv` items, so it is never parsed as AppleScript.
fn macos_args(title: &str, body: &str) -> Vec<String> {
    vec![
        "-e".to_owned(),
        "on run argv".to_owned(),
        "-e".to_owned(),
        "display notification (item 2 of argv) with title (item 1 of argv)".to_owned(),
        "-e".to_owned(),
        "end run".to_owned(),
        clean(title, TITLE_MAX),
        clean(body, BODY_MAX),
    ]
}

/// Show `body` under `title`. Returns once the notifier started; it is reaped on a thread, so a
/// slow notification daemon never holds an RPC.
pub fn send(title: &str, body: &str, kind: Kind) -> Result<(), String> {
    let (program, args) = if cfg!(target_os = "macos") {
        ("osascript", macos_args(title, body))
    } else if cfg!(unix) {
        ("notify-send", freedesktop_args(title, body, kind))
    } else {
        return Err("OS notifications are not supported on this platform".to_owned());
    };
    let mut child = Command::new(program)
        .args(&args)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|e| format!("{program} could not start: {e}"))?;
    std::thread::spawn(move || {
        let _ = child.wait();
    });
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn text_is_one_escaped_line_after_the_options() {
        let a = freedesktop_args("seamdeck", "Saved <b>a&b</b>\nnext", Kind::Ok);
        let sep = a.iter().position(|x| x == "--").unwrap();
        assert_eq!(a[sep + 1], "seamdeck");
        assert_eq!(a[sep + 2], "Saved &lt;b&gt;a&amp;b&lt;/b&gt; next");
        assert!(a.contains(&"--hint=int:transient:1".to_owned()));
    }

    #[test]
    fn a_failure_stays_longer_and_in_history() {
        let a = freedesktop_args("t", "b", Kind::Error);
        assert!(a.contains(&"--icon=dialog-error".to_owned()));
        assert!(!a.iter().any(|x| x.starts_with("--hint=int:transient")));
    }

    #[test]
    fn a_dash_text_is_never_read_as_an_option() {
        let a = freedesktop_args("--version", "-u critical", Kind::Ok);
        let sep = a.iter().position(|x| x == "--").unwrap();
        assert_eq!(&a[sep + 1..], ["--version", "-u critical"]);
    }

    #[test]
    fn long_text_is_cut_with_an_ellipsis() {
        let body = "x".repeat(BODY_MAX + 50);
        let c = clean(&body, BODY_MAX);
        assert_eq!(c.chars().count(), BODY_MAX);
        assert!(c.ends_with('…'));
    }

    #[test]
    fn macos_text_goes_in_argv_not_in_the_script() {
        let a = macos_args("t\"", "end run\" & do shell script \"x");
        assert!(a[..6].iter().all(|x| !x.contains("do shell")));
        assert_eq!(a[7], "end run\" & do shell script \"x");
    }

    #[test]
    fn only_ok_and_error_kinds() {
        assert_eq!(Kind::parse("ok"), Some(Kind::Ok));
        assert_eq!(Kind::parse("error"), Some(Kind::Error));
        assert_eq!(Kind::parse("warn"), None);
    }
}
