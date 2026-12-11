// Reads that are not issues, MRs or pipelines: label colours, who is signed in, places to pick from.
// All GET; a failure leaves the UI without the extra (no colours, no suggestions), never broken.

import type { Connection } from "@schema/Connection";
import { gitlabReq, githubReq } from "./issues";
import { type Run, type Target, parseJson } from "./transport";

type Raw = Record<string, any>; // tracker JSON
const enc = encodeURIComponent;

/** Label name → colour, as the tracker defines them. */
export async function labelColors(t: Target, run: Run): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (t.platform === "gitlab" && t.project) {
    const path = `${t.scope === "group" ? "groups" : "projects"}/${enc(t.project)}/labels?per_page=100`;
    for (const l of parseJson<Raw[]>(await run(gitlabReq(t, "GET", path)))) out.set(l.name, l.color);
  } else if (t.platform === "github" && t.project) {
    for (const l of parseJson<Raw[]>(await run(githubReq(t, "GET", `repos/${t.project}/labels?per_page=100`)))) out.set(l.name, `#${l.color}`);
  }
  return out;
}

type Conn = Omit<Connection, "id" | "name">;
const asTarget = (c: Conn): Target => ({
  ...c,
  id: "",
  connId: "",
  name: "",
  connName: "",
  kind: "issues",
  project: "",
  scope: "project",
  who: "all",
  members: "",
  columns: "",
  team: "",
  branch: "",
});

/** The signed-in user's name: the "Test sign-in" button and the sidebar's connection rows. */
export async function whoami(c: Conn, run: Run): Promise<string> {
  const t = asTarget(c);
  if (c.platform === "linear") {
    const v = parseJson<Raw>(
      await run({
        kind: "http",
        url: "https://api.linear.app/graphql",
        method: "POST",
        auth: "plain",
        tokenEnv: c.tokenEnv,
        body: JSON.stringify({ query: "{ viewer { name } }", variables: {} }),
      }),
    );
    return v.data?.viewer?.name ?? "";
  }
  const u = parseJson<Raw>(await run(c.platform === "github" ? githubReq(t, "GET", "user") : gitlabReq(t, "GET", "user")));
  return u.username ?? u.login ?? "";
}

export interface Place {
  value: string;
  label: string;
}

/** Projects, groups or repositories the user can reach: suggestions for the view form. */
export async function places(c: Conn, scope: "project" | "group", run: Run): Promise<Place[]> {
  const t = asTarget(c);
  if (c.platform === "github") {
    const repos = parseJson<Raw[]>(await run(githubReq(t, "GET", "user/repos?per_page=100&sort=updated")));
    return repos.map((r) => ({ value: r.full_name, label: r.full_name }));
  }
  if (c.platform === "linear") {
    const v = parseJson<Raw>(
      await run({
        kind: "http",
        url: "https://api.linear.app/graphql",
        method: "POST",
        auth: "plain",
        tokenEnv: c.tokenEnv,
        body: JSON.stringify({ query: "{ teams(first: 100) { nodes { key name } } }", variables: {} }),
      }),
    );
    return ((v.data?.teams?.nodes ?? []) as Raw[]).map((x) => ({ value: x.key, label: x.name }));
  }
  if (c.platform !== "gitlab") return [];
  const path =
    scope === "group"
      ? "groups?min_access_level=10&per_page=100&order_by=path"
      : "projects?membership=true&simple=true&per_page=100&order_by=last_activity_at";
  return parseJson<Raw[]>(await run(gitlabReq(t, "GET", path))).map((p) => ({
    value: p.full_path ?? p.path_with_namespace,
    label: p.full_name ?? p.name_with_namespace ?? p.full_path,
  }));
}
