//! Root-anchored, read-only access to a project's Seamdeck Insight data (Unix: Linux and macOS).
//!
//! The project directory is pinned once; every later read walks beneath that handle one path
//! component at a time with `O_NOFOLLOW`, so a swapped path or a link planted inside the
//! repository cannot reach outside it. The same walk runs on every Unix (no `openat2`), so Linux
//! tests exercise what macOS ships. Files are re-read on each call, so a `seamdeck init` run
//! after the host started shows up on the next refresh.
use crate::{codemap::Base, model::Insight};
use rustix::{
    fd::{AsFd, OwnedFd},
    fs::{Mode, OFlags, openat},
    io::Errno,
};
use std::{
    io::Read,
    path::{Component, Path},
};

const LIMIT: usize = 2 * 1024 * 1024;
const BASE: &str = "docs/insights/base.json";
const NO_BASE: &str = "No Seamdeck map in this repository yet. Run `seamdeck init` in the repository root, then refresh.\n";

pub struct Project {
    root: OwnedFd,
}

impl Project {
    /// Pin a project directory (no symlink anywhere in the path) for later reads.
    pub fn open(root: &Path) -> Result<Self, String> {
        let fail = |e: Errno| {
            let hint = if matches!(e, Errno::LOOP | Errno::NOTDIR) {
                " (the project path must not pass through a symlink; pass the real path, for example `pwd -P`)"
            } else {
                ""
            };
            format!("{}: {e}{hint}", root.display())
        };
        let dir = OFlags::RDONLY | OFlags::DIRECTORY | OFlags::NOFOLLOW | OFlags::CLOEXEC;
        let mut fd = if root.is_absolute() {
            openat(rustix::fs::CWD, "/", dir, Mode::empty()).map_err(fail)?
        } else {
            openat(rustix::fs::CWD, ".", dir, Mode::empty()).map_err(fail)?
        };
        for part in root.components() {
            let name = match part {
                Component::Normal(n) => n,
                Component::ParentDir => "..".as_ref(),
                _ => continue,
            };
            fd = openat(&fd, name, dir, Mode::empty()).map_err(fail)?;
        }
        Ok(Self { root: fd })
    }

    /// `None` when the repository has no `docs/insights/base.json` yet.
    fn base(&self) -> Result<Option<Base>, String> {
        let Some(bytes) = read_beneath(&self.root, BASE, LIMIT)? else {
            return Ok(None);
        };
        serde_json::from_slice(&bytes)
            .map(Some)
            .map_err(|e| format!("{BASE}: {e}"))
    }

    /// Render a compact repository overview from the trusted base index.
    pub fn map(&self) -> Result<String, String> {
        let Some(base) = self.base()? else {
            return Ok(NO_BASE.into());
        };
        let mut out = format!(
            "Project: {}\nFiles: {} (source {}, tests {}, docs {})\n",
            base.name, base.totals.files, base.totals.source, base.totals.tests, base.totals.docs
        );
        out.push_str("\nModules:\n");
        for m in base.modules.iter().take(80) {
            out.push_str(&format!(
                "- {} — {} files, {} tests{}\n",
                m.path,
                m.files,
                m.tests,
                m.purpose
                    .as_deref()
                    .map(|p| format!(": {}", clip(p, 240)))
                    .unwrap_or_default()
            ));
        }
        out.push_str("\nInsight topics:\n");
        for t in base.topics.iter().take(100) {
            out.push_str(&format!(
                "- {} [{}]{}\n",
                t.dir,
                t.topic,
                t.goal
                    .as_deref()
                    .map(|g| format!(": {}", clip(g, 240)))
                    .unwrap_or_default()
            ));
        }
        Ok(clip(&out, 32_000))
    }

    /// Read the topic summaries named by the base index, each through a root-relative read.
    pub fn context(&self) -> Result<String, String> {
        let Some(base) = self.base()? else {
            return Ok(NO_BASE.into());
        };
        let mut out = String::from("Insight context\n");
        for t in base.topics.iter().take(100) {
            if t.dir.is_empty() || t.dir.contains('/') || t.dir == "." || t.dir == ".." {
                return Err(format!("invalid topic directory: {}", t.dir));
            }
            let path = format!("docs/insights/{}/insight.json", t.dir);
            let bytes = read_beneath(&self.root, &path, LIMIT)?
                .ok_or_else(|| format!("{path}: not found"))?;
            let ins: Insight =
                serde_json::from_slice(&bytes).map_err(|e| format!("{path}: {e}"))?;
            out.push_str(&format!(
                "\n{} [{}]\nPath: {path}\nGoal: {}\n",
                t.topic,
                ins.topic,
                clip(&ins.brief.goal, 1000)
            ));
            for c in ins.checks.iter().take(20) {
                out.push_str(&format!("- {}: {}\n", c.id, clip(&c.text, 400)));
            }
        }
        Ok(clip(&out, 32_000))
    }
}

/// Read one regular file beneath the pinned root, refusing a symlink at any component. `Ok(None)`
/// when it does not exist.
fn read_beneath(root: &impl AsFd, path: &str, max: usize) -> Result<Option<Vec<u8>>, String> {
    let dir = OFlags::RDONLY | OFlags::DIRECTORY | OFlags::NOFOLLOW | OFlags::CLOEXEC;
    let mut parts = path.split('/').peekable();
    let mut held: Option<OwnedFd> = None;
    let fd = loop {
        let Some(name) = parts.next() else {
            return Err(format!("{path}: empty path"));
        };
        if name.is_empty() || name == "." || name == ".." {
            return Err(format!("{path}: path escapes the project"));
        }
        let at = held.as_ref().map_or_else(|| root.as_fd(), |f| f.as_fd());
        let last = parts.peek().is_none();
        // Only the last component is opened as a file; NONBLOCK keeps a FIFO from hanging.
        let flags = if last {
            OFlags::RDONLY | OFlags::NOFOLLOW | OFlags::CLOEXEC | OFlags::NONBLOCK
        } else {
            dir
        };
        match openat(at, name, flags, Mode::empty()) {
            Ok(fd) if last => break fd,
            Ok(fd) => held = Some(fd),
            Err(Errno::NOENT) => return Ok(None),
            Err(e) => return Err(format!("{path}: {e}")),
        }
    };
    let file = std::fs::File::from(fd);
    let meta = file.metadata().map_err(|e| format!("{path}: {e}"))?;
    if !meta.is_file() {
        return Err(format!("{path}: not a regular file"));
    }
    if meta.len() > max as u64 {
        return Err(format!("{path}: exceeds {max} byte limit"));
    }
    let mut bytes = Vec::with_capacity(meta.len() as usize);
    file.take(max as u64 + 1)
        .read_to_end(&mut bytes)
        .map_err(|e| format!("{path}: {e}"))?;
    if bytes.len() > max {
        return Err(format!("{path}: exceeds {max} byte limit"));
    }
    Ok(Some(bytes))
}

fn clip(s: &str, max: usize) -> String {
    let mut end = s.len().min(max);
    while !s.is_char_boundary(end) {
        end -= 1;
    }
    if end < s.len() {
        format!("{}…", &s[..end])
    } else {
        s.to_owned()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A temp dir whose path has no symlink in it (macOS keeps `/var` and `/tmp` behind one).
    fn tmp() -> Canon {
        let d = tempfile::tempdir().unwrap();
        Canon {
            path: d.path().canonicalize().unwrap(),
            _d: d,
        }
    }
    struct Canon {
        path: std::path::PathBuf,
        _d: tempfile::TempDir,
    }
    impl Canon {
        fn path(&self) -> &Path {
            &self.path
        }
    }
    fn fixture(root: &Path, topic_dir: &str) {
        let insights = root.join("docs/insights");
        std::fs::create_dir_all(insights.join(topic_dir)).unwrap();
        std::fs::write(insights.join("base.json"), format!(r#"{{"version":1,"name":"fixture","roots":{{"source":[],"tests":[],"docs":[]}},"ignore":[],"totals":{{"files":1,"source":1,"tests":0,"docs":0,"lines":2,"languages":[]}},"modules":[],"docs":[],"topics":[{{"dir":"{topic_dir}","topic":"AB","goal":"demo"}}]}}"#)).unwrap();
    }
    const TOPIC: &str = r#"{"version":1,"topic":"AB","refs":[],"brief":{"goal":"real fixture"},"checks":[],"open_items":[],"decisions":[]}"#;

    #[test]
    fn reads_valid_fixture() {
        let d = tmp();
        fixture(d.path(), "AB");
        std::fs::write(d.path().join("docs/insights/AB/insight.json"), TOPIC).unwrap();
        let p = Project::open(d.path()).unwrap();
        assert!(p.map().unwrap().contains("AB ["));
        assert!(p.context().unwrap().contains("real fixture"));
    }

    #[test]
    fn missing_base_says_to_run_init_and_picks_it_up_later() {
        let d = tmp();
        let p = Project::open(d.path()).unwrap();
        assert!(p.map().unwrap().contains("seamdeck init"));
        assert!(p.context().unwrap().contains("seamdeck init"));
        // `seamdeck init` runs after the host started: the next read sees it.
        fixture(d.path(), "AB");
        std::fs::write(d.path().join("docs/insights/AB/insight.json"), TOPIC).unwrap();
        assert!(p.map().unwrap().contains("Project: fixture"));
    }

    #[test]
    fn rejects_symlinked_root_directory() {
        let d = tmp();
        let real = d.path().join("real");
        std::fs::create_dir(&real).unwrap();
        fixture(&real, "AB");
        let link = d.path().join("link");
        std::os::unix::fs::symlink(&real, &link).unwrap();
        assert!(Project::open(&link).is_err());
    }

    #[test]
    fn rejects_symlinked_topic_directory_and_file() {
        let d = tmp();
        fixture(d.path(), "AB");
        let outside = d.path().join("outside");
        std::fs::create_dir(&outside).unwrap();
        std::fs::write(
            outside.join("insight.json"),
            TOPIC.replace("real fixture", "escape"),
        )
        .unwrap();
        let topic = d.path().join("docs/insights/AB");
        std::fs::remove_dir(&topic).unwrap();
        std::os::unix::fs::symlink(&outside, &topic).unwrap();
        let p = Project::open(d.path()).unwrap();
        assert!(p.context().is_err());
        std::fs::remove_file(&topic).unwrap();
        std::fs::create_dir(&topic).unwrap();
        let target = d.path().join("outside.json");
        std::fs::write(&target, "{}").unwrap();
        std::os::unix::fs::symlink(target, topic.join("insight.json")).unwrap();
        assert!(p.context().is_err());
    }

    #[test]
    fn rejects_symlinked_base_file() {
        let d = tmp();
        fixture(d.path(), "AB");
        let base = d.path().join("docs/insights/base.json");
        let real = d.path().join("real-base.json");
        std::fs::rename(&base, &real).unwrap();
        std::os::unix::fs::symlink(&real, &base).unwrap();
        let p = Project::open(d.path()).unwrap();
        assert!(p.map().is_err());
    }

    #[test]
    fn rejects_traversal_and_oversized_data() {
        let d = tmp();
        fixture(d.path(), "..");
        let p = Project::open(d.path()).unwrap();
        assert!(p.context().unwrap_err().contains("invalid topic directory"));

        let large = tmp();
        let insights = large.path().join("docs/insights");
        std::fs::create_dir_all(&insights).unwrap();
        std::fs::write(insights.join("base.json"), vec![b' '; LIMIT + 1]).unwrap();
        let p = Project::open(large.path()).unwrap();
        assert!(p.map().unwrap_err().contains("exceeds"));
    }

    #[test]
    fn fifo_in_place_of_a_topic_file_is_refused_without_blocking() {
        let d = tmp();
        fixture(d.path(), "AB");
        let fifo = d.path().join("docs/insights/AB/insight.json");
        let made = std::process::Command::new("mkfifo")
            .arg(&fifo)
            .status()
            .unwrap();
        assert!(made.success());
        let p = Project::open(d.path()).unwrap();
        assert!(p.context().unwrap_err().contains("not a regular file"));
    }
}
