use std::fmt;
use std::path::{Path, PathBuf};

/// Errors fail validation (exit 1); warnings are printed and change nothing else (S5, S7).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Severity {
    Error,
    Warning,
}

/// One problem found in one file. `pointer` is an RFC 6901 JSON pointer into the document
/// (empty string = whole document).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Diagnostic {
    pub severity: Severity,
    pub file: PathBuf,
    pub pointer: String,
    /// Business-rule id from the spec (`BR-N03`, `BR-S01`...), or a short code for structural
    /// errors (`json`, `schema`, `version`, `null`) and warnings (`unknown-field`, ...).
    pub rule: &'static str,
    pub message: String,
}

impl Diagnostic {
    pub fn new(
        file: &Path,
        pointer: impl Into<String>,
        rule: &'static str,
        message: impl Into<String>,
    ) -> Self {
        Self {
            severity: Severity::Error,
            file: file.to_path_buf(),
            pointer: pointer.into(),
            rule,
            message: message.into(),
        }
    }

    /// Same as [`Diagnostic::new`] but a warning: it never changes the exit code.
    pub fn warning(
        file: &Path,
        pointer: impl Into<String>,
        rule: &'static str,
        message: impl Into<String>,
    ) -> Self {
        Self {
            severity: Severity::Warning,
            ..Self::new(file, pointer, rule, message)
        }
    }

    pub fn is_error(&self) -> bool {
        self.severity == Severity::Error
    }
}

impl fmt::Display for Diagnostic {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(
            f,
            "{}#{}: [{}] {}",
            self.file.display(),
            self.pointer,
            self.rule,
            self.message
        )
    }
}
