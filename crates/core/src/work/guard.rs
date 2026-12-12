//! The read/write guard (BR-W01, BR-W02, BR-W03). Runs in core so a host's UI is never trusted
//! to decide what writes.
//!
//! CLI calls are checked against an allowlist of flags rather than a denylist: `glab`/`gh` parse
//! flags with pflag, which also accepts `-XPOST`, `-X=POST` and `--method=POST`, so matching a
//! few exact strings (what the old Python controller did) lets writes through.

use url::Url;

use super::WorkError;
use super::config::WorkConfig;

/// What a host may do with Work. Read-only unless the user turned on `work.write` for it.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Access {
    ReadOnly,
    Write,
}

const READ_ONLY: &str =
    "Read-only: this host may only read. Turn on work.write for it to change the tracker";
const METHODS: [&str; 5] = ["GET", "POST", "PUT", "PATCH", "DELETE"];

/// What an allowed `glab api` / `gh api` call will do.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CliCall {
    pub method: String,
    pub writes: bool,
    /// The call reads its body from stdin (`--input -`).
    pub stdin_body: bool,
}

/// Check one `glab api …` / `gh api …` call before anything runs.
pub fn check_cli(tool: &str, args: &[String], access: Access) -> Result<CliCall, WorkError> {
    let invalid = |m: String| Err(WorkError::Invalid(m));
    if tool != "glab" && tool != "gh" {
        return invalid(format!("unsupported CLI \"{tool}\" (only glab and gh)"));
    }
    if args.first().map(String::as_str) != Some("api") {
        return invalid("only the `api` subcommand may run".into());
    }

    let mut method: Option<String> = None;
    let mut fields = 0usize;
    // The GraphQL document of `api graphql -f query=…` (the last one wins, as in both CLIs).
    let mut query: Option<&str> = None;
    let mut stdin_body = false;
    let mut endpoint: Option<&str> = None;
    let mut rest = args[1..].iter();
    while let Some(arg) = rest.next() {
        let Some((flag, inline)) = split_flag(arg) else {
            if endpoint.is_some() {
                return invalid(format!(
                    "only one endpoint may be given (also got \"{arg}\")"
                ));
            }
            check_endpoint(arg)?;
            endpoint = Some(arg);
            continue;
        };
        match flag {
            // gh refuses a body with terminal escapes (Actions logs); the output only reaches the
            // UI, which strips them, never a terminal.
            "--paginate" | "-i" | "--include" | "--silent" | "--allow-escape-sequences" => {
                if inline.is_some() {
                    return invalid(format!("{flag} takes no value"));
                }
            }
            "--hostname" => check_host(value(flag, inline, &mut rest)?)?,
            "-X" | "--method" => {
                let m = value(flag, inline, &mut rest)?.to_ascii_uppercase();
                if !METHODS.contains(&m.as_str()) {
                    return invalid(format!("unsupported method {m}"));
                }
                method = Some(m);
            }
            "-f" | "--raw-field" => {
                let v = value(flag, inline, &mut rest)?;
                if !v.contains('=') {
                    return invalid(format!("{flag} takes key=value"));
                }
                if let Some(q) = v.strip_prefix("query=") {
                    query = Some(q);
                }
                fields += 1;
            }
            // `-F key=@path` uploads a local file to the tracker.
            "-F" | "--field" => {
                return invalid(format!("{flag} can read local files (@path); use -f"));
            }
            "--input" => {
                if value(flag, inline, &mut rest)? != "-" {
                    return invalid("--input may only read the request body from stdin (-)".into());
                }
                stdin_body = true;
            }
            other => return invalid(format!("flag {other} is not allowed")),
        }
    }
    if endpoint.is_none() {
        return invalid("missing the API endpoint".into());
    }
    // pflag semantics of both CLIs: a field or a body without -X means POST.
    let method = method.unwrap_or_else(|| {
        if fields > 0 || stdin_body {
            "POST"
        } else {
            "GET"
        }
        .to_owned()
    });
    // A GraphQL query only reads (reactions of every comment in one request); a mutation writes.
    let graphql_read = endpoint == Some("graphql")
        && method == "POST"
        && !stdin_body
        && query.is_some_and(|q| is_graphql_query(&serde_json::json!({ "query": q }).to_string()));
    let writes = !graphql_read && (method != "GET" || fields > 0 || stdin_body);
    if writes && access == Access::ReadOnly {
        return Err(WorkError::Permission(READ_ONLY.into()));
    }
    Ok(CliCall {
        method,
        writes,
        stdin_body,
    })
}

/// `--name=value` → (`--name`, value); `-Xvalue` / `-X=value` → (`-X`, value); a positional → None.
fn split_flag(arg: &str) -> Option<(&str, Option<&str>)> {
    if let Some(long) = arg.strip_prefix("--") {
        if long.is_empty() {
            return Some(("--", None)); // end-of-flags marker: refused as an unknown flag
        }
        return Some(match arg.split_once('=') {
            Some((name, v)) => (name, Some(v)),
            None => (arg, None),
        });
    }
    let mut chars = arg.char_indices();
    match (chars.next(), chars.next()) {
        (Some((_, '-')), Some((_, c))) => {
            let split = 1 + c.len_utf8();
            let rest = &arg[split..];
            let rest = rest.strip_prefix('=').unwrap_or(rest);
            Some((&arg[..split], (!rest.is_empty()).then_some(rest)))
        }
        _ => None,
    }
}

fn value<'a>(
    flag: &str,
    inline: Option<&'a str>,
    rest: &mut std::slice::Iter<'a, String>,
) -> Result<&'a str, WorkError> {
    inline
        .or_else(|| rest.next().map(String::as_str))
        .ok_or_else(|| WorkError::Invalid(format!("{flag} needs a value")))
}

fn check_endpoint(e: &str) -> Result<(), WorkError> {
    if e.is_empty() || e.starts_with('-') || e.contains("://") || e.chars().any(char::is_control) {
        return Err(WorkError::Invalid(format!(
            "endpoint must be an API path of the signed-in host, got \"{e}\""
        )));
    }
    Ok(())
}

/// A host name with an optional port, nothing else (no scheme, user or path).
pub fn check_host(h: &str) -> Result<(), WorkError> {
    let (name, port) = match h.rsplit_once(':') {
        Some((n, p)) => (n, Some(p)),
        None => (h, None),
    };
    let name_ok = !name.is_empty()
        && name.len() <= 253
        && name
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '-')
        && !name.starts_with(['.', '-']);
    let port_ok = port.is_none_or(|p| !p.is_empty() && p.len() <= 5 && p.parse::<u16>().is_ok());
    if name_ok && port_ok {
        Ok(())
    } else {
        Err(WorkError::Invalid(format!("\"{h}\" is not a host name")))
    }
}

/// How the token goes into the request.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Auth {
    /// `Authorization: Bearer <token>` (GitHub, GitLab OAuth).
    Bearer,
    /// `PRIVATE-TOKEN: <token>` (GitLab personal access token).
    PrivateToken,
    /// `Authorization: <token>` (Linear API key).
    Plain,
}

impl Auth {
    pub fn parse(s: &str) -> Result<Auth, WorkError> {
        match s {
            "bearer" => Ok(Auth::Bearer),
            "private-token" => Ok(Auth::PrivateToken),
            "plain" => Ok(Auth::Plain),
            other => Err(WorkError::Invalid(format!("unknown auth style {other}"))),
        }
    }
}

/// One HTTP request for a token connection. The request names the token's environment variable;
/// the value never comes from or goes back to the caller (BR-X03).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct HttpRequest {
    pub url: String,
    pub method: String,
    pub auth: Auth,
    pub token_env: String,
    pub body: Option<String>,
}

/// Check a request before the token is read. Returns whether it writes.
///
/// The token of `token_env` only goes to the API host of a connection in `work.json` that uses
/// that variable, so a request cannot send someone's GitLab token to another host.
pub fn check_http(
    req: &HttpRequest,
    access: Access,
    config: &WorkConfig,
) -> Result<bool, WorkError> {
    let url = Url::parse(&req.url)
        .map_err(|e| WorkError::Invalid(format!("bad URL \"{}\": {e}", req.url)))?;
    let host = url
        .host_str()
        .ok_or_else(|| WorkError::Invalid("the URL has no host".into()))?;
    let loopback = matches!(host, "localhost" | "127.0.0.1" | "[::1]");
    match url.scheme() {
        "https" => {}
        "http" if loopback => {} // a local mock tracker (AC-X01)
        _ => return Err(WorkError::Invalid("API URL must be https://".into())),
    }
    if !url.username().is_empty() || url.password().is_some() {
        return Err(WorkError::Invalid(
            "the URL may not carry credentials".into(),
        ));
    }
    let method = req.method.to_ascii_uppercase();
    if !METHODS.contains(&method.as_str()) {
        return Err(WorkError::Invalid(format!("unsupported method {method}")));
    }
    if !is_env_name(&req.token_env) {
        return Err(WorkError::Invalid(
            "token variable must look like MY_TOKEN".into(),
        ));
    }
    let authority = match url.port() {
        Some(p) => format!("{host}:{p}"),
        None => host.to_owned(),
    };
    let bound = config.connections.iter().any(|c| {
        c.via == super::config::Via::Token
            && c.token_env == req.token_env
            && c.api_host().eq_ignore_ascii_case(&authority)
    });
    if !bound {
        return Err(WorkError::Permission(format!(
            "{} is only sent to the host of a saved connection that uses it, not {authority}",
            req.token_env
        )));
    }
    // A GraphQL query (Linear, GitLab `/api/graphql`, GitHub `/graphql`) only reads.
    let graphql_query = method == "POST"
        && url.path().ends_with("/graphql")
        && req.body.as_deref().is_some_and(is_graphql_query);
    let writes = method != "GET" && !graphql_query;
    if writes && access == Access::ReadOnly {
        return Err(WorkError::Permission(READ_ONLY.into()));
    }
    Ok(writes)
}

pub fn is_env_name(s: &str) -> bool {
    let mut cs = s.chars();
    cs.next()
        .is_some_and(|c| c.is_ascii_uppercase() || c == '_')
        && cs.all(|c| c.is_ascii_uppercase() || c.is_ascii_digit() || c == '_')
}

/// A GraphQL body that only queries: `{"query": "query …"}` or `{"query": "{ … }"}`, with no
/// `mutation`/`subscription` word anywhere in the document (fail closed: a document may hold
/// several operations and pick one by `operationName`).
pub fn is_graphql_query(body: &str) -> bool {
    let Ok(v) = serde_json::from_str::<serde_json::Value>(body) else {
        return false;
    };
    let Some(q) = v.get("query").and_then(|q| q.as_str()) else {
        return false;
    };
    let doc: String = q
        .lines()
        .map(|l| l.split('#').next().unwrap_or(""))
        .collect::<Vec<_>>()
        .join("\n");
    let words = doc
        .split(|c: char| !(c.is_ascii_alphanumeric() || c == '_'))
        .filter(|w| !w.is_empty());
    let mut words_lower = words.map(str::to_ascii_lowercase);
    if words_lower.any(|w| w == "mutation" || w == "subscription") {
        return false;
    }
    let t = doc.trim_start();
    t.starts_with('{')
        || t.strip_prefix("query").is_some_and(|r| {
            r.is_empty() || !r.starts_with(|c: char| c.is_ascii_alphanumeric() || c == '_')
        })
}
