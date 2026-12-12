//! Work guard and work.json (BR-W01..W04, BR-X03, AC-W01, AC-W06, AC-W07).

use seamdeck_core::work::WorkError;
use seamdeck_core::work::config::{self, Connection, Platform, Via, WorkConfig};
use seamdeck_core::work::guard::{
    Access, Auth, HttpRequest, check_cli, check_http, is_graphql_query,
};
use serde_json::json;

fn args(s: &str) -> Vec<String> {
    s.split_whitespace().map(str::to_owned).collect()
}

fn read(tool: &str, s: &str) -> Result<bool, WorkError> {
    check_cli(tool, &args(s), Access::ReadOnly).map(|c| c.writes)
}

fn permission(r: Result<impl std::fmt::Debug, WorkError>) -> bool {
    matches!(r, Err(WorkError::Permission(_)))
}

#[test]
fn ac_w01_read_only_refuses_every_spelling_of_a_write() {
    for a in [
        "api -X POST projects/1/issues",
        "api -XPOST projects/1/issues",
        "api -X=POST projects/1/issues",
        "api --method POST projects/1/issues",
        "api --method=put projects/1/issues/2",
        "api -X DELETE projects/1/issues/2",
        "api projects/1/issues -f title=x",
        "api projects/1/issues -ftitle=x",
        "api projects/1/issues --raw-field title=x",
        "api projects/1/issues --input -",
        "api -X GET projects/1/issues -f title=x",
    ] {
        assert!(permission(read("glab", a)), "{a}");
        assert!(permission(read("gh", a)), "{a}");
    }
}

#[test]
fn read_only_allows_plain_reads() {
    for a in [
        "api projects/1/issues?state=all&per_page=100",
        "api --hostname gitlab.example.com projects/1/issues",
        "api --hostname=gitlab.example.com:8443 user",
        "api -X GET user",
        "api --method=get user",
        "api --paginate -i repos/o/r/issues",
    ] {
        assert!(!read("glab", a).unwrap(), "{a}");
    }
}

#[test]
fn cli_refuses_what_is_not_an_api_read_or_write_in_any_mode() {
    for (tool, a) in [
        ("git", "api user"),
        ("glab", "issue list"),
        ("glab", "api"),
        ("glab", "api user other"),
        ("glab", "api https://evil.example/x"),
        ("glab", "api user --hostname"),
        ("glab", "api user --hostname a/b"),
        ("glab", "api user --hostname http://x"),
        ("gh", "api user -F body=@/etc/passwd"),
        ("gh", "api user --field body=x"),
        ("gh", "api user --input /etc/passwd"),
        ("gh", "api user --jq .x"),
        ("gh", "api user -- -X"),
        ("gh", "api user -X TRACE"),
        ("gh", "api user -f novalue"),
        ("gh", "api user -iX"),
    ] {
        for access in [Access::ReadOnly, Access::Write] {
            let r = check_cli(tool, &args(a), access);
            assert!(matches!(r, Err(WorkError::Invalid(_))), "{tool} {a}: {r:?}");
        }
    }
}

#[test]
fn write_access_runs_writes_and_reports_the_method() {
    let c = check_cli(
        "glab",
        &args("api -X PUT projects/1/issues/2 -f labels=a,b"),
        Access::Write,
    )
    .unwrap();
    assert_eq!(
        (c.method.as_str(), c.writes, c.stdin_body),
        ("PUT", true, false)
    );
    let c = check_cli(
        "gh",
        &args("api repos/o/r/issues/1/comments -f body=hi"),
        Access::Write,
    )
    .unwrap();
    assert_eq!(c.method, "POST");
    let c = check_cli("gh", &args("api graphql --input -"), Access::Write).unwrap();
    assert!(c.stdin_body);
}

fn token_conn(id: &str, platform: Platform, host: &str, env: &str) -> Connection {
    Connection {
        id: id.into(),
        name: id.into(),
        platform,
        via: Via::Token,
        host: host.into(),
        token_env: env.into(),
    }
}

fn cfg() -> WorkConfig {
    WorkConfig {
        connections: vec![
            token_conn("gl", Platform::Gitlab, "gitlab.example.com", "GL_TOKEN"),
            token_conn("ln", Platform::Linear, "", "LINEAR_KEY"),
            token_conn("gh", Platform::Github, "", "GH_TOKEN"),
        ],
        ..WorkConfig::default()
    }
}

fn http(url: &str, method: &str, env: &str, body: Option<&str>) -> HttpRequest {
    HttpRequest {
        url: url.into(),
        method: method.into(),
        auth: Auth::PrivateToken,
        token_env: env.into(),
        body: body.map(str::to_owned),
    }
}

#[test]
fn ac_w01_http_read_only() {
    let c = cfg();
    let gl = "https://gitlab.example.com/api/v4/projects/1/issues";
    assert_eq!(
        check_http(&http(gl, "GET", "GL_TOKEN", None), Access::ReadOnly, &c),
        Ok(false)
    );
    for m in ["PUT", "POST", "DELETE", "patch"] {
        assert!(permission(check_http(
            &http(gl, m, "GL_TOKEN", None),
            Access::ReadOnly,
            &c
        )));
        assert_eq!(
            check_http(&http(gl, m, "GL_TOKEN", None), Access::Write, &c),
            Ok(true)
        );
    }
    let ln = "https://api.linear.app/graphql";
    let q = r#"{"query":"query { teams { nodes { key } } }"}"#;
    assert_eq!(
        check_http(
            &http(ln, "POST", "LINEAR_KEY", Some(q)),
            Access::ReadOnly,
            &c
        ),
        Ok(false)
    );
    let m = r#"{"query":"mutation { issueUpdate(id: \"1\") { success } }"}"#;
    assert!(permission(check_http(
        &http(ln, "POST", "LINEAR_KEY", Some(m)),
        Access::ReadOnly,
        &c
    )));
}

#[test]
fn a_token_only_goes_to_the_host_of_a_connection_that_names_it() {
    let c = cfg();
    for (url, env) in [
        ("https://evil.example/api/v4/user", "GL_TOKEN"),
        ("https://gitlab.example.com.evil.example/user", "GL_TOKEN"),
        ("https://gitlab.example.com:8443/api/v4/user", "GL_TOKEN"),
        ("https://api.github.com/user", "GL_TOKEN"),
        ("https://gitlab.example.com/api/v4/user", "HOME"),
    ] {
        let r = check_http(&http(url, "GET", env, None), Access::Write, &c);
        assert!(permission(r.clone()), "{url} {env}: {r:?}");
    }
    assert_eq!(
        check_http(
            &http("https://api.github.com/user", "GET", "GH_TOKEN", None),
            Access::ReadOnly,
            &c
        ),
        Ok(false)
    );
    // CLI connections never lend a token variable
    let mut cli = cfg();
    cli.connections[0].via = Via::Cli;
    let r = check_http(
        &http(
            "https://gitlab.example.com/api/v4/user",
            "GET",
            "GL_TOKEN",
            None,
        ),
        Access::ReadOnly,
        &cli,
    );
    assert!(permission(r));
}

#[test]
fn http_url_shape() {
    let mut c = cfg();
    c.connections.push(token_conn(
        "mock",
        Platform::Gitlab,
        "127.0.0.1:9",
        "MOCK_TOKEN",
    ));
    let bad = [
        ("http://gitlab.example.com/api/v4/user", "GL_TOKEN"),
        ("https://u:p@gitlab.example.com/api/v4/user", "GL_TOKEN"),
        ("file:///etc/passwd", "GL_TOKEN"),
        ("not a url", "GL_TOKEN"),
        ("https://gitlab.example.com/api/v4/user", "lower_case"),
    ];
    for (u, env) in bad {
        let r = check_http(&http(u, "GET", env, None), Access::Write, &c);
        assert!(matches!(r, Err(WorkError::Invalid(_))), "{u}: {r:?}");
    }
    assert!(matches!(
        check_http(
            &http("https://gitlab.example.com/x", "TRACE", "GL_TOKEN", None),
            Access::Write,
            &c
        ),
        Err(WorkError::Invalid(_))
    ));
    // plain http only to a loopback mock
    assert_eq!(
        check_http(
            &http("http://127.0.0.1:9/api/v4/user", "GET", "MOCK_TOKEN", None),
            Access::ReadOnly,
            &c
        ),
        Ok(false)
    );
}

#[test]
fn graphql_query_detection_fails_closed() {
    for q in [
        r#"{"query":"{ viewer { id } }"}"#,
        r#"{"query":"query Teams { teams { nodes { key } } }"}"#,
        r#"{"query":"query { issues(filter: {}) { nodes { mutationCount } } }"}"#,
    ] {
        assert!(is_graphql_query(q), "{q}");
    }
    for q in [
        r#"{"query":"mutation { x }"}"#,
        r#"{"query":"query A { a } mutation B { b }","operationName":"B"}"#,
        r#"{"query":"subscription { x }"}"#,
        r#"{"query":"queryX { a }"}"#,
        r#"{"q":"{ a }"}"#,
        "not json",
        r#"{"query":"  # comment\n MUTATION { x }"}"#,
    ] {
        assert!(!is_graphql_query(q), "{q}");
    }
}

#[test]
fn ac_w06_pipelines_need_one_project_and_views_need_a_connection() {
    let mut c = cfg();
    c.views = serde_json::from_value(json!([
        {"id": "p", "connId": "gl", "name": "Pipes", "kind": "pipelines", "project": "g", "scope": "group"},
        {"id": "m", "connId": "ln", "name": "MRs", "kind": "mrs", "team": "ENG"},
        {"id": "o", "connId": "nope", "name": "Orphan", "kind": "issues"},
        {"id": "t", "connId": "gl", "name": "Team", "kind": "issues", "project": "g", "who": "team"},
    ]))
    .unwrap();
    let p = c.problems().join("\n");
    assert!(p.contains("pipelines need one project"), "{p}");
    assert!(p.contains("Linear has issues only"), "{p}");
    assert!(p.contains("choose a connection"), "{p}");
    assert!(p.contains("list the team's usernames"), "{p}");
}

#[test]
fn work_json_never_takes_a_token_value() {
    // unknown fields (a token pasted into the file) are refused
    let r: Result<WorkConfig, _> = serde_json::from_value(json!({
        "version": 1,
        "connections": [{"id": "a", "name": "a", "platform": "gitlab", "via": "token",
            "tokenEnv": "GL_TOKEN", "token": "glpat-secret"}],
    }));
    assert!(r.is_err());
    // a token value in place of a variable name does not validate
    let c = WorkConfig {
        connections: vec![token_conn("a", Platform::Gitlab, "", "glpat-abcdef123456")],
        ..WorkConfig::default()
    };
    assert!(c.problems().join(" ").contains("environment variable"));
}

#[test]
fn save_and_load_round_trip_privately() {
    let tmp = tempfile::tempdir().unwrap();
    let path = tmp.path().join("cfg/seamdeck/work.json");
    let mut c = cfg();
    c.hosts.insert(
        "hermes".into(),
        config::HostSettings {
            write: true,
            insight_delete: false,
        },
    );
    config::save(&path, &c).unwrap();
    assert_eq!(config::load(&path).unwrap(), c);
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let mode = std::fs::metadata(&path).unwrap().permissions().mode() & 0o777;
        assert_eq!(mode, 0o600);
        let dir = std::fs::metadata(path.parent().unwrap())
            .unwrap()
            .permissions()
            .mode()
            & 0o777;
        assert_eq!(dir, 0o700);
        // a symlinked work.json is refused both ways
        let link = tmp.path().join("link.json");
        std::os::unix::fs::symlink(&path, &link).unwrap();
        assert!(config::load(&link).unwrap_err().contains("symlink"));
        assert!(config::save(&link, &c).unwrap_err().contains("symlink"));
    }
    assert_eq!(
        config::load(&tmp.path().join("missing.json")).unwrap(),
        WorkConfig::default()
    );
    assert_eq!(c.access("hermes"), Access::Write);
    assert_eq!(c.access("codex"), Access::ReadOnly);
}

#[test]
fn ac_w07_import_omp_views_copies_known_fields_only() {
    let conns = json!([
        {"id": "c1", "name": "Company GitLab", "platform": "gitlab", "via": "cli", "host": "gitlab.example.com",
         "tokenEnv": "LEFTOVER", "token": "glpat-should-not-travel"},
        {"id": "c2", "name": "Linear", "platform": "linear", "via": "token", "tokenEnv": "LINEAR_API_KEY"},
        {"id": "c3", "name": "Bad", "platform": "jira", "via": "token"},
    ]);
    let views = json!([
        {"id": "v1", "connId": "c1", "name": "Inventory", "kind": "issues", "project": "acme/inv",
         "scope": "group", "who": "all", "columns": "TODO,DOING", "secret": "x"},
        {"id": "v2", "connId": "c1", "name": "Pipes", "kind": "pipelines", "project": "acme", "scope": "group"},
        {"id": "v3", "connId": "c2", "name": "Eng", "kind": "issues", "team": "ENG"},
    ]);
    let (cfg, notes) = config::import_legacy(&conns, &views, &json!("v3"));
    assert_eq!(cfg.connections.len(), 2);
    assert_eq!(
        cfg.connections[0].token_env, "",
        "CLI connection keeps no variable"
    );
    assert_eq!(
        cfg.views.iter().map(|v| v.id.as_str()).collect::<Vec<_>>(),
        ["v1", "v3"]
    );
    assert_eq!(cfg.active.as_deref(), Some("v3"));
    assert_eq!(notes.len(), 2, "{notes:?}");
    let text = serde_json::to_string(&cfg).unwrap();
    assert!(
        !text.contains("glpat") && !text.contains("secret"),
        "{text}"
    );
    assert!(cfg.problems().is_empty());
}

#[test]
fn import_the_oldest_shape_one_view_per_connection() {
    let conns = json!([{"id": "c1", "name": "Inv", "platform": "gitlab", "via": "cli",
        "project": "acme/inv", "scope": "group", "mine": true, "columns": "A,B"}]);
    let (cfg, notes) =
        config::import_legacy(&conns, &serde_json::Value::Null, &serde_json::Value::Null);
    assert!(notes.is_empty(), "{notes:?}");
    let v = &cfg.views[0];
    assert_eq!(
        (
            v.id.as_str(),
            v.conn_id.as_str(),
            v.who.as_str(),
            v.project.as_str()
        ),
        ("vc1", "c1", "mine", "acme/inv")
    );
}

#[test]
fn br_x02_contract_range() {
    use seamdeck_core::rpc::check_requires;
    for ok in [
        ">=1.0 <2",
        ">=1.0, <2",
        ">= 1.0 < 2",
        "^1",
        "1.0.0",
        ">=0.9",
    ] {
        assert!(check_requires(ok).is_ok(), "{ok}");
    }
    for (bad, kind) in [
        (">=2.0 <3", "IncompatibleVersion"),
        ("<1", "IncompatibleVersion"),
        ("", "InvalidParams"),
        (">=", "InvalidParams"),
        ("banana", "InvalidParams"),
    ] {
        assert_eq!(check_requires(bad).unwrap_err().kind, kind, "{bad}");
    }
}

#[test]
fn bytes_are_only_for_reads() {
    use seamdeck_core::work::transport::{run_cli_bytes, run_http_bytes};
    // A write never returns bytes, even with write access; refused before anything runs.
    let w = run_cli_bytes(
        "glab",
        &args("api -X POST projects/1/uploads"),
        Access::Write,
    );
    assert!(matches!(w, Err(WorkError::Invalid(_))), "{w:?}");
    let req = HttpRequest {
        url: "https://gitlab.example.com/api/v4/projects/1/uploads".into(),
        method: "POST".into(),
        auth: Auth::PrivateToken,
        token_env: "GL_TOKEN".into(),
        body: Some("{}".into()),
    };
    let h = run_http_bytes(&req, Access::Write, &WorkConfig::default());
    assert!(matches!(h, Err(WorkError::Invalid(_))), "{h:?}");
}

#[test]
fn team_views_need_members_and_linear_takes_display_names() {
    let mut c = cfg();
    c.connections.push(
        serde_json::from_value(json!({"id": "ln", "name": "Linear", "platform": "linear", "via": "token", "tokenEnv": "LINEAR_API_KEY"}))
            .unwrap(),
    );
    c.views = serde_json::from_value(json!([
        {"id": "a", "connId": "ln", "name": "Empty team", "kind": "issues", "team": "ENG", "who": "team"},
        {"id": "b", "connId": "ln", "name": "Linear team", "kind": "issues", "team": "ENG", "who": "team", "members": "Thảo, an.ng"},
        {"id": "c", "connId": "gl", "name": "GitLab team", "kind": "issues", "project": "g", "who": "team", "members": "Thảo"},
    ]))
    .unwrap();
    let p = c.problems();
    assert!(
        p.iter()
            .any(|x| x.contains("Empty team") && x.contains("list the team's usernames")),
        "{p:?}"
    );
    assert!(!p.iter().any(|x| x.contains("Linear team")), "{p:?}");
    assert!(
        p.iter()
            .any(|x| x.contains("GitLab team") && x.contains("usernames are letters")),
        "{p:?}"
    );
}

#[test]
fn github_has_pull_requests_and_actions_per_repository() {
    let mut c = cfg();
    c.views = serde_json::from_value(json!([
        {"id": "a", "connId": "gh", "name": "PRs", "kind": "mrs", "project": "o/r", "who": "review"},
        {"id": "b", "connId": "gh", "name": "Runs", "kind": "pipelines", "project": "o/r", "branch": "main"},
        {"id": "c", "connId": "gh", "name": "Org", "kind": "mrs", "project": "o/r", "scope": "group"},
    ]))
    .unwrap();
    let p = c.problems();
    assert!(
        !p.iter()
            .any(|x| x.contains("\"PRs\"") || x.contains("\"Runs\"")),
        "{p:?}"
    );
    assert!(
        p.iter()
            .any(|x| x.contains("\"Org\"") && x.contains("whole group")),
        "{p:?}"
    );
}

#[test]
fn actions_logs_may_carry_escapes_but_the_flag_takes_no_value() {
    assert_eq!(
        read(
            "gh",
            "api repos/o/r/actions/jobs/1/logs --allow-escape-sequences"
        ),
        Ok(false)
    );
    assert!(
        read(
            "gh",
            "api repos/o/r/actions/jobs/1/logs --allow-escape-sequences=1"
        )
        .is_err()
    );
}

#[test]
fn a_graphql_query_reads_and_a_mutation_writes() {
    let q = |a: &[&str]| {
        let v: Vec<String> = a.iter().map(|s| s.to_string()).collect();
        check_cli("glab", &v, Access::ReadOnly).map(|c| c.writes)
    };
    assert_eq!(
        q(&[
            "api",
            "graphql",
            "-f",
            "query=query { currentUser { username } }"
        ]),
        Ok(false)
    );
    assert_eq!(
        q(&[
            "api",
            "graphql",
            "-f",
            "query={ n1: note(id: \"x\") { id } }"
        ]),
        Ok(false)
    );
    assert!(permission(q(&[
        "api",
        "graphql",
        "-f",
        "query=mutation { awardEmojiAdd(input: {}) { errors } }"
    ])));
    // Not the graphql endpoint, or a body from stdin: a write as before.
    assert!(permission(q(&[
        "api",
        "projects/1/notes",
        "-f",
        "query=query { a }"
    ])));
    assert!(permission(q(&[
        "api",
        "graphql",
        "-X",
        "PUT",
        "-f",
        "query=query { a }"
    ])));
    // A second query field wins in both CLIs: the last one is checked.
    assert!(permission(q(&[
        "api",
        "graphql",
        "-f",
        "query=query { a }",
        "-f",
        "query=mutation { b }"
    ])));
}

#[test]
fn a_graphql_query_over_http_reads_on_gitlab_and_github_too() {
    let mut c = cfg();
    c.connections = serde_json::from_value(json!([
        {"id": "gl", "name": "GL", "platform": "gitlab", "via": "token", "host": "git.example.com", "tokenEnv": "GL_TOKEN"},
        {"id": "gh", "name": "GH", "platform": "github", "via": "token", "tokenEnv": "GH_TOKEN"},
    ]))
    .unwrap();
    let r = |url: &str, env: &str, body: &str| HttpRequest {
        url: url.into(),
        method: "POST".into(),
        auth: Auth::Bearer,
        token_env: env.into(),
        body: Some(body.into()),
    };
    let query = r#"{"query": "query { viewer { login } }"}"#;
    let mutation = r#"{"query": "mutation { addReaction(input: {}) { clientMutationId } }"}"#;
    assert_eq!(
        check_http(
            &r("https://git.example.com/api/graphql", "GL_TOKEN", query),
            Access::ReadOnly,
            &c
        ),
        Ok(false)
    );
    assert_eq!(
        check_http(
            &r("https://api.github.com/graphql", "GH_TOKEN", query),
            Access::ReadOnly,
            &c
        ),
        Ok(false)
    );
    assert!(permission(check_http(
        &r("https://api.github.com/graphql", "GH_TOKEN", mutation),
        Access::ReadOnly,
        &c
    )));
    assert!(permission(check_http(
        &r("https://git.example.com/api/v4/projects", "GL_TOKEN", query),
        Access::ReadOnly,
        &c
    )));
}
