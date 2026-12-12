import * as React from "react";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { HostProvider } from "../src/host/context";
import type { HostPort } from "../src/host/port";
import { I18nProvider } from "../src/i18n";
import { PeopleField } from "../src/kit/Combobox";
import { Markdown } from "../src/kit/Markdown";
import { ToastProvider } from "../src/kit/overlay";
import { type CommentOps, commentOps } from "../src/work/comments";
import { issueClient } from "../src/work/issues";
import { reactionClient } from "../src/work/reactions";
import type { Thread } from "../src/work/issues";
import { type Mr, MrConflict, reviewClient, undraft } from "../src/work/review";
import { taskItems, toggleTask } from "../src/work/tasks";
import type { Req, Target } from "../src/work/transport";
import { Threads } from "../src/work/ui/drawer";
import { CommentProvider } from "../src/work/ui/comments";

afterEach(cleanup);

// Fake data only: the repo is public.
const target = (p: Partial<Target> = {}): Target =>
  ({ platform: "gitlab", via: "cli", host: "git.example.com", tokenEnv: "", connName: "c", connId: "c1", project: "acme/app", scope: "project", kind: "mrs", who: "all", members: "", columns: "", team: "", branch: "", ...p }) as Target;

/** Records every request; answers by method + path. */
function fake(answer: (method: string, path: string, req: Req) => unknown) {
  const reqs: Array<{ method: string; path: string; fields: string[]; stdin?: unknown; req: Req }> = [];
  const run = async (r: Req) => {
    if (r.kind !== "cli") throw new Error("cli only");
    const a = r.args;
    const xi = a.indexOf("-X");
    // Like gh and glab: fields without -X mean POST.
    const method = xi >= 0 ? (a[xi + 1] ?? "GET") : a.includes("-f") ? "POST" : "GET";
    const path = a.find((x, i) => i > 0 && !x.startsWith("-") && a[i - 1] !== "-X" && a[i - 1] !== "--hostname" && a[i - 1] !== "-f" && a[i - 1] !== "--input") ?? "";
    const fields = a.filter((_, i) => a[i - 1] === "-f");
    reqs.push({ method, path, fields, stdin: r.stdin == null ? undefined : JSON.parse(r.stdin), req: r });
    return JSON.stringify(answer(method, path, r) ?? {});
  };
  return { run, reqs };
}

describe("task lists", () => {
  const src = "Plan\n- [ ] one\n  - [x] two\n```\n- [ ] in code\n```\n1. [ ] three\n> - [ ] quoted";
  it("finds tasks outside code, in lists, quotes and numbered lists", () => {
    expect(taskItems(src).map((x) => [x.text, x.checked])).toEqual([
      ["one", false],
      ["two", true],
      ["three", false],
      ["quoted", false],
    ]);
  });
  it("ticks only that line, and refuses when the line's text moved", () => {
    expect(toggleTask(src, 2, true, "three")).toBe(src.replace("1. [ ] three", "1. [x] three"));
    expect(toggleTask(src, 1, false)).toBe(src.replace("  - [x] two", "  - [ ] two"));
    expect(toggleTask(src, 2, true, "something else")).toBeNull();
    expect(toggleTask(src, 9, true)).toBeNull();
  });
  it("Markdown checkboxes report their index when ticking is on, stay read-only otherwise", () => {
    const onTask = vi.fn();
    const { container, rerender } = render(<Markdown text={"- [ ] a\n- [x] b"} onLink={() => undefined} onTask={onTask} taskCount={2} />);
    const boxes = container.querySelectorAll<HTMLInputElement>("input[type=checkbox]");
    expect(boxes).toHaveLength(2);
    fireEvent.click(boxes[1]!);
    expect(onTask).toHaveBeenCalledWith(1, false);
    // The source and the rendered list disagree: nothing is clickable.
    rerender(<Markdown text={"- [ ] a\n- [x] b"} onLink={() => undefined} onTask={onTask} taskCount={3} />);
    expect([...container.querySelectorAll<HTMLInputElement>("input[type=checkbox]")].every((b) => b.disabled)).toBe(true);
  });
});

const mr = (p: Partial<Mr> = {}): Mr =>
  ({
    id: "7:12",
    key: "!12",
    title: "Draft: Fix login",
    body: "",
    state: "opened",
    author: "ana",
    reviewers: ["bao"],
    draft: true,
    conflicts: false,
    status: "mergeable",
    tone: "ok",
    source: "fix",
    target: "main",
    sha: "abc",
    labels: [],
    url: "https://git.example.com/acme/app/-/merge_requests/12",
    createdAt: "",
    updatedAt: "u1",
    pipeline: null,
    raw: { id: 99, iid: 12, project_id: 7, references: { full: "acme/app!12" }, reviewers: [{ id: 2, username: "bao" }], diff_refs: { base_sha: "b", start_sha: "s", head_sha: "abc" } },
    ...p,
  }) as Mr;

const glMr = (over: Record<string, unknown> = {}) => ({ id: 99, iid: 12, project_id: 7, title: "Draft: Fix login", draft: true, updated_at: "u1", sha: "abc", references: { full: "acme/app!12" }, ...over });

describe("merge request edit and review: GitLab", () => {
  it("re-reads, sends one JSON body, resolves people to ids once; draft lives in the title", async () => {
    const f = fake((m, p) => (p === "users?username=cuong" ? [{ id: 5 }] : m === "PUT" ? glMr({ title: "Fix login now", draft: false, updated_at: "u2" }) : glMr()));
    const c = reviewClient(target(), f.run);
    const saved = await c.update(mr(), { title: "Fix login now", draft: false, reviewers: ["bao", "cuong"], labels: ["bug", "ui"] });
    const put = f.reqs.find((r) => r.method === "PUT")!;
    expect(put.path).toBe("projects/7/merge_requests/12");
    expect(put.req).toMatchObject({ args: expect.arrayContaining(["--input", "-"]) });
    expect(put.stdin).toEqual({ title: "Fix login now", labels: "bug,ui", reviewer_ids: [2, 5] });
    expect(saved.title).toBe("Fix login now");
    await c.update(mr(), { draft: true, title: "x" });
    expect(f.reqs.filter((r) => r.method === "PUT").at(-1)?.stdin).toEqual({ title: "Draft: x" });
    expect(undraft("[Draft] y")).toBe("y");
  });

  it("a newer server copy stops the edit", async () => {
    const f = fake(() => glMr({ updated_at: "u9" }));
    await expect(reviewClient(target(), f.run).update(mr(), { title: "x" })).rejects.toBeInstanceOf(MrConflict);
    expect(f.reqs.some((r) => r.method === "PUT")).toBe(false);
  });

  it("a line comment carries the diff position of the HEAD shown; request changes uses GraphQL", async () => {
    const f = fake((m, p) => (p === "graphql" ? { data: { mergeRequestRequestChanges: { errors: [] } } } : {}));
    const c = reviewClient(target(), f.run);
    await c.lineComment(mr(), { path: "src/a.ts", newLine: 4, oldLine: 3 }, "why?");
    expect(f.reqs[0]).toMatchObject({ method: "POST", path: "projects/7/merge_requests/12/discussions" });
    expect(f.reqs[0]?.stdin).toEqual({
      body: "why?",
      position: { position_type: "text", base_sha: "b", start_sha: "s", head_sha: "abc", old_path: "src/a.ts", new_path: "src/a.ts", new_line: 4, old_line: 3 },
    });
    await expect(c.lineComment(mr({ sha: "new" }), { path: "a", newLine: 1 }, "x")).rejects.toThrow(/new commits/);
    await c.submitReview(mr(), "changes", "please fix");
    expect(f.reqs.find((r) => r.path === "graphql")?.fields[0]).toBe('query=mutation { mergeRequestRequestChanges(input: { projectPath: "acme/app", iid: "12" }) { errors } }');
    expect(f.reqs.at(-1)).toMatchObject({ method: "POST", path: "projects/7/merge_requests/12/notes", fields: ["body=please fix"] });
    await c.submitReview(mr(), "approve", "");
    expect(f.reqs.at(-1)).toMatchObject({ method: "POST", path: "projects/7/merge_requests/12/approve", fields: ["sha=abc"] });
  });
});

describe("pull request edit and review: GitHub", () => {
  const gh = target({ platform: "github", host: "", project: "acme/app" });
  const pr = (over: Record<string, unknown> = {}) => ({ number: 3, node_id: "PR_x", title: "T", draft: false, updated_at: "u1", head: { sha: "abc", ref: "f" }, base: { ref: "main" }, assignees: [{ login: "ana" }], requested_reviewers: [{ login: "bao" }], labels: [], user: { login: "ana" }, ...over });
  it("patches fields, sets labels, adds and removes people by diff, flips draft through GraphQL", async () => {
    const f = fake((m, p) => (p === "graphql" ? { data: {} } : m === "GET" ? pr() : {}));
    const c = reviewClient(gh, f.run);
    await c.update(mr({ id: "3", updatedAt: "u1", draft: false }), { title: "T2", labels: ["bug"], assignees: ["cuong"], reviewers: [], draft: true, target: "dev" });
    const w = f.reqs.filter((r) => r.method !== "GET");
    expect(w.map((r) => [r.method, r.path, r.stdin ?? r.fields])).toEqual([
      ["PATCH", "repos/acme/app/pulls/3", { title: "T2", base: "dev" }],
      ["PUT", "repos/acme/app/issues/3/labels", { labels: ["bug"] }],
      ["POST", "repos/acme/app/issues/3/assignees", { assignees: ["cuong"] }],
      ["DELETE", "repos/acme/app/issues/3/assignees", { assignees: ["ana"] }],
      ["DELETE", "repos/acme/app/pulls/3/requested_reviewers", { reviewers: ["bao"] }],
      ["POST", "graphql", ['query=mutation { convertPullRequestToDraft(input: { pullRequestId: "PR_x" }) { pullRequest { isDraft } } }']],
    ]);
  });
  it("line comment on the old side is LEFT; a review is one request with the shown commit; a moved HEAD is refused", async () => {
    let head = "abc";
    const f = fake((m) => (m === "GET" ? { head: { sha: head } } : {}));
    const c = reviewClient(gh, f.run);
    await c.lineComment(mr({ id: "3", sha: "abc" }), { path: "a.ts", oldLine: 9 }, "gone?");
    const posts = () => f.reqs.filter((r) => r.method === "POST");
    expect(posts()[0]?.stdin).toEqual({ body: "gone?", commit_id: "abc", path: "a.ts", line: 9, side: "LEFT" });
    await c.submitReview(mr({ id: "3", sha: "abc" }), "changes", "see notes");
    expect(posts()[1]).toMatchObject({ path: "repos/acme/app/pulls/3/reviews", stdin: { event: "REQUEST_CHANGES", commit_id: "abc", body: "see notes" } });
    head = "def";
    await expect(c.submitReview(mr({ id: "3", sha: "abc" }), "approve", "")).rejects.toThrow(/new commits/);
    await expect(c.lineComment(mr({ id: "3", sha: "abc" }), { path: "a", newLine: 1 }, "x")).rejects.toThrow(/new commits/);
    expect(posts()).toHaveLength(2);
  });
});

describe("comment actions per tracker", () => {
  const th = (p: Partial<Thread> = {}): Thread => ({ id: "d1", notes: [], resolvable: true, resolved: false, file: null, replyTo: "d1", ...p });
  const note = { id: "55", author: "me", name: "", body: "hi", createdAt: "", edited: false };
  it("GitLab: notes under their item, replies into the discussion, links by #note_", async () => {
    const f = fake((_m, p) => (p === "user" ? { username: "me" } : {}));
    const c = commentOps(target({ kind: "issues" }), f.run);
    const item = { kind: "mr" as const, id: "7:12", url: "https://git.example.com/acme/app/-/merge_requests/12" };
    expect(await c.me()).toBe("me");
    await c.edit(item, th(), note, "hello");
    await c.reply(item, th(), "ok");
    await c.resolve(item, th(), true);
    await c.remove({ kind: "issue", id: "4", url: "" }, th(), note);
    expect(f.reqs.slice(1).map((r) => [r.method, r.path, r.fields])).toEqual([
      ["PUT", "projects/7/merge_requests/12/notes/55", ["body=hello"]],
      ["POST", "projects/7/merge_requests/12/discussions/d1/notes", ["body=ok"]],
      ["PUT", "projects/7/merge_requests/12/discussions/d1", ["resolved=true"]],
      ["DELETE", "projects/acme%2Fapp/issues/4/notes/55", []],
    ]);
    expect(c.link(item, note)).toBe("https://git.example.com/acme/app/-/merge_requests/12#note_55");
  });
  it("GitHub: the endpoint follows the comment kind; reviews edit but never delete", async () => {
    const f = fake(() => ({}));
    const c = commentOps(target({ platform: "github", host: "", project: "acme/app" }), f.run);
    const item = { kind: "mr" as const, id: "3", url: "" };
    await c.edit(item, th(), { ...note, kind: "line" }, "a");
    await c.edit(item, th(), { ...note, kind: "review" }, "b");
    await c.edit(item, th(), { ...note, kind: "comment" }, "c");
    await c.reply(item, th({ replyTo: "77" }), "d");
    await c.resolve(item, th({ node: "PRRT_1" }), true);
    expect(f.reqs.map((r) => [r.method, r.path])).toEqual([
      ["PATCH", "repos/acme/app/pulls/comments/55"],
      ["PUT", "repos/acme/app/pulls/3/reviews/55"],
      ["PATCH", "repos/acme/app/issues/comments/55"],
      ["POST", "repos/acme/app/pulls/3/comments/77/replies"],
      ["POST", "graphql"],
    ]);
    expect(c.canDelete({ ...note, kind: "review" })).toBe(false);
    expect(c.canResolve(th())).toBe(false);
    expect(c.link(item, { ...note, url: "https://github.com/acme/app/pull/3#discussion_r55" })).toBe("https://github.com/acme/app/pull/3#discussion_r55");
  });
});

const host = { id: "web", capabilities: { surfaces: ["page"], composer: "none" }, invoke: async () => ({}), openUrl() {}, locale: () => "en" } as unknown as HostPort;
const wrap = (ui: React.ReactNode) =>
  render(
    <HostProvider host={host}>
      <I18nProvider locale="en">
        <ToastProvider closeLabel="Close">{ui}</ToastProvider>
      </I18nProvider>
    </HostProvider>,
  );

function opsFake(): CommentOps & { calls: unknown[][] } {
  const calls: unknown[][] = [];
  const rec =
    (name: string) =>
    async (...a: unknown[]) => {
      calls.push([name, a.at(-1)]);
    };
  return {
    calls,
    me: async () => "me",
    mine: (n, who) => n.author === who,
    canEdit: () => true,
    canDelete: () => true,
    canReply: (th) => !!th.replyTo,
    canResolve: (th) => th.resolvable,
    edit: rec("edit") as CommentOps["edit"],
    remove: rec("remove") as CommentOps["remove"],
    reply: rec("reply") as CommentOps["reply"],
    resolve: rec("resolve") as CommentOps["resolve"],
    link: (_i, n) => `https://x/#note_${n.id}`,
  };
}

describe("comment actions in the drawer", () => {
  const threads: Thread[] = [
    {
      id: "d1",
      replyTo: "d1",
      resolvable: true,
      resolved: false,
      file: null,
      notes: [
        { id: "1", author: "me", name: "", body: "- [ ] check", createdAt: "", edited: false },
        { id: "2", author: "ana", name: "", body: "theirs", createdAt: "", edited: false },
      ],
    },
  ];
  it("edit/delete only on your own notes; copy link on every note; ticking your task edits the note", async () => {
    const ops = opsFake();
    const reload = vi.fn();
    const write = vi.fn(async () => undefined);
    Object.assign(navigator, { clipboard: { writeText: write } });
    wrap(
      <CommentProvider value={{ ops, item: { kind: "issue", id: "4", url: "" }, me: "me", write: true, reload }}>
        <Threads threads={threads} loading={false} />
      </CommentProvider>,
    );
    const notes = document.querySelectorAll(".sd-note");
    expect(within(notes[0] as HTMLElement).queryByRole("button", { name: "Edit" })).toBeTruthy();
    expect(within(notes[1] as HTMLElement).queryByRole("button", { name: "Edit" })).toBeNull();
    expect(within(notes[1] as HTMLElement).queryByRole("button", { name: "Delete" })).toBeNull();
    fireEvent.click(within(notes[1] as HTMLElement).getByRole("button", { name: "Copy link" }));
    await waitFor(() => expect(write).toHaveBeenCalledWith("https://x/#note_2"));

    fireEvent.click((notes[0] as HTMLElement).querySelector("input[type=checkbox]")!);
    await waitFor(() => expect(ops.calls[0]).toEqual(["edit", "- [x] check"]));
    expect(reload).toHaveBeenCalled();

    fireEvent.click(within(notes[0] as HTMLElement).getByRole("button", { name: "Edit" }));
    const box = screen.getByRole("textbox", { name: "Edit" }) as HTMLTextAreaElement;
    expect(box.value).toBe("- [ ] check");
    fireEvent.change(box, { target: { value: "fixed" } });
    fireEvent.click(screen.getByRole("button", { name: /^Save/ }));
    await waitFor(() => expect(ops.calls.at(-1)).toEqual(["edit", "fixed"]));
  });

  it("reply and resolve under the thread; read-only hosts get neither", async () => {
    const ops = opsFake();
    wrap(
      <CommentProvider value={{ ops, item: { kind: "mr", id: "7:1", url: "" }, me: "me", write: true, reload: () => undefined }}>
        <Threads threads={threads} loading={false} />
      </CommentProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Resolve thread" }));
    await waitFor(() => expect(ops.calls[0]?.[0]).toBe("resolve"));
    fireEvent.click(screen.getByRole("button", { name: "Reply" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Reply" }), { target: { value: "on it" } });
    fireEvent.click(screen.getAllByRole("button", { name: /^Reply/ }).at(-1)!);
    await waitFor(() => expect(ops.calls.at(-1)).toEqual(["reply", "on it"]));
    cleanup();
    wrap(
      <CommentProvider value={{ ops, item: { kind: "mr", id: "7:1", url: "" }, me: "me", write: false, reload: () => undefined }}>
        <Threads threads={threads} loading={false} />
      </CommentProvider>,
    );
    expect(screen.queryByRole("button", { name: "Reply" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();
    expect(screen.getAllByRole("button", { name: "Copy link" })).toHaveLength(2);
  });
});

describe("Linear writes", () => {
  const lin = target({ platform: "linear", via: "token", host: "", tokenEnv: "LINEAR_API_KEY", project: "", kind: "issues", team: "D" });
  const httpFake = (answer: (q: string, vars: Record<string, unknown>) => unknown) => {
    const sent: Array<{ query: string; variables: Record<string, unknown> }> = [];
    const run = async (r: Req) => {
      if (r.kind !== "http") throw new Error("http only");
      const b = JSON.parse(r.body ?? "{}");
      sent.push(b);
      return JSON.stringify(answer(b.query, b.variables ?? {}) ?? { data: {} });
    };
    return { run, sent };
  };
  const issue = { id: "u-1", identifier: "D-1", title: "T", description: "", updatedAt: "u1", state: { name: "Todo", type: "unstarted" }, labels: { nodes: [] } };
  it("labels are written by id: the team's label wins over a workspace one of the same name", async () => {
    const f = httpFake((q) =>
      q.includes("issueLabels")
        ? { data: { issueLabels: { nodes: [{ id: "ws-bug", name: "Bug", team: null }, { id: "d-bug", name: "Bug", team: { key: "D" } }, { id: "ws-feat", name: "Feature", team: null }] } } }
        : q.includes("issueUpdate")
          ? { data: { issueUpdate: { issue } } }
          : { data: { issue } },
    );
    await issueClient(lin, f.run).save({ id: "u-1", labels: [], updatedAt: "u1" } as never, { labels: ["Bug", "Feature"] });
    expect(f.sent.find((x) => x.query.includes("issueUpdate"))?.variables).toEqual({ id: "u-1", input: { labelIds: ["d-bug", "ws-feat"] } });
    await expect(issueClient(lin, f.run).save({ id: "u-1", labels: [], updatedAt: "u1" } as never, { labels: ["Nope"] })).rejects.toThrow(/no Linear label/);
  });
  it("threads resolve by their root comment; 👍 stored as +1 folds to the palette's name", async () => {
    const f = httpFake((q) => (q.includes("reactions") ? { data: { viewer: { id: "me" }, s0: { reactions: [{ id: "r1", emoji: "+1", user: { id: "me" } }] } } } : { data: { x: { success: true } } }));
    const ops = commentOps(lin, f.run);
    const th: Thread = { id: "c1", replyTo: "c1", resolvable: true, resolved: false, file: null, notes: [] };
    expect(ops.canResolve(th)).toBe(true);
    await ops.resolve({ kind: "issue", id: "u-1", url: "" }, th, true);
    await ops.resolve({ kind: "issue", id: "u-1", url: "" }, { ...th, resolved: true }, false);
    expect(f.sent.map((x) => x.query.match(/comment(Un)?[Rr]esolve/)?.[0])).toEqual(["commentResolve", "commentUnresolve"]);
    expect(f.sent[0]?.variables).toEqual({ id: "c1" });
    const m = await reactionClient(lin, f.run).load(["issue:0123abcd-0000-0000-0000-000000000000"]);
    expect([...m.values()][0]?.[0]).toMatchObject({ name: "thumbsup", emoji: "👍", mine: true });
  });
});

describe("picking a person (Chromium's scrollIntoView returns a Promise)", () => {
  it("closes the menu without crashing the page", async () => {
    const orig = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = () => Promise.resolve() as never;
    const onError = vi.fn();
    window.addEventListener("error", onError);
    try {
      const onChange = vi.fn();
      const Field = () => {
        const [v, setV] = React.useState("");
        return (
          <PeopleField
            label="Assignees"
            value={v}
            onChange={(x) => {
              onChange(x);
              setV(x);
            }}
            load={async () => [{ value: "ana", label: "Ana" }]}
            loadKey="k"
          />
        );
      };
      wrap(<Field />);
      const box = screen.getByRole("combobox", { name: "Assignees" });
      fireEvent.focus(box);
      fireEvent.change(box, { target: { value: "an" } });
      const opt = await screen.findByRole("option", { name: /ana/ });
      // Pick and a blur in the same tick, before React re-renders (as in the Codex drawer):
      // the typed "an" must not be written over "ana".
      act(() => {
        opt.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
        box.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
      });
      await waitFor(() => expect(screen.queryByRole("option")).toBeNull());
      expect(onChange).not.toHaveBeenCalledWith(expect.stringMatching(/(^|, )an($|,)/));
      expect(onChange).toHaveBeenLastCalledWith(expect.stringContaining("ana"));
      expect(screen.getByRole("combobox", { name: "Assignees" })).toBeTruthy();
      expect(onError).not.toHaveBeenCalled();
    } finally {
      Element.prototype.scrollIntoView = orig;
      window.removeEventListener("error", onError);
    }
  });
});
