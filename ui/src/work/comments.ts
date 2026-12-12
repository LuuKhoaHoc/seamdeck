/**
 * Everything done to a comment once it exists: edit, delete, reply, resolve, copy its link. One
 * shape over the three trackers; who may edit is the tracker's rule (the author; GitLab also lets
 * maintainers, which the tracker enforces: the UI only offers edit/delete on your own comments).
 *
 * GitLab notes live under their item (`projects/:id/issues/:iid` or `merge_requests/:iid`);
 * GitHub has three kinds (issue comment, review, line comment) with their own endpoints; Linear
 * comments are GraphQL.
 */
import { type Note, type Thread, githubReq, gitlabReq } from "./issues";
import { graphql } from "./reactions";
import { type Req, type Run, type Target, parseJson } from "./transport";

type Raw = Record<string, any>; // tracker JSON

/** The issue or merge/pull request the comments belong to. */
export interface Item {
  kind: "issue" | "mr";
  /** As the adapters store it: GitLab "<pid>:<iid>" (MRs, group issues) or "<iid>"; GitHub number; Linear id. */
  id: string;
  /** The item's web URL (GitLab note links are built from it). */
  url: string;
}

export interface CommentOps {
  /** Who is signed in, as notes name their author (GitLab username, GitHub login, Linear id). */
  me(): Promise<string>;
  mine(n: Note, me: string): boolean;
  canEdit(n: Note): boolean;
  canDelete(n: Note): boolean;
  canReply(th: Thread): boolean;
  canResolve(th: Thread): boolean;
  edit(item: Item, th: Thread, n: Note, body: string): Promise<void>;
  remove(item: Item, th: Thread, n: Note): Promise<void>;
  reply(item: Item, th: Thread, body: string): Promise<void>;
  resolve(item: Item, th: Thread, resolved: boolean): Promise<void>;
  /** The comment's web link, or null when the tracker gives none. */
  link(item: Item, n: Note): string | null;
}

const enc = encodeURIComponent;
const ok = async (run: Run, r: Req) => void parseJson(await run(r));

function gitlab(t: Target, run: Run): CommentOps {
  /** `projects/<pid>/<issues|merge_requests>/<iid>`. */
  const itemPath = (item: Item) => {
    const [pid, iid] = item.id.includes(":") ? item.id.split(":") : [enc(t.project), item.id];
    return `projects/${pid}/${item.kind === "mr" ? "merge_requests" : "issues"}/${iid}`;
  };
  let me: Promise<string> | null = null;
  return {
    me: () => (me ??= run(gitlabReq(t, "GET", "user")).then((s) => String(parseJson<Raw>(s).username ?? ""))),
    mine: (n, who) => !!who && n.author === who,
    canEdit: () => true,
    canDelete: () => true,
    canReply: (th) => !!th.replyTo,
    canResolve: (th) => th.resolvable,
    edit: (item, _th, n, body) => ok(run, gitlabReq(t, "PUT", `${itemPath(item)}/notes/${n.id}`, { body })),
    // DELETE answers 204 with no body.
    remove: async (item, _th, n) => void (await run(gitlabReq(t, "DELETE", `${itemPath(item)}/notes/${n.id}`))),
    reply: (item, th, body) => ok(run, gitlabReq(t, "POST", `${itemPath(item)}/discussions/${th.replyTo}/notes`, { body })),
    resolve: (item, th, resolved) => ok(run, gitlabReq(t, "PUT", `${itemPath(item)}/discussions/${th.replyTo ?? th.id}`, { resolved })),
    link: (item, n) => (item.url ? `${item.url}#note_${n.id}` : null),
  };
}

function github(t: Target, run: Run): CommentOps {
  const repo = `repos/${t.project}`;
  let me: Promise<string> | null = null;
  return {
    me: () => (me ??= run(githubReq(t, "GET", "user")).then((s) => String(parseJson<Raw>(s).login ?? ""))),
    mine: (n, who) => !!who && n.author.toLowerCase() === who.toLowerCase(),
    canEdit: (n) => n.kind === "comment" || n.kind === "line" || n.kind === "review",
    // A submitted review cannot be deleted, only its line comments and conversation comments.
    canDelete: (n) => n.kind === "comment" || n.kind === "line",
    canReply: (th) => !!th.replyTo,
    canResolve: (th) => !!th.node,
    async edit(item, _th, n, body) {
      if (n.kind === "review") return ok(run, githubReq(t, "PUT", `${repo}/pulls/${item.id}/reviews/${n.id}`, { body }));
      return ok(run, githubReq(t, "PATCH", `${repo}/${n.kind === "line" ? "pulls" : "issues"}/comments/${n.id}`, { body }));
    },
    remove: async (_item, _th, n) => void (await run(githubReq(t, "DELETE", `${repo}/${n.kind === "line" ? "pulls" : "issues"}/comments/${n.id}`))),
    reply: (item, th, body) => ok(run, githubReq(t, "POST", `${repo}/pulls/${item.id}/comments/${th.replyTo}/replies`, { body })),
    async resolve(_item, th, resolved) {
      if (!th.node || !/^[\w-]+$/.test(th.node)) throw new Error("this thread cannot be resolved here");
      const m = resolved ? "resolveReviewThread" : "unresolveReviewThread";
      await ok(run, graphql(t, `mutation { ${m}(input: { threadId: ${JSON.stringify(th.node)} }) { thread { isResolved } } }`));
    },
    link: (_item, n) => n.url ?? null,
  };
}

function linear(t: Target, run: Run): CommentOps {
  const gql = (query: string, variables: Record<string, unknown>): Req => ({
    kind: "http",
    url: "https://api.linear.app/graphql",
    method: "POST",
    auth: "plain",
    tokenEnv: t.tokenEnv,
    body: JSON.stringify({ query, variables }),
  });
  let me: Promise<string> | null = null;
  return {
    me: () => (me ??= run(gql("{ viewer { id } }", {})).then((s) => String(parseJson<Raw>(s).data?.viewer?.id ?? ""))),
    mine: (n, who) => !!who && n.authorId === who,
    canEdit: () => true,
    canDelete: () => true,
    canReply: (th) => !!th.replyTo,
    canResolve: (th) => th.resolvable && !!th.replyTo,
    edit: (_item, _th, n, body) => ok(run, gql("mutation($id: String!, $input: CommentUpdateInput!) { commentUpdate(id: $id, input: $input) { success } }", { id: n.id, input: { body } })),
    remove: (_item, _th, n) => ok(run, gql("mutation($id: String!) { commentDelete(id: $id) { success } }", { id: n.id })),
    reply: (item, th, body) =>
      ok(run, gql("mutation($input: CommentCreateInput!) { commentCreate(input: $input) { success } }", { input: { issueId: item.id, parentId: th.replyTo, body } })),
    resolve: (_item, th, resolved) =>
      ok(run, gql(`mutation($id: String!) { ${resolved ? "commentResolve" : "commentUnresolve"}(id: $id) { success } }`, { id: th.replyTo })),
    link: (_item, n) => n.url ?? null,
  };
}

export function commentOps(t: Target, run: Run): CommentOps {
  return t.platform === "github" ? github(t, run) : t.platform === "linear" ? linear(t, run) : gitlab(t, run);
}
