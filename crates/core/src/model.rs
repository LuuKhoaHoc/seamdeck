//! `insight.json` v1 types. The JSON Schema (`schema/insight.schema.json`) and the TypeScript
//! types (`schema/ts/*.ts`) are generated from these types by `seamdeck schema` (BR-X11, D11).
//! Never edit the generated files by hand.

use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use ts_rs::TS;

/// The only `version` this build understands.
pub const SUPPORTED_VERSION: u32 = 1;

/// Topic id pattern. Mirrored by the `regex` attribute on [`Insight::topic`]; a test keeps them in sync.
pub const TOPIC_PATTERN: &str = "^[A-Z][A-Z0-9]{1,5}$";
/// Check id pattern `CHK-<TOPIC>-NN` (NN = 2 or more digits).
pub const CHECK_ID_PATTERN: &str = "^CHK-[A-Z][A-Z0-9]{1,5}-[0-9]{2,}$";

/// One topic = one unit of work with a stable trust ledger: `docs/insights/<dir>/insight.json`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, JsonSchema, TS)]
#[serde(deny_unknown_fields)]
#[ts(optional_fields)]
pub struct Insight {
    /// Schema version. Must be 1.
    #[schemars(extend("const" = 1))]
    pub version: u32,
    /// Short topic id, unique in the repo (BR-Q02). Prefix of every check id.
    #[schemars(regex(pattern = r"^[A-Z][A-Z0-9]{1,5}$"))]
    pub topic: String,
    /// Tracker references, e.g. `crm#12`, `app!1500`. Used to match issue/MR comments.
    pub refs: Vec<String>,
    pub brief: Brief,
    pub checks: Vec<Check>,
    pub open_items: Vec<OpenItem>,
    pub decisions: Vec<Decision>,
}

/// What the agent understood about the job. Keep it to about one screen.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, JsonSchema, TS)]
#[serde(deny_unknown_fields)]
#[ts(optional_fields)]
pub struct Brief {
    pub goal: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub actors: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub in_scope: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub out_of_scope: Option<Vec<String>>,
    /// Source links (spec, ticket, chat).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub sources: Option<Vec<String>>,
}

/// One thing that must be true, provable pass/fail. Never carries steps (BR-N10).
/// There is no QC verdict here: QC receipts are read from tracker comments (BR-Q03).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, JsonSchema, TS)]
#[serde(deny_unknown_fields)]
#[ts(optional_fields)]
pub struct Check {
    /// `CHK-<TOPIC>-NN`. Never renumbered or reused (BR-Q01).
    #[schemars(regex(pattern = r"^CHK-[A-Z][A-Z0-9]{1,5}-[0-9]{2,}$"))]
    pub id: String,
    pub text: String,
    pub layer: Layer,
    /// One line: UI, API, unit test, number reconciliation...
    pub how: String,
    /// The `self` verdict (dev or agent). `pass`/`fail` need evidence, `checked_at` and `by.kind`.
    pub status: Status,
    /// Evidence URLs (http/https).
    pub evidence: Vec<String>,
    /// Git commit the verdict was made at.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub commit: Option<String>,
    /// RFC 3339 date-time.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub checked_at: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub by: Option<Actor>,
    /// Repo-relative globs this check covers. Missing or empty means unknown, not "everything".
    #[serde(skip_serializing_if = "Option::is_none")]
    pub covers: Option<Vec<String>>,
    /// Path of the automated test, if the check is repeatable by CI.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub automated: Option<String>,
    /// Set `true` instead of deleting a check; the id stays reserved (BR-Q01).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub retired: Option<bool>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, JsonSchema, TS)]
#[serde(rename_all = "snake_case")]
pub enum Layer {
    Fe,
    Be,
    Qc,
    Data,
    Any,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, JsonSchema, TS)]
#[serde(rename_all = "snake_case")]
pub enum Status {
    NotVerified,
    Pass,
    Fail,
}

/// Who made a verdict. Replaces the plain-string `by` of the older spec (D8).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, JsonSchema, TS)]
#[serde(deny_unknown_fields)]
#[ts(optional_fields)]
pub struct Actor {
    pub kind: ActorKind,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    /// Free text: `omp`, `codex`, `claude-code`, `hermes`, `antigravity`...
    #[serde(skip_serializing_if = "Option::is_none")]
    pub harness: Option<String>,
    /// Host session id, if the host provides one.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub session: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, JsonSchema, TS)]
#[serde(rename_all = "snake_case")]
pub enum ActorKind {
    Agent,
    Human,
}

/// A question, assumption, blocker or risk that someone has to handle (BR-N06).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, JsonSchema, TS)]
#[serde(deny_unknown_fields)]
#[ts(optional_fields)]
pub struct OpenItem {
    pub id: String,
    pub kind: OpenItemKind,
    pub text: String,
    /// BE / BA / QC / PO / a name.
    pub owner: String,
    /// Check ids this item blocks.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub blocks: Option<Vec<String>>,
    pub status: OpenItemStatus,
    /// Required when `status` is `resolved`.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub resolution: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, JsonSchema, TS)]
#[serde(rename_all = "snake_case")]
pub enum OpenItemKind {
    Question,
    Assumption,
    Blocker,
    Risk,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, JsonSchema, TS)]
#[serde(rename_all = "snake_case")]
pub enum OpenItemStatus {
    Open,
    Resolved,
}

/// An agreed decision. Append-only: to change one, add a new decision with `supersedes` (BR-N07).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, JsonSchema, TS)]
#[serde(deny_unknown_fields)]
#[ts(optional_fields)]
pub struct Decision {
    pub id: String,
    pub decision: String,
    pub why: String,
    pub by: String,
    /// RFC 3339 date-time.
    pub at: String,
    /// Id of the decision this one replaces.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub supersedes: Option<String>,
    /// Source links (tracker comment, chat).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub sources: Option<Vec<String>>,
}
