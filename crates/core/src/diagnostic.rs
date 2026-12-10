use std::fmt;
use std::path::{Path, PathBuf};

/// One problem found in one file. `pointer` is an RFC 6901 JSON pointer into the document
/// (empty string = whole document).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Diagnostic {
    pub file: PathBuf,
    pub pointer: String,
    /// Business-rule id from the spec (`BR-N03`, `BR-S01`...) or a short code for structural errors.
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
            file: file.to_path_buf(),
            pointer: pointer.into(),
            rule,
            message: message.into(),
        }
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
