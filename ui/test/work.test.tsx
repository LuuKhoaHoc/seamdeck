import type { Connection } from "@schema/Connection";
import type { View } from "@schema/View";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { App } from "../src/app/App";
import { HostProvider } from "../src/host/context";
import { CoreError, type HostPort, type LegacyWork } from "../src/host/port";
import { I18nProvider } from "../src/i18n";
import { Markdown } from "../src/kit/Markdown";
import { columnMeta } from "../src/work/board";
import { daysOf, spanOf } from "../src/work/gantt";
import { chatDraft } from "../src/work/issues";

// Fake data only: the repo is public, real trackers are checked by hand.
const conn: Connection = { id: "c1", name: "Example GitLab", platform: "gitlab", via: "cli", host: "gitlab.example.com", tokenEnv: "" };
const baseView = { connId: "c1", project: "acme/app", scope: "project", who: "all", members: "", columns: "Doing, Review", team: "", branch: "" } as const;
const issuesView: View = { ...baseView, id: "v1", name: "Board", kind: "issues" };
const mrsView: View = { ...baseView, id: "v2", name: "Merge requests", kind: "mrs" };
const groupView: View = { ...baseView, id: "v3", name: "Group board", kind: "issues", project: "acme", scope: "group" };

type Raw = Record<string, unknown>;

/** A fake core in front of a fake GitLab reached through `glab api` (work.cli). */
function fakeCore(opts: { write: boolean; views?: View[]; legacy?: LegacyWork }) {
  const issue = {
    iid: 1,
    project_id: 7,
    title: "Fix login",
    description: "Steps:\n- open\n- <script>alert(1)</script>",
    state: "opened",
    labels: ["Doing", "bug"],
    assignees: [{ username: "an" }],
    author: { username: "binh" },
    web_url: "https://gitlab.example.com/acme/app/-/issues/1",
    created_at: "2026-12-01T03:00:00Z",
    updated_at: "2026-12-05T03:00:00Z",
    closed_at: null,
    due_date: null,
    references: { full: "acme/app#1" },
  };
  const mr = {
    iid: 5,
    project_id: 7,
    title: "Add cache",
    description: "",
    state: "opened",
    author: { username: "binh" },
    reviewers: [],
    draft: false,
    has_conflicts: false,
    detailed_merge_status: "mergeable",
    source_branch: "feat/cache",
    target_branch: "main",
    sha: "aaaaaaaa11111111",
    labels: [],
    web_url: "https://gitlab.example.com/acme/app/-/merge_requests/5",
    created_at: "2026-12-01T03:00:00Z",
    updated_at: "2026-12-05T03:00:00Z",
    references: { full: "acme/app!5" },
    head_pipeline: null,
  };
  const groupIssue = { ...issue, iid: 36, project_id: 9, references: { full: "acme/inv#36" } };
  const writes: Array<{ method: string; path: string; fields: Record<string, string> }> = [];
  const calls: string[] = [];

  const gitlab = (args: string[]): unknown => {
    const i = args.indexOf("-X");
    const method = i >= 0 ? (args[i + 1] ?? "GET") : "GET";
    const path = args.find((a, j) => j > 0 && !a.startsWith("-") && args[j - 1] !== "-X" && args[j - 1] !== "--hostname" && args[j - 1] !== "-f") ?? "";
    const fields: Record<string, string> = {};
    args.forEach((a, j) => {
      if (args[j - 1] === "-f") {
        const [k, ...v] = a.split("=");
        fields[k ?? ""] = v.join("=");
      }
    });
    if (method !== "GET") writes.push({ method, path, fields });
    if (path.startsWith("groups/acme/issues")) return [groupIssue];
    if (path.startsWith("projects/acme%2Fapp/issues?")) return [issue];
    if (path === "projects/acme%2Fapp/issues/1") {
      if (method === "PUT") {
        if (fields.title) issue.title = fields.title;
        if (fields.labels != null) issue.labels = fields.labels.split(",").filter(Boolean);
        issue.updated_at = new Date().toISOString();
      }
      return issue;
    }
    if (path.endsWith("/discussions?per_page=100")) return [];
    if (path.startsWith("projects/acme%2Fapp/merge_requests?")) return [mr];
    if (path === "projects/7/merge_requests/5") return mr;
    if (path === "projects/7/merge_requests/5/approvals") return { approved_by: [], approvals_left: 0, user_has_approved: false, user_can_approve: true };
    if (path === "projects/7/merge_requests/5/merge") {
      // GitLab refuses a merge pinned to a sha that is no longer the head (AC-W04).
      if (fields.sha !== mr.sha) throw new CoreError(-32000, "Tracker", "glab: HTTP 409: SHA does not match HEAD of source branch");
      mr.state = "merged";
      return mr;
    }
    throw new CoreError(-32000, "Tracker", `no route ${method} ${path}`);
  };

  const host: HostPort = {
    id: "web",
    capabilities: { surfaces: ["page"], composer: "none" },
    async invoke<T>(method: string, params: Record<string, unknown> = {}): Promise<T> {
      calls.push(method);
      const r = ((): unknown => {
        switch (method) {
          case "ping":
            return { version: "1.0.0", seamdeck: "0.1.0", host: "web", transport: "web", features: ["work"], capabilities: { write: opts.write, insightDelete: false } };
          case "work.config.get":
            return { connections: [conn], views: opts.views ?? [issuesView, mrsView], active: null, hosts: {} };
          case "work.config.import":
            return { imported: true, connections: 1, views: 1, notes: [] };
          case "work.cli": {
            if (params.tool !== "glab") throw new CoreError(-32602, "InvalidParams", "tool");
            return { output: JSON.stringify(gitlab(params.args as string[])) };
          }
          default:
            throw new CoreError(-32601, "MethodNotFound", method);
        }
      })();
      return r as T;
    },
    openUrl: () => undefined,
    project: () => null,
    locale: () => "en",
    ...(opts.legacy ? { legacyWork: async () => opts.legacy ?? null } : {}),
  };
  return { host, issue, mr, writes, calls };
}

function renderApp(host: HostPort, hash: string) {
  window.location.hash = hash;
  return render(
    <HostProvider host={host}>
      <I18nProvider locale="en">
        <App />
      </I18nProvider>
    </HostProvider>,
  );
}

beforeEach(() => {
  window.location.hash = "";
});
afterEach(cleanup);

describe("timeline and board maths", () => {
  it("AC-W08: no due date, opened 01/12, closed 02/12 → a 3-day bar", () => {
    const s = spanOf({ createdAt: "2026-12-01T02:00:00", updatedAt: "2026-12-02T09:00:00", closedAt: "2026-12-02T09:00:00", dueDate: null });
    expect(daysOf(s)).toBe(3);
    expect(s.hasDue).toBe(false);
  });

  it("BR-W08: a due date anchors the end of the bar", () => {
    const s = spanOf({ createdAt: "2026-12-01T00:00:00", updatedAt: "2026-12-02T00:00:00", closedAt: null, dueDate: "2026-12-20" });
    expect(s.end.toISOString().slice(0, 10)).toBe("2026-12-20");
  });

  it("column names lose their STATUS prefix and pick a tone", () => {
    expect(columnMeta("STATUS - ON HOLD")).toEqual({ label: "On Hold", tone: "blocked" });
    expect(columnMeta("STATUS::Doing")).toEqual({ label: "Doing", tone: "active" });
    expect(columnMeta("Closed").tone).toBe("done");
  });

  it("BR-X04: the chat draft is text only", () => {
    expect(chatDraft({ key: "#1", title: "Fix login", url: "https://x.example/1" })).toBe("#1: Fix login\nhttps://x.example/1");
  });
});

describe("tracker markdown", () => {
  it("never injects HTML and keeps only http(s) links live", () => {
    const { container } = render(<Markdown text={"<script>alert(1)</script>\n\n[bad](javascript:alert(1)) [ok](https://example.com)"} onLink={() => undefined} />);
    expect(container.querySelector("script")).toBeNull();
    expect(container.textContent).toContain("<script>alert(1)</script>");
    const links = container.querySelectorAll("a");
    expect(links).toHaveLength(1);
    expect(links[0]?.getAttribute("href")).toBe("https://example.com");
  });
});

describe("Work view", () => {
  it("AC-W02: read-only shows the board but no move, edit, comment or merge control", async () => {
    const { host, writes } = fakeCore({ write: false });
    renderApp(host, "#/v/v1");
    const card = await screen.findByRole("button", { name: /Fix login/ });
    expect(card.getAttribute("draggable")).toBe("false");
    fireEvent.keyDown(card, { key: "ArrowRight", altKey: true });
    fireEvent.click(card);
    const drawer = await screen.findByRole("complementary", { name: "#1" });
    expect(within(drawer).queryByRole("button", { name: /Save/ })).toBeNull();
    expect(within(drawer).queryByRole("button", { name: /Close issue/ })).toBeNull();
    expect(within(drawer).queryByRole("textbox", { name: "Comment" })).toBeNull();
    expect(within(drawer).getByText(/Read-only here/)).toBeTruthy();
    expect(writes).toHaveLength(0);

    act(() => {
      window.location.hash = "#/v/v2";
    });
    fireEvent.click(await screen.findByRole("button", { name: /Add cache/ }));
    const mrDrawer = await screen.findByRole("complementary", { name: "app!5" });
    expect(within(mrDrawer).queryByRole("button", { name: /Merge/ })).toBeNull();
    expect(within(mrDrawer).queryByRole("button", { name: /Approve/ })).toBeNull();
  });

  it("moves a card with Alt+→ when the host may write", async () => {
    const { host, writes } = fakeCore({ write: true });
    renderApp(host, "#/v/v1");
    const card = await screen.findByRole("button", { name: /Fix login/ });
    fireEvent.keyDown(card, { key: "ArrowRight", altKey: true });
    await waitFor(() => expect(writes).toHaveLength(1));
    expect(writes[0]?.fields.labels).toBe("bug,Review");
    expect(await screen.findByText("#1 moved to Review")).toBeTruthy();
  });

  it("AC-W05: a ticket changed on the server is not overwritten; Load latest shows the new copy", async () => {
    const { host, issue, writes } = fakeCore({ write: true });
    renderApp(host, "#/v/v1?open=1");
    const drawer = await screen.findByRole("complementary", { name: "#1" });
    const title = within(drawer).getByRole("textbox", { name: "Name" });
    fireEvent.change(title, { target: { value: "Fix login on Safari" } });
    // someone else edits it meanwhile
    issue.title = "Fix login (server)";
    issue.updated_at = "2026-12-06T00:00:00Z";
    fireEvent.keyDown(window, { key: "s", ctrlKey: true });
    const load = await within(drawer).findByRole("button", { name: "Load latest" });
    expect(writes).toHaveLength(0);
    fireEvent.click(load);
    expect((within(drawer).getByRole("textbox", { name: "Name" }) as HTMLTextAreaElement).value).toBe("Fix login (server)");
  });

  it("AC-W04: merge sends the sha on screen; a newer push makes GitLab refuse and nothing merges", async () => {
    const { host, mr, writes } = fakeCore({ write: true });
    renderApp(host, "#/v/v2?open=7%3A5");
    const drawer = await screen.findByRole("complementary", { name: "app!5" });
    mr.sha = "bbbbbbbb22222222"; // pushed after the drawer opened
    fireEvent.click(within(drawer).getByRole("button", { name: /Merge/ }));
    const dialog = await screen.findByRole("dialog", { hidden: true });
    expect(within(dialog).getByText(/aaaaaaaa/)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: "Merge", hidden: true }));
    expect(await within(drawer).findByText(/New commits were pushed/)).toBeTruthy();
    expect(mr.state).toBe("opened");
    const merge = writes.find((w) => w.path.endsWith("/merge"));
    expect(merge?.fields).toEqual({ sha: "aaaaaaaa11111111" });
    expect(Object.keys(merge?.fields ?? {})).not.toContain("merge_when_pipeline_succeeds");
  });

  it("AC-W06: a GitLab group view prefixes each item with its repo", async () => {
    const { host } = fakeCore({ write: false, views: [groupView] });
    renderApp(host, "#/v/v3");
    expect(await screen.findByText("inv#36")).toBeTruthy();
  });

  it("AC-W07: a host with views saved before seamdeck imports them on first open", async () => {
    const legacy = { connections: [{ name: "Old", platform: "gitlab" }], views: [{ name: "Old board" }], active: null };
    const { host, calls } = fakeCore({ write: false, legacy });
    renderApp(host, "");
    await screen.findByRole("button", { name: /Fix login/ });
    expect(calls.indexOf("work.config.import")).toBeGreaterThanOrEqual(0);
    expect(calls.indexOf("work.config.import")).toBeLessThan(calls.indexOf("work.config.get"));
  });

  it("pipelines of a whole group ask for one project instead of loading", async () => {
    const pipes: View = { ...groupView, id: "v4", name: "Pipes", kind: "pipelines" };
    const { host, calls } = fakeCore({ write: false, views: [pipes] });
    renderApp(host, "#/v/v4");
    expect(await screen.findByText(/Pipelines need one project/)).toBeTruthy();
    expect(calls).not.toContain("work.cli");
  });
});
