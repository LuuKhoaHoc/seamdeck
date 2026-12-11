//! `seamdeck-core`: types, validator and schema generation for `insight.json` v1.
//!
//! All business logic for insight files lives here (BR-X08); the CLI is a thin shell.

pub mod against;
pub mod canonical;
pub mod diagnostic;
pub mod model;
pub mod scan;
pub mod schema;
pub mod validate;

pub use diagnostic::{Diagnostic, Severity};
pub use model::Insight;
