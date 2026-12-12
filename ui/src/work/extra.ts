// Reads that are not issues, MRs or pipelines: label colours, who is signed in, places to pick from.
// All GET; a failure leaves the UI without the extra (no colours, no suggestions), never broken.

import type { Connection } from "@schema/Connection";
import { gitlabReq, githubReq } from "./issues";
import type { HostPort } from "../host/port";
import { type Req, type Run, type Target, parseJson, runBytes } from "./transport";

type Raw = Record<string, any>; // tracker JSON
const enc = encodeURIComponent;

/** Label name → colour, as the tracker defines them. Labels change rarely: one fetch per project
 *  for the life of the page; a failure is retried. */
const colorCache = new Map<string, Promise<Map<string, string>>>();
const LABEL_PAGES = 5;
export function labelColors(t: Target, run: Run): Promise<Map<string, string>> {
  const key = JSON.stringify([t.platform, t.host, t.scope, t.project]);
  let p = colorCache.get(key);
  if (!p) {
    p = fetchLabelColors(t, run);
    p.catch(() => colorCache.delete(key));
    colorCache.set(key, p);
  }
  return p;
}
export const resetLabelColors = () => colorCache.clear();

async function fetchLabelColors(t: Target, run: Run): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  // Big trackers keep a few hundred labels: read up to LABEL_PAGES pages of 100.
  for (let page = 1; page <= LABEL_PAGES; page++) {
    let rows: Raw[] = [];
    if (t.platform === "gitlab" && t.project) {
      const path = `${t.scope === "group" ? "groups" : "projects"}/${enc(t.project)}/labels?per_page=100&page=${page}`;
      rows = parseJson<Raw[]>(await run(gitlabReq(t, "GET", path)));
      for (const l of rows) out.set(l.name, l.color);
    } else if (t.platform === "github" && t.project) {
      rows = parseJson<Raw[]>(await run(githubReq(t, "GET", `repos/${t.project}/labels?per_page=100&page=${page}`)));
      for (const l of rows) out.set(l.name, `#${l.color}`);
    }
    if (rows.length < 100) break;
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

const linearGql = (c: Conn, query: string, variables: Record<string, unknown> = {}): Req => ({
  kind: "http",
  url: "https://api.linear.app/graphql",
  method: "POST",
  auth: "plain",
  tokenEnv: c.tokenEnv,
  body: JSON.stringify({ query, variables }),
});

/** Keep the rows matching `q` (value or label, any case). */
export function matching(rows: Place[], q: string): Place[] {
  const n = q.trim().toLowerCase();
  return n ? rows.filter((r) => r.value.toLowerCase().includes(n) || r.label.toLowerCase().includes(n)) : rows;
}

/** One reply per key for the life of the page (a failure is retried). */
const memo = new Map<string, Promise<Place[]>>();
function once(key: string, load: () => Promise<Place[]>): Promise<Place[]> {
  let p = memo.get(key);
  if (!p) {
    p = load();
    p.catch(() => memo.delete(key));
    memo.set(key, p);
  }
  return p;
}
export const resetSuggestions = () => (memo.clear(), hiddenMembers.clear());

/**
 * Projects, groups, repositories or teams the user can reach, matching `q`: suggestions for the
 * view form. GitLab searches on the server (big instances hold thousands); GitHub and Linear lists
 * are short enough to filter here.
 */
export async function places(c: Conn, scope: "project" | "group", run: Run, q = ""): Promise<Place[]> {
  const t = asTarget(c);
  const conn = JSON.stringify([c.platform, c.host, c.via, c.tokenEnv]);
  if (c.platform === "github") {
    const all = await once(`${conn}|repos`, async () =>
      parseJson<Raw[]>(await run(githubReq(t, "GET", "user/repos?per_page=100&sort=updated"))).map((r) => ({
        value: r.full_name,
        label: r.description ?? "",
      })),
    );
    return matching(all, q);
  }
  if (c.platform === "linear") {
    const all = await once(`${conn}|teams`, async () => {
      const v = parseJson<Raw>(await run(linearGql(c, "{ teams(first: 250) { nodes { key name } } }")));
      return ((v.data?.teams?.nodes ?? []) as Raw[]).map((x) => ({ value: x.key, label: x.name }));
    });
    return matching(all, q);
  }
  // GitLab searches from 3 characters; shorter queries filter the first page here.
  const n = q.trim();
  const s = n.length >= 3 ? `&search=${enc(n)}` : "";
  const path =
    scope === "group"
      ? `groups?per_page=50&order_by=path${s}`
      : `projects?membership=true&simple=true&per_page=50&order_by=last_activity_at${s}${s ? "&search_namespaces=true" : ""}`;
  const rows = await once(`${conn}|${path}`, async () =>
    parseJson<Raw[]>(await run(gitlabReq(t, "GET", path))).map((p) => ({
      value: p.full_path ?? p.path_with_namespace,
      // The path already names the parents: its own name is enough.
      label: p.name ?? "",
    })),
  );
  return s ? rows : matching(rows, n);
}

/**
 * People of the view's place matching `q`, as `View.members` stores them (`value`) with their
 * name (`label`): GitLab members of the project or group (inherited too, searched on the server),
 * GitHub users who can be assigned in the repo, Linear members of the team.
 */
export async function people(t: Target, run: Run, q = ""): Promise<Place[]> {
  const conn = JSON.stringify([t.platform, t.host, t.via, t.tokenEnv]);
  if (t.platform === "linear") {
    if (!t.team) return [];
    const all = await once(`${conn}|team-members|${t.team}`, async () => {
      const v = parseJson<Raw>(
        await run(
          linearGql(
            t,
            // first: 1 / 100 keeps the query under Linear's complexity cap (10000).
            "query($team: String!) { teams(first: 1, filter: { key: { eq: $team } }) { nodes { members(first: 100) { nodes { displayName name active } } } } }",
            { team: t.team },
          ),
        ),
      );
      const rows = (v.data?.teams?.nodes?.[0]?.members?.nodes ?? []) as Raw[];
      return rows.filter((u) => u.active !== false).map((u) => ({ value: u.displayName, label: u.name ?? "" }));
    });
    return matching(all, q);
  }
  if (!t.project) return [];
  if (t.platform === "github") {
    const all = await once(`${conn}|assignees|${t.project}`, async () =>
      parseJson<Raw[]>(await run(githubReq(t, "GET", `repos/${t.project}/assignees?per_page=100`))).map((u) => ({
        value: u.login,
        label: "",
      })),
    );
    return matching(all, q);
  }
  const s = q.trim() ? `&query=${enc(q.trim())}` : "";
  const path = `${t.scope === "group" ? "groups" : "projects"}/${enc(t.project)}/members/all?per_page=50${s}`;
  const humans = (rows: Raw[]) =>
    rows
      // Project/group access tokens are users too (`project_6_bot_…`); nobody assigns work to them.
      .filter((u) => u.state !== "blocked" && u.state !== "deactivated" && !u.bot && !/^(project|group)_\d+_bot(_|$)/.test(String(u.username)))
      .map((u) => ({ value: u.username, label: u.name ?? "" }));
  const place = `${conn}|${t.scope}|${t.project}`;
  if (!hiddenMembers.has(place)) {
    try {
      return await once(`${conn}|${path}`, async () => humans(parseJson<Raw[]>(await run(gitlabReq(t, "GET", path)))));
    } catch (e) {
      // Some instances hide member lists from non-owners (403): search the instance's users instead.
      if (!/\b(403|404)\b|Forbidden|Not Found/i.test(String(e))) throw e;
      hiddenMembers.add(place);
    }
  }
  // User search starts at 3 characters; shorter queries filter the first page here.
  const n = q.trim();
  const users = `users?active=true&per_page=${n.length >= 3 ? `50&search=${enc(n)}` : "100"}`;
  const rows = await once(`${conn}|${users}`, async () => humans(parseJson<Raw[]>(await run(gitlabReq(t, "GET", users)))));
  return n.length >= 3 ? rows : matching(rows, n);
}

/** GitLab places whose member list the signed-in user may not read. */
const hiddenMembers = new Set<string>();

const MIME: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", bmp: "image/bmp", avif: "image/avif" };
const UPLOAD = /\/uploads\/([0-9a-f]{16,64})\/([^/?#]+)$/i;
const images = new Map<string, Promise<string | null>>();

/**
 * GitLab uploads behind the sign-in, as data: URLs: `/uploads/<secret>/<file>` of the item's
 * project (or the same URL in full on the connection's host), read through core with the
 * connection's auth. Other images, other trackers and SVG stay links (null). Cached per page.
 */
export function uploadLoader(t: Target, host: HostPort): ((src: string, base: string) => Promise<string | null>) | undefined {
  if (t.platform !== "gitlab") return undefined;
  const run = runBytes(host);
  return (src, base) => {
    const page = base.includes("/-/") ? base.slice(0, base.indexOf("/-/")) : "";
    if (!page) return Promise.resolve(null);
    let path = src;
    try {
      const u = new URL(src, page);
      if (u.host !== new URL(page).host) return Promise.resolve(null);
      path = u.pathname;
    } catch {
      return Promise.resolve(null);
    }
    const m = UPLOAD.exec(path);
    const mime = MIME[(m?.[2] ?? "").split(".").pop()?.toLowerCase() ?? ""];
    if (!m || !mime) return Promise.resolve(null);
    const project = new URL(page).pathname.replace(/^\/+|\/+$/g, "");
    const file = enc(decodeURIComponent(m[2] ?? ""));
    const key = `${t.host}|${project}|${m[1]}|${file}`;
    let p = images.get(key);
    if (!p) {
      p = run(gitlabReq(t, "GET", `projects/${enc(project)}/uploads/${m[1]}/${file}`)).then((b64) => (b64 ? `data:${mime};base64,${b64}` : null));
      p.catch(() => images.delete(key));
      images.set(key, p);
    }
    return p;
  };
}
