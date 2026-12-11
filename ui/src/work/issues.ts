/**
 * Issue trackers (GitLab, GitHub, Linear) behind one Ticket shape. Pure: each adapter turns an
 * intent into requests and parses replies; the transport is injected (`Run`), so tests use a fake.
 * Ported from the omp fork's work-adapters.js.
 */
import { type Req, type Run, type Target, members, origin, parseJson } from "./transport";

export const OPEN = "Open";
export const CLOSED = "Closed";

export interface Ticket {
  /** GitLab group views: "<project_id>:<iid>". */
  id: string;
  /** "#12", "repo#12" (group views), "ENG-4" (Linear). */
  key: string;
  title: string;
  body: string;
  state: "open" | "closed";
  stateName: string;
  column: string;
  labels: string[];
  assignees: string[];
  author: string;
  url: string;
  createdAt: string;
  updatedAt: string;
  closedAt: string | null;
  dueDate: string | null;
  /** The tracker's own JSON, for display-only fields (milestone, priority, weight). */
  raw?: Record<string, any>;
}

export interface Edit {
  title?: string;
  body?: string;
  labels?: string[];
  state?: "open" | "closed";
  stateId?: string;
}

export interface Note {
  id: string;
  author: string;
  name: string;
  body: string;
  createdAt: string;
  edited: boolean;
}

export interface Thread {
  id: string;
  notes: Note[];
  resolvable: boolean;
  resolved: boolean;
  /** "path:line" for a diff thread. */
  file: string | null;
}

/** A save refused because the ticket changed on the server since it was opened (BR-W06). */
export class ConflictError extends Error {
  constructor(readonly latest: Ticket) {
    super("changed on the server since it was opened");
    this.name = "ConflictError";
  }
}

export const columnsOf = (t: { columns: string }): string[] =>
  t.columns.split(",").map((s) => s.trim()).filter(Boolean);

/** Closed → Closed; else the first column label it carries in board order (BR-W07); else Open. */
export function columnFor(t: { columns: string }, state: string, labels: string[]): string {
  if (state === "closed") return CLOSED;
  return columnsOf(t).find((c) => labels.includes(c)) ?? OPEN;
}

/** Moving between label columns: drop every column label, add the target one. */
export function moveEdit(t: { columns: string }, ticket: Ticket, column: string): Edit {
  const cols = columnsOf(t);
  const kept = ticket.labels.filter((l) => !cols.includes(l));
  if (column === CLOSED) return { state: "closed" };
  return { state: "open", labels: column === OPEN ? kept : [...kept, column] };
}

type Raw = Record<string, any>; // tracker JSON, read field by field below

interface Platform {
  list(t: Target): Req[];
  get(t: Target, id: string): Req;
  save(t: Target, ticket: Ticket, edit: Edit): Req | null;
  comment(t: Target, ticket: Ticket, body: string): Req;
  discussions?(t: Target, ticket: Ticket): Req;
  parse(t: Target, it: Raw): Ticket;
}

function cliArgs(host: string, method: string, path: string, fields?: Record<string, unknown>): string[] {
  const args = ["api"];
  if (host) args.push("--hostname", host);
  if (method !== "GET") args.push("-X", method);
  args.push(path);
  for (const [k, v] of Object.entries(fields ?? {})) {
    if (Array.isArray(v)) {
      if (!v.length) args.push("-f", `${k}[]`);
      for (const x of v) args.push("-f", `${k}[]=${String(x)}`);
    } else args.push("-f", `${k}=${String(v)}`);
  }
  return args;
}

// ── GitLab ───────────────────────────────────────────────────────────────
const isGroup = (t: Target) => t.scope === "group";

export function gitlabReq(t: Target, method: string, path: string, fields?: Record<string, unknown>): Req {
  if (t.via === "cli") return { kind: "cli", tool: "glab", args: cliArgs(t.host, method, path, fields) };
  return {
    kind: "http",
    url: `${origin(t.host, "gitlab.com")}/api/v4/${path}`,
    method,
    auth: "private-token",
    tokenEnv: t.tokenEnv,
    body: fields ? JSON.stringify(fields) : null,
  };
}

const glIssue = (t: Target, id: string, rest = "") => {
  const [pid, iid] = isGroup(t) ? id.split(":") : [encodeURIComponent(t.project), id];
  return `projects/${pid}/issues/${iid}${rest}`;
};
const glList = (t: Target, filter = "") =>
  `${isGroup(t) ? "groups" : "projects"}/${encodeURIComponent(t.project)}/issues?state=all&per_page=100&order_by=updated_at${filter}`;

const gitlab: Platform = {
  list(t) {
    if (t.who === "mine") return [gitlabReq(t, "GET", glList(t, "&scope=assigned_to_me"))];
    if (t.who === "team")
      return members(t).map((u) => gitlabReq(t, "GET", glList(t, `&scope=all&assignee_username=${encodeURIComponent(u)}`)));
    return [gitlabReq(t, "GET", glList(t))];
  },
  get: (t, id) => gitlabReq(t, "GET", glIssue(t, id)),
  save(t, ticket, e) {
    const f: Record<string, unknown> = {};
    if (e.title != null && e.title !== ticket.title) f.title = e.title;
    if (e.body != null && e.body !== ticket.body) f.description = e.body;
    if (e.labels) f.labels = e.labels.join(",");
    if (e.state && e.state !== ticket.state) f.state_event = e.state === "closed" ? "close" : "reopen";
    return Object.keys(f).length ? gitlabReq(t, "PUT", glIssue(t, ticket.id), f) : null;
  },
  comment: (t, ticket, body) => gitlabReq(t, "POST", glIssue(t, ticket.id, "/notes"), { body }),
  discussions: (t, ticket) => gitlabReq(t, "GET", glIssue(t, ticket.id, "/discussions?per_page=100")),
  parse(t, it) {
    const labels: string[] = it.labels ?? [];
    const state = it.state === "closed" ? "closed" : "open";
    const full: string = it.references?.full ?? "";
    return {
      id: isGroup(t) ? `${it.project_id}:${it.iid}` : String(it.iid),
      key: isGroup(t) && full ? (full.split("/").pop() ?? `#${it.iid}`) : `#${it.iid}`,
      title: it.title ?? "",
      body: it.description ?? "",
      state,
      stateName: state,
      column: columnFor(t, state, labels),
      labels,
      assignees: (it.assignees ?? []).map((a: Raw) => a.username),
      author: it.author?.username ?? "",
      url: it.web_url ?? "",
      createdAt: it.created_at ?? "",
      updatedAt: it.updated_at ?? "",
      closedAt: it.closed_at ?? null,
      dueDate: it.due_date ?? it.milestone?.due_date ?? null,
    };
  },
};

/** GitLab discussions → threads, oldest first; system notes ("added label") dropped. */
export function parseDiscussions(list: unknown): Thread[] {
  const out: Thread[] = [];
  for (const d of Array.isArray(list) ? (list as Raw[]) : []) {
    const all: Raw[] = d.notes ?? [];
    const notes = all
      .filter((n) => !n.system)
      .map((n) => ({
        id: String(n.id),
        author: n.author?.username ?? "",
        name: n.author?.name ?? "",
        body: n.body ?? "",
        createdAt: n.created_at ?? "",
        edited: !!n.updated_at && n.updated_at !== n.created_at,
      }));
    if (!notes.length) continue;
    const pos = all[0]?.position;
    const line = pos?.new_line ?? pos?.old_line;
    out.push({
      id: String(d.id),
      notes,
      resolvable: !!all[0]?.resolvable,
      resolved: all.every((n) => !n.resolvable || n.resolved),
      file: pos ? `${pos.new_path ?? pos.old_path}${line ? `:${line}` : ""}` : null,
    });
  }
  return out.sort((a, b) => (a.notes[0]?.createdAt ?? "").localeCompare(b.notes[0]?.createdAt ?? ""));
}

// ── GitHub ───────────────────────────────────────────────────────────────
export function githubReq(t: Target, method: string, path: string, fields?: Record<string, unknown>): Req {
  if (t.via === "cli") return { kind: "cli", tool: "gh", args: cliArgs("", method, path, fields) };
  return {
    kind: "http",
    url: `${origin(t.host, "api.github.com")}/${path}`,
    method,
    auth: "bearer",
    tokenEnv: t.tokenEnv,
    body: fields ? JSON.stringify(fields) : null,
  };
}
const ghIssues = (t: Target, rest = "") => `repos/${t.project}/issues${rest}`;

const github: Platform = {
  list: (t) => [githubReq(t, "GET", ghIssues(t, "?state=all&per_page=100&sort=updated"))],
  get: (t, id) => githubReq(t, "GET", ghIssues(t, `/${id}`)),
  save(t, ticket, e) {
    const f: Record<string, unknown> = {};
    if (e.title != null && e.title !== ticket.title) f.title = e.title;
    if (e.body != null && e.body !== ticket.body) f.body = e.body;
    if (e.labels) f.labels = e.labels;
    if (e.state && e.state !== ticket.state) f.state = e.state;
    return Object.keys(f).length ? githubReq(t, "PATCH", ghIssues(t, `/${ticket.id}`), f) : null;
  },
  comment: (t, ticket, body) => githubReq(t, "POST", ghIssues(t, `/${ticket.id}/comments`), { body }),
  parse(t, it) {
    const labels: string[] = (it.labels ?? []).map((l: Raw | string) => (typeof l === "string" ? l : l.name));
    const state = it.state === "closed" ? "closed" : "open";
    return {
      id: String(it.number),
      key: `#${it.number}`,
      title: it.title ?? "",
      body: it.body ?? "",
      state,
      stateName: state,
      column: columnFor(t, state, labels),
      labels,
      assignees: (it.assignees ?? []).map((a: Raw) => a.login),
      author: it.user?.login ?? "",
      url: it.html_url ?? "",
      createdAt: it.created_at ?? "",
      updatedAt: it.updated_at ?? "",
      closedAt: it.closed_at ?? null,
      dueDate: it.milestone?.due_on ?? null,
    };
  },
};

// ── Linear (GraphQL, token only) ─────────────────────────────────────────
const LINEAR_FIELDS =
  "id identifier title description url createdAt updatedAt dueDate completedAt state { id name type } labels { nodes { name } } assignee { name } creator { name }";
const gql = (t: Target, query: string, variables: Record<string, unknown>): Req => ({
  kind: "http",
  url: "https://api.linear.app/graphql",
  method: "POST",
  auth: "plain",
  tokenEnv: t.tokenEnv,
  body: JSON.stringify({ query, variables }),
});

const linear: Platform = {
  list: (t) => [
    gql(
      t,
      `query($team: String!) { issues(first: 100, orderBy: updatedAt, filter: { team: { key: { eq: $team } } }) { nodes { ${LINEAR_FIELDS} } }
       workflowStates(filter: { team: { key: { eq: $team } } }) { nodes { id name type position } } }`,
      { team: t.team },
    ),
  ],
  get: (t, id) => gql(t, `query($id: String!) { issue(id: $id) { ${LINEAR_FIELDS} } }`, { id }),
  save(t, ticket, e) {
    const input: Record<string, unknown> = {};
    if (e.title != null && e.title !== ticket.title) input.title = e.title;
    if (e.body != null && e.body !== ticket.body) input.description = e.body;
    if (e.stateId) input.stateId = e.stateId;
    if (!Object.keys(input).length) return null;
    return gql(
      t,
      `mutation($id: String!, $input: IssueUpdateInput!) { issueUpdate(id: $id, input: $input) { success issue { ${LINEAR_FIELDS} } } }`,
      { id: ticket.id, input },
    );
  },
  comment: (t, ticket, body) =>
    gql(t, "mutation($input: CommentCreateInput!) { commentCreate(input: $input) { success } }", {
      input: { issueId: ticket.id, body },
    }),
  parse(_t, it) {
    const type = it.state?.type;
    const state = type === "completed" || type === "canceled" ? "closed" : "open";
    return {
      id: it.id,
      key: it.identifier,
      title: it.title ?? "",
      body: it.description ?? "",
      state,
      stateName: it.state?.name ?? "",
      column: it.state?.name ?? OPEN,
      labels: (it.labels?.nodes ?? []).map((l: Raw) => l.name),
      assignees: it.assignee ? [it.assignee.name] : [],
      author: it.creator?.name ?? "",
      url: it.url ?? "",
      createdAt: it.createdAt ?? "",
      updatedAt: it.updatedAt ?? "",
      closedAt: it.completedAt ?? null,
      dueDate: it.dueDate ?? null,
    };
  },
};

const PLATFORMS: Record<Target["platform"], Platform> = { gitlab, github, linear };

export interface LinearState {
  id: string;
  name: string;
  type: string;
  position: number;
}

/** Bind a view to a transport: async methods returning Tickets. */
export function issueClient(t: Target, run: Run) {
  const p = PLATFORMS[t.platform];
  let states: LinearState[] = [];
  const one = (text: string): Ticket | null => {
    const v = parseJson<Raw>(text);
    const it = t.platform === "linear" ? (v.data?.issue ?? v.data?.issueUpdate?.issue) : v;
    return it ? { ...p.parse(t, it), raw: it } : null;
  };
  const client = {
    hasNotes: !!p.discussions,
    async list(): Promise<Ticket[]> {
      const replies = await Promise.all(p.list(t).map(async (r) => parseJson<Raw>(await run(r))));
      if (t.platform === "linear") {
        const v = replies[0] ?? {};
        states = [...((v.data?.workflowStates?.nodes ?? []) as LinearState[])].sort((a, b) => a.position - b.position);
        return ((v.data?.issues?.nodes ?? []) as Raw[]).map((it) => ({ ...p.parse(t, it), raw: it }));
      }
      const seen = new Map<string, Ticket>();
      for (const v of replies)
        for (const it of Array.isArray(v) ? (v as Raw[]) : [])
          if (!it.pull_request) {
            const x = { ...p.parse(t, it), raw: it };
            seen.set(x.id, x);
          }
      return [...seen.values()].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    },
    /** Board columns in order: Linear's workflow states, else Open, the label columns, Closed. */
    columns(): string[] {
      return t.platform === "linear" ? states.map((s) => s.name) : [OPEN, ...columnsOf(t), CLOSED];
    },
    async get(id: string): Promise<Ticket | null> {
      return one(await run(p.get(t, id)));
    },
    /** Re-read first: if it changed since `ticket` was read, write nothing (BR-W06). */
    async save(ticket: Ticket, edit: Edit): Promise<Ticket> {
      const fresh = await client.get(ticket.id);
      if (fresh && ticket.updatedAt && fresh.updatedAt !== ticket.updatedAt) throw new ConflictError(fresh);
      const req = p.save(t, ticket, edit);
      if (!req) return ticket;
      return one(await run(req)) ?? (await client.get(ticket.id)) ?? ticket;
    },
    async move(ticket: Ticket, column: string): Promise<Ticket> {
      if (t.platform === "linear") {
        const st = states.find((s) => s.name === column);
        return st ? client.save(ticket, { stateId: st.id }) : ticket;
      }
      return client.save(ticket, moveEdit(t, ticket, column));
    },
    async comment(ticket: Ticket, body: string): Promise<void> {
      parseJson(await run(p.comment(t, ticket, body)));
    },
    async notes(ticket: Ticket): Promise<Thread[]> {
      return p.discussions ? parseDiscussions(parseJson(await run(p.discussions(t, ticket)))) : [];
    },
  };
  return client;
}

export type IssueClient = ReturnType<typeof issueClient>;

/** "repo#12: Title\nurl": the text "Add to chat" puts in the composer (never sent, BR-X04). */
export function chatDraft(x: { key: string; title: string; url: string }): string {
  const head = x.title ? `${x.key}: ${x.title}` : x.key;
  return x.url ? `${head}\n${x.url}` : head;
}
