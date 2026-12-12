/**
 * Emoji reactions on issues, merge/pull requests and their comments, wherever the tracker allows
 * them: GitLab award emoji (any name), GitHub reactions (its eight), Linear reactions (any emoji).
 * A "subject" is the tracker's own id of the thing reacted to; every subject of a drawer is read
 * in one GraphQL query, so reactions cost one request however many comments there are.
 */
import { origin, parseJson, type Req, type Run, type Target } from "./transport";

type Raw = Record<string, any>; // tracker JSON

export interface Reaction {
  /** The tracker's name: GitLab `thumbsup`, GitHub `THUMBS_UP`, Linear's emoji. */
  name: string;
  emoji: string;
  count: number;
  mine: boolean;
  /** Linear removes a reaction by its id. */
  mineId?: string;
}

export interface Choice {
  name: string;
  emoji: string;
}

export interface ReactionClient {
  /** What the picker offers. */
  palette: Choice[];
  /** Reactions per subject; a subject the tracker does not know is left out. */
  load(subjects: string[]): Promise<Map<string, Reaction[]>>;
  /** Add (`on`) or take back your reaction `name` on `subject`. */
  toggle(subject: string, name: string, on: boolean, current?: Reaction): Promise<void>;
}

/** GitHub's whole set, in its order. */
export const GITHUB_REACTIONS: Choice[] = [
  { name: "THUMBS_UP", emoji: "👍" },
  { name: "THUMBS_DOWN", emoji: "👎" },
  { name: "LAUGH", emoji: "😄" },
  { name: "HOORAY", emoji: "🎉" },
  { name: "CONFUSED", emoji: "😕" },
  { name: "HEART", emoji: "❤️" },
  { name: "ROCKET", emoji: "🚀" },
  { name: "EYES", emoji: "👀" },
];

/** GitLab award names (also what Linear is sent): the common ones, first the GitHub eight. */
export const NAMED_REACTIONS: Choice[] = [
  { name: "thumbsup", emoji: "👍" },
  { name: "thumbsdown", emoji: "👎" },
  { name: "smile", emoji: "😄" },
  { name: "tada", emoji: "🎉" },
  { name: "confused", emoji: "😕" },
  { name: "heart", emoji: "❤️" },
  { name: "rocket", emoji: "🚀" },
  { name: "eyes", emoji: "👀" },
  { name: "joy", emoji: "😂" },
  { name: "fire", emoji: "🔥" },
  { name: "white_check_mark", emoji: "✅" },
  { name: "x", emoji: "❌" },
  { name: "pray", emoji: "🙏" },
  { name: "clap", emoji: "👏" },
  { name: "100", emoji: "💯" },
  { name: "thinking", emoji: "🤔" },
  { name: "warning", emoji: "⚠️" },
  { name: "star", emoji: "⭐" },
  { name: "ok_hand", emoji: "👌" },
  { name: "raised_hands", emoji: "🙌" },
  { name: "muscle", emoji: "💪" },
  { name: "sob", emoji: "😭" },
  { name: "bug", emoji: "🐛" },
  { name: "hourglass", emoji: "⌛" },
];

const BY_NAME = new Map(NAMED_REACTIONS.map((c) => [c.name, c.emoji]));
const LINEAR_ALIASES: Record<string, string> = { "+1": "👍", "-1": "👎", thumbs_up: "👍", thumbs_down: "👎" };
/** Linear stores 👍/👎 as "+1"/"-1" whatever name they were added with: fold to the palette's. */
const LINEAR_CANON: Record<string, string> = { "+1": "thumbsup", "-1": "thumbsdown", thumbs_up: "thumbsup", thumbs_down: "thumbsdown" };

/** Ids are written into the query text, so each must look like what its tracker issues. */
const SAFE: Record<Target["platform"], RegExp> = {
  gitlab: /^gid:\/\/gitlab\/(Note|DiscussionNote|DiffNote|LegacyDiffNote|Issue|MergeRequest)\/\d+$/,
  github: /^[A-Za-z0-9_-]+={0,2}$/,
  linear: /^(issue|comment):[0-9a-fA-F-]{8,64}$/,
};
const SAFE_NAME = /^[\p{L}\p{N}_+\-\p{Extended_Pictographic}\u200d\ufe0f]{1,64}$/u;

export const safeSubject = (platform: Target["platform"], s: string | undefined): s is string => !!s && SAFE[platform].test(s);

/** The subject of an issue / merge request body. */
export function bodySubject(t: Target, kind: "issue" | "mr", raw: Raw | undefined, id: string): string | undefined {
  if (t.platform === "gitlab") return raw?.id != null ? `gid://gitlab/${kind === "issue" ? "Issue" : "MergeRequest"}/${raw.id}` : undefined;
  if (t.platform === "github") return raw?.node_id ?? undefined;
  return `issue:${id}`;
}

export function graphql(t: Target, query: string): Req {
  if (t.platform === "gitlab") {
    if (t.via === "cli") return { kind: "cli", tool: "glab", args: ["api", ...(t.host ? ["--hostname", t.host] : []), "graphql", "-f", `query=${query}`] };
    return { kind: "http", url: `${origin(t.host, "gitlab.com")}/api/graphql`, method: "POST", auth: "private-token", tokenEnv: t.tokenEnv, body: JSON.stringify({ query }) };
  }
  if (t.platform === "github") {
    if (t.via === "cli") return { kind: "cli", tool: "gh", args: ["api", "graphql", "-f", `query=${query}`] };
    return { kind: "http", url: `${origin(t.host, "api.github.com")}/graphql`, method: "POST", auth: "bearer", tokenEnv: t.tokenEnv, body: JSON.stringify({ query }) };
  }
  return { kind: "http", url: "https://api.linear.app/graphql", method: "POST", auth: "plain", tokenEnv: t.tokenEnv, body: JSON.stringify({ query }) };
}

const str = (s: string) => JSON.stringify(s);

/** Same-name reactions counted, yours marked, in first-seen order. */
function group(list: Array<{ name: string; emoji: string; mine: boolean; id?: string }>): Reaction[] {
  const out = new Map<string, Reaction>();
  for (const r of list) {
    const g = out.get(r.name) ?? { name: r.name, emoji: r.emoji, count: 0, mine: false };
    g.count += 1;
    if (r.mine) {
      g.mine = true;
      if (r.id) g.mineId = r.id;
    }
    out.set(r.name, g);
  }
  return [...out.values()];
}

function gitlab(t: Target, run: Run): ReactionClient {
  const awards = "awardEmoji { nodes { name emoji user { username } } }";
  return {
    palette: NAMED_REACTIONS,
    async load(subjects) {
      const ok = subjects.filter((s) => safeSubject("gitlab", s));
      const out = new Map<string, Reaction[]>();
      if (!ok.length) return out;
      const parts = ok.map((s, i) => {
        const [, type, n] = /\/(\w+)\/(\d+)$/.exec(s) ?? [];
        if (type === "Issue") return `s${i}: workItem(id: ${str(`gid://gitlab/WorkItem/${n}`)}) { widgets { ... on WorkItemWidgetAwardEmoji { ${awards} } } }`;
        if (type === "MergeRequest") return `s${i}: mergeRequest(id: ${str(s)}) { ${awards} }`;
        return `s${i}: note(id: ${str(`gid://gitlab/Note/${n}`)}) { ${awards} }`;
      });
      const v = parseJson<Raw>(await run(graphql(t, `query { me: currentUser { username } ${parts.join(" ")} }`)));
      const me = v.data?.me?.username ?? "";
      ok.forEach((s, i) => {
        const node = v.data?.[`s${i}`];
        if (!node) return;
        const nodes: Raw[] = node.awardEmoji?.nodes ?? (node.widgets ?? []).find((w: Raw) => w?.awardEmoji)?.awardEmoji?.nodes ?? [];
        out.set(s, group(nodes.map((a) => ({ name: a.name, emoji: a.emoji || BY_NAME.get(a.name) || `:${a.name}:`, mine: a.user?.username === me }))));
      });
      return out;
    },
    async toggle(subject, name, on) {
      if (!safeSubject("gitlab", subject) || !SAFE_NAME.test(name)) throw new Error(`cannot react to ${subject}`);
      const id = subject.replace(/\/(DiscussionNote|DiffNote|LegacyDiffNote)\//, "/Note/");
      const m = on ? "awardEmojiAdd" : "awardEmojiRemove";
      const v = parseJson<Raw>(await run(graphql(t, `mutation { ${m}(input: { awardableId: ${str(id)}, name: ${str(name)} }) { errors } }`)));
      const errors: string[] = v.data?.[m]?.errors ?? [];
      if (errors.length) throw new Error(errors.join("; "));
    },
  };
}

function github(t: Target, run: Run): ReactionClient {
  const emoji = new Map(GITHUB_REACTIONS.map((c) => [c.name, c.emoji]));
  return {
    palette: GITHUB_REACTIONS,
    async load(subjects) {
      const ok = subjects.filter((s) => safeSubject("github", s));
      const out = new Map<string, Reaction[]>();
      for (let i = 0; i < ok.length; i += 100) {
        const ids = ok.slice(i, i + 100);
        const q = `query { nodes(ids: [${ids.map(str).join(", ")}]) { ... on Reactable { id reactionGroups { content viewerHasReacted reactors { totalCount } } } } }`;
        // A deleted comment answers NOT_FOUND for its id; the others still come back.
        const v = JSON.parse(await run(graphql(t, q))) as Raw;
        for (const n of (v.data?.nodes ?? []) as Raw[])
          if (n?.id)
            out.set(
              n.id,
              (n.reactionGroups ?? [])
                .filter((g: Raw) => (g.reactors?.totalCount ?? 0) > 0)
                .map((g: Raw) => ({ name: g.content, emoji: emoji.get(g.content) ?? g.content, count: g.reactors.totalCount, mine: !!g.viewerHasReacted })),
            );
      }
      return out;
    },
    async toggle(subject, name, on) {
      if (!safeSubject("github", subject) || !emoji.has(name)) throw new Error(`GitHub has no reaction ${name}`);
      const m = on ? "addReaction" : "removeReaction";
      parseJson(await run(graphql(t, `mutation { ${m}(input: { subjectId: ${str(subject)}, content: ${name} }) { clientMutationId } }`)));
    },
  };
}

function linear(t: Target, run: Run): ReactionClient {
  const shown = (e: string) => BY_NAME.get(e) ?? LINEAR_ALIASES[e] ?? e;
  return {
    palette: NAMED_REACTIONS,
    async load(subjects) {
      const ok = subjects.filter((s) => safeSubject("linear", s));
      const out = new Map<string, Reaction[]>();
      if (!ok.length) return out;
      const parts = ok.map((s, i) => {
        const [kind, id] = s.split(":") as [string, string];
        return `s${i}: ${kind === "issue" ? "issue" : "comment"}(id: ${str(id)}) { reactions { id emoji user { id } } }`;
      });
      const v = parseJson<Raw>(await run(graphql(t, `query { viewer { id } ${parts.join(" ")} }`)));
      const me = v.data?.viewer?.id;
      ok.forEach((s, i) => {
        const node = v.data?.[`s${i}`];
        if (node)
          out.set(
            s,
            group(((node.reactions ?? []) as Raw[]).map((r) => ({ name: LINEAR_CANON[r.emoji] ?? r.emoji, emoji: shown(r.emoji), mine: r.user?.id === me, id: r.id }))),
          );
      });
      return out;
    },
    async toggle(subject, name, on, current) {
      if (!safeSubject("linear", subject) || !SAFE_NAME.test(name)) throw new Error(`cannot react to ${subject}`);
      if (!on) {
        if (!current?.mineId) throw new Error("reaction not found");
        parseJson(await run(graphql(t, `mutation { reactionDelete(id: ${str(current.mineId)}) { success } }`)));
        return;
      }
      const [kind, id] = subject.split(":") as [string, string];
      parseJson(await run(graphql(t, `mutation { reactionCreate(input: { emoji: ${str(name)}, ${kind === "issue" ? "issueId" : "commentId"}: ${str(id)} }) { success } }`)));
    },
  };
}

export function reactionClient(t: Target, run: Run): ReactionClient {
  return t.platform === "github" ? github(t, run) : t.platform === "linear" ? linear(t, run) : gitlab(t, run);
}
