import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { HostProvider } from "../src/host/context";
import type { HostPort } from "../src/host/port";
import { I18nProvider } from "../src/i18n";
import { ToastProvider } from "../src/kit/overlay";
import { issueClient } from "../src/work/issues";
import { type ReactionClient, bodySubject, reactionClient } from "../src/work/reactions";
import type { Req, Target } from "../src/work/transport";
import { projectOf } from "../src/work/upload";
import { Composer, Threads } from "../src/work/ui/drawer";
import { ReactCtx, ReactionBar, useReactions } from "../src/work/ui/reactions";

afterEach(cleanup);

// Fake data only: the repo is public.
const target = (p: Partial<Target> = {}): Target =>
  ({ platform: "gitlab", via: "cli", host: "git.example.com", tokenEnv: "", connName: "c", connId: "c1", project: "acme/app", scope: "project", kind: "issues", who: "all", members: "", columns: "", team: "", branch: "", ...p }) as Target;

/** A fake transport answering GraphQL by the query's text. */
function fake(answer: (query: string) => unknown) {
  const queries: string[] = [];
  const reqs: Req[] = [];
  const run = async (r: Req) => {
    reqs.push(r);
    const q = r.kind === "cli" ? (r.args.find((a) => a.startsWith("query="))?.slice(6) ?? "") : String(JSON.parse(r.body ?? "{}").query ?? "");
    queries.push(q);
    return JSON.stringify(answer(q));
  };
  return { run, queries, reqs };
}

describe("reactions: one read for every subject, writes per tracker", () => {
  it("GitLab: award emoji of the issue (work item) and its notes in one query; add and remove by name", async () => {
    const f = fake((q) =>
      q.startsWith("mutation")
        ? { data: { awardEmojiAdd: { errors: [] }, awardEmojiRemove: { errors: [] } } }
        : {
            data: {
              me: { username: "me" },
              s0: { widgets: [{}, { awardEmoji: { nodes: [{ name: "thumbsup", emoji: "👍", user: { username: "ana" } }, { name: "thumbsup", emoji: "👍", user: { username: "me" } }] } }] },
              s1: { awardEmoji: { nodes: [{ name: "muscle_tone1", emoji: "💪🏻", user: { username: "bao" } }] } },
            },
          },
    );
    const c = reactionClient(target(), f.run);
    const issue = bodySubject(target(), "issue", { id: 649 }, "402");
    expect(issue).toBe("gid://gitlab/Issue/649");
    const m = await c.load([issue!, "gid://gitlab/Note/7", "gid://gitlab/Note/7) { x } evil: note(id: 1"]);
    expect(f.queries).toHaveLength(1);
    expect(f.queries[0]).toContain('s0: workItem(id: "gid://gitlab/WorkItem/649")');
    expect(f.queries[0]).toContain('s1: note(id: "gid://gitlab/Note/7")');
    expect(f.queries[0]).not.toContain("evil");
    expect(m.get(issue!)).toEqual([{ name: "thumbsup", emoji: "👍", count: 2, mine: true }]);
    expect(m.get("gid://gitlab/Note/7")).toEqual([{ name: "muscle_tone1", emoji: "💪🏻", count: 1, mine: false }]);
    // A read is a query (core lets read-only hosts run it); glab gets the host.
    expect(f.reqs[0]).toEqual({ kind: "cli", tool: "glab", args: ["api", "--hostname", "git.example.com", "graphql", "-f", `query=${f.queries[0]}`] });

    await c.toggle("gid://gitlab/DiscussionNote/7", "tada", true);
    expect(f.queries.at(-1)).toBe('mutation { awardEmojiAdd(input: { awardableId: "gid://gitlab/Note/7", name: "tada" }) { errors } }');
    await c.toggle(issue!, "thumbsup", false);
    expect(f.queries.at(-1)).toContain("awardEmojiRemove");
    await expect(c.toggle(issue!, 'x" } ) { y', true)).rejects.toThrow();
  });

  it("GitHub: node ids in one nodes() query, only reactions someone gave; the eight contents only", async () => {
    const f = fake(() => ({
      data: {
        nodes: [
          {
            id: "I_1",
            reactionGroups: [
              { content: "THUMBS_UP", viewerHasReacted: true, reactors: { totalCount: 2 } },
              { content: "HEART", viewerHasReacted: false, reactors: { totalCount: 0 } },
            ],
          },
          null,
        ],
      },
    }));
    const c = reactionClient(target({ platform: "github", host: "" }), f.run);
    expect(c.palette.map((p) => p.name)).toEqual(["THUMBS_UP", "THUMBS_DOWN", "LAUGH", "HOORAY", "CONFUSED", "HEART", "ROCKET", "EYES"]);
    const m = await c.load(["I_1", "IC_gone"]);
    expect(f.queries[0]).toContain('nodes(ids: ["I_1", "IC_gone"])');
    expect(m.get("I_1")).toEqual([{ name: "THUMBS_UP", emoji: "👍", count: 2, mine: true }]);
    await c.toggle("IC_2", "ROCKET", true);
    expect(f.queries.at(-1)).toBe('mutation { addReaction(input: { subjectId: "IC_2", content: ROCKET }) { clientMutationId } }');
    await expect(c.toggle("IC_2", "fire", true)).rejects.toThrow(/no reaction fire/);
  });

  it("Linear: issue and comment reactions with the viewer; removing one uses its id", async () => {
    const id = "0b1c2d3e-0000-4000-8000-000000000001";
    const f = fake((q) =>
      q.startsWith("mutation")
        ? { data: { reactionCreate: { success: true }, reactionDelete: { success: true } } }
        : { data: { viewer: { id: "u1" }, s0: { reactions: [{ id: "r1", emoji: "+1", user: { id: "u1" } }, { id: "r2", emoji: "🔥", user: { id: "u2" } }] } } },
    );
    const t = target({ platform: "linear", via: "token", tokenEnv: "LINEAR_API_KEY", host: "" });
    const c = reactionClient(t, f.run);
    const m = await c.load([`comment:${id}`]);
    expect(f.reqs[0]).toMatchObject({ kind: "http", url: "https://api.linear.app/graphql", auth: "plain" });
    expect(m.get(`comment:${id}`)).toEqual([
      { name: "thumbsup", emoji: "👍", count: 1, mine: true, mineId: "r1" },
      { name: "🔥", emoji: "🔥", count: 1, mine: false },
    ]);
    await c.toggle(`comment:${id}`, "thumbsup", false, m.get(`comment:${id}`)?.[0]);
    expect(f.queries.at(-1)).toBe('mutation { reactionDelete(id: "r1") { success } }');
    await c.toggle(`issue:${id}`, "heart", true);
    expect(f.queries.at(-1)).toBe(`mutation { reactionCreate(input: { emoji: "heart", issueId: "${id}" }) { success } }`);
  });
});

describe("comments of GitHub and Linear issues are read too", () => {
  it("GitHub issue comments carry their node id; Linear replies sit under their comment", async () => {
    const gh = issueClient(target({ platform: "github", host: "" }), async () =>
      JSON.stringify([{ id: 5, node_id: "IC_5", user: { login: "ana" }, body: "hi", created_at: "2026-12-01T00:00:00Z" }]),
    );
    expect(gh.hasNotes).toBe(true);
    const [th] = await gh.notes({ id: "3" } as never);
    expect(th?.notes[0]).toMatchObject({ author: "ana", body: "hi", subject: "IC_5" });

    const ln = issueClient(target({ platform: "linear", via: "token", tokenEnv: "LINEAR_API_KEY" }), async () =>
      JSON.stringify({
        data: {
          issue: {
            comments: {
              nodes: [
                { id: "b", body: "reply", createdAt: "2026-12-02", parent: { id: "a" }, user: { name: "Bao", displayName: "bao" } },
                { id: "a", body: "first", createdAt: "2026-12-01", parent: null, user: { name: "Ana", displayName: "ana" } },
              ],
            },
          },
        },
      }),
    );
    const threads = await ln.notes({ id: "x" } as never);
    expect(threads.map((t) => t.notes.map((n) => [n.body, n.subject]))).toEqual([
      [
        ["first", "comment:a"],
        ["reply", "comment:b"],
      ],
    ]);
  });

  it("a GitLab comment's project: the view's, or the one a group view's id carries", () => {
    expect(projectOf(target(), "12")).toBe("acme/app");
    expect(projectOf(target({ scope: "group", project: "acme" }), "42:12")).toBe("42");
  });
});

function Harness(props: { client: ReactionClient; write: boolean }) {
  const r = useReactions(props.client, ["s1", "n1"], props.write);
  return (
    <ReactCtx.Provider value={r}>
      <ReactionBar subject="s1" />
      <Threads loading={false} threads={[{ id: "t", resolvable: false, resolved: false, file: null, notes: [{ id: "n", author: "ana", name: "", body: "note", createdAt: "", edited: false, subject: "n1" }] }]} />
    </ReactCtx.Provider>
  );
}

const host = { id: "web", capabilities: { surfaces: ["page"], composer: "none" }, invoke: async () => ({}), openUrl() {}, locale: () => "en" } as unknown as HostPort;
const wrap = (ui: React.ReactNode) =>
  render(
    <HostProvider host={host}>
      <I18nProvider locale="en">
        <ToastProvider closeLabel="Close">{ui}</ToastProvider>
      </I18nProvider>
    </HostProvider>,
  );

describe("reaction bar", () => {
  it("shows counts, toggles yours at once and keeps it once the tracker agrees", async () => {
    let state = { s1: [{ name: "thumbsup", emoji: "👍", count: 1, mine: false }], n1: [] as never[] };
    const toggle = vi.fn(async (_s: string, name: string, on: boolean) => {
      state = { ...state, s1: on ? [{ name, emoji: "👍", count: 2, mine: true }] : state.s1 };
    });
    const client: ReactionClient = {
      palette: [{ name: "thumbsup", emoji: "👍" }, { name: "tada", emoji: "🎉" }],
      load: async (subjects) => new Map(subjects.map((s) => [s, (state as unknown as Record<string, never[]>)[s] ?? []])),
      toggle,
    };
    wrap(<Harness client={client} write />);
    const chip = await screen.findByRole("button", { name: /👍\s*1/ });
    expect(chip.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(chip);
    expect((await screen.findByRole("button", { name: /👍\s*2/ })).getAttribute("aria-pressed")).toBe("true");
    expect(toggle).toHaveBeenCalledWith("s1", "thumbsup", true, expect.objectContaining({ count: 1 }));
    // Every comment gets its own bar with the picker.
    expect(screen.getAllByRole("button", { name: "Add reaction" })).toHaveLength(2);
    fireEvent.click(within(screen.getAllByRole("menu", { hidden: true })[1]!).getByRole("menuitem", { name: "tada", hidden: true }));
    await waitFor(() => expect(toggle).toHaveBeenLastCalledWith("n1", "tada", true, undefined));
  });

  it("read-only: reactions show, nothing can be clicked or added", async () => {
    const client: ReactionClient = { palette: [], load: async () => new Map([["s1", [{ name: "heart", emoji: "❤️", count: 3, mine: false }]]]), toggle: vi.fn() };
    wrap(<Harness client={client} write={false} />);
    expect(((await screen.findByRole("button", { name: /❤️\s*3/ })) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByRole("button", { name: "Add reaction" })).toBeNull();
  });

  it("a failed reaction rolls back and says why", async () => {
    const client: ReactionClient = {
      palette: [],
      load: async () => new Map([["s1", [{ name: "heart", emoji: "❤️", count: 1, mine: false }]]]),
      toggle: async () => {
        throw new Error("403 Forbidden");
      },
    };
    wrap(<Harness client={client} write />);
    fireEvent.click(await screen.findByRole("button", { name: /❤️\s*1/ }));
    expect(await screen.findByText(/Reaction not saved: 403 Forbidden/)).toBeTruthy();
    expect(screen.getByRole("button", { name: /❤️\s*1/ }).getAttribute("aria-pressed")).toBe("false");
  });
});

describe("comment box: emoji and images", () => {
  const png = () => new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], "shot.png", { type: "image/png" });

  it("a pasted image uploads, its Markdown replaces the placeholder; posting waits for it", async () => {
    let finish: (md: string) => void = () => undefined;
    const upload = vi.fn(() => new Promise<string>((r) => (finish = r)));
    const onPost = vi.fn(async () => undefined);
    wrap(<Composer onPost={onPost} upload={upload} />);
    const box = screen.getByRole("textbox", { name: "Comment" }) as HTMLTextAreaElement;
    fireEvent.change(box, { target: { value: "see " } });
    box.setSelectionRange(4, 4);
    fireEvent.paste(box, { clipboardData: { files: [png()], items: [] } });
    await waitFor(() => expect(box.value).toContain("![Uploading shot.png…]()"));
    const post = screen.getByRole("button", { name: /^Comment/ }) as HTMLButtonElement;
    expect(post.disabled).toBe(true);
    finish("![shot.png](/uploads/abc/shot.png)");
    await waitFor(() => expect(box.value).toBe("see ![shot.png](/uploads/abc/shot.png)\n"));
    expect(post.disabled).toBe(false);
    fireEvent.click(post);
    await waitFor(() => expect(onPost).toHaveBeenCalledWith("see ![shot.png](/uploads/abc/shot.png)"));
  });

  it("a failed upload leaves no placeholder; GitHub says why the image button is off", async () => {
    wrap(<Composer onPost={async () => undefined} upload={async () => Promise.reject(new Error("HTTP 413"))} />);
    const box = screen.getByRole("textbox", { name: "Comment" }) as HTMLTextAreaElement;
    fireEvent.drop(box, { dataTransfer: { files: [png()], items: [] } });
    expect(await screen.findByText(/Image not attached: HTTP 413/)).toBeTruthy();
    expect(box.value).toBe("");
    cleanup();
    wrap(<Composer onPost={async () => undefined} upload={null} noUpload="GitHub has no API for comment images: paste an image link instead." />);
    const btn = screen.getByRole("button", { name: /Attach image/ }) as HTMLButtonElement;
    expect(btn.disabled).toBe(true);
    expect(btn.title).toMatch(/GitHub has no API/);
  });

  it("an emoji goes in at the cursor", () => {
    wrap(<Composer onPost={async () => undefined} />);
    const box = screen.getByRole("textbox", { name: "Comment" }) as HTMLTextAreaElement;
    fireEvent.change(box, { target: { value: "ship it" } });
    box.setSelectionRange(4, 4);
    fireEvent.click(within(screen.getByRole("menu", { hidden: true })).getByRole("menuitem", { name: "rocket", hidden: true }));
    expect(box.value).toBe("ship🚀 it");
  });
});
