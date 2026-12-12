import type { View } from "@schema/View";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { I18nProvider } from "../src/i18n";
import { type Option, PeopleField } from "../src/kit/Combobox";
import { people, places, resetSuggestions } from "../src/work/extra";
import { issueClient, linearFilter } from "../src/work/issues";
import { fitView } from "../src/work/platforms";
import type { Req, Target } from "../src/work/transport";

afterEach(cleanup);
beforeEach(resetSuggestions);

// Fake data only: the repo is public.
const view: View = { id: "v", connId: "c", name: "V", kind: "mrs", project: "acme", scope: "group", who: "review", members: "", columns: "", team: "", branch: "" };
const target = (p: Partial<Target>): Target => ({ platform: "gitlab", via: "token", host: "", tokenEnv: "TOK", connName: "c", ...view, kind: "issues", who: "all", ...p });

/** A fake tracker: records each request, answers by URL or CLI path. */
function fake(answer: (where: string) => unknown) {
  const seen: string[] = [];
  const run = async (r: Req) => {
    const where = r.kind === "cli" ? r.args.join(" ") : `${r.method} ${r.url} ${r.body ?? ""}`;
    seen.push(where);
    return JSON.stringify(answer(where));
  };
  return { run, seen };
}

describe("view choices follow the tracker", () => {
  it("a GitLab-only choice is reset when the view moves to GitHub or Linear", () => {
    expect(fitView(view, "github")).toMatchObject({ kind: "mrs", scope: "project", who: "review" });
    expect(fitView({ ...view, kind: "pipelines", who: "team" }, "github")).toMatchObject({ kind: "pipelines", scope: "project", who: "all" });
    expect(fitView(view, "linear")).toMatchObject({ kind: "issues", scope: "project", who: "all" });
    expect(fitView({ ...view, who: "team" }, "linear")).toMatchObject({ kind: "issues", who: "team" });
    expect(fitView({ ...view, kind: "pipelines" }, "gitlab")).toMatchObject({ kind: "pipelines", scope: "project", who: "all" });
    expect(fitView(view, "gitlab")).toBe(view);
  });

  it("GitHub mine/team search the repo; pull requests never show as issues", async () => {
    const issue = (n: number, pr = false) => ({ number: n, title: `#${n}`, state: "open", labels: [], assignees: [], user: { login: "u" }, html_url: "", created_at: "", updated_at: `2026-12-0${n}`, ...(pr ? { pull_request: {} } : {}) });
    const f = fake(() => ({ total_count: 2, items: [issue(1), issue(2, true)] }));
    const mine = await issueClient(target({ platform: "github", project: "acme/app", who: "mine" }), f.run).list();
    expect(mine.map((x) => x.key)).toEqual(["#1"]);
    expect(decodeURIComponent(f.seen[0] ?? "")).toContain("search/issues?q=repo:acme/app is:issue assignee:@me");

    await issueClient(target({ platform: "github", project: "acme/app", who: "team", members: "ana, @bao" }), f.run).list();
    expect(f.seen.slice(1).map((s) => decodeURIComponent(s).match(/assignee:([^&\s]+)/)?.[1])).toEqual(["ana", "bao"]);
  });

  it("Linear mine/team filter on the assignee", () => {
    const t = target({ platform: "linear", team: "ENG" });
    expect(linearFilter({ ...t, who: "all" })).toEqual({ team: { key: { eq: "ENG" } } });
    expect(linearFilter({ ...t, who: "mine" })).toMatchObject({ assignee: { isMe: { eq: true } } });
    expect(linearFilter({ ...t, who: "team", members: "Thảo, an" })).toMatchObject({ assignee: { displayName: { in: ["Thảo", "an"] } } });
  });
});

describe("suggestions come from the connected tracker", () => {
  it("GitLab: group members searched on the server, blocked users and bots left out", async () => {
    const f = fake(() => [
      { username: "ana", name: "Ana", state: "active" },
      { username: "old", name: "Old", state: "blocked" },
      { username: "ci", name: "CI", state: "active", bot: true },
    ]);
    const rows = await people(target({ project: "acme/team", scope: "group" }), f.run, "an");
    expect(rows).toEqual([{ value: "ana", label: "Ana" }]);
    expect(f.seen[0]).toContain("/api/v4/groups/acme%2Fteam/members/all?per_page=50&query=an");
    await people(target({ project: "acme/team", scope: "group" }), f.run, "an");
    expect(f.seen).toHaveLength(1);
  });

  it("GitLab: a hidden member list (403) falls back to the instance's users", async () => {
    const f = fake((w) => {
      if (w.includes("/members/all")) throw new Error("glab: 403 Forbidden (HTTP 403)");
      return [{ username: "quy", name: "Quy", state: "active" }];
    });
    const run = async (r: Req) => f.run(r);
    expect(await people(target({ project: "acme", scope: "group" }), run, "quy")).toEqual([{ value: "quy", label: "Quy" }]);
    expect(f.seen.at(-1)).toContain("/api/v4/users?active=true&per_page=50&search=quy");
    expect(await people(target({ project: "acme", scope: "group" }), run, "q")).toEqual([{ value: "quy", label: "Quy" }]);
    expect(f.seen.at(-1)).toContain("/api/v4/users?active=true&per_page=100");
    expect(f.seen.filter((w) => w.includes("/members/all"))).toHaveLength(1);
  });

  it("GitHub: assignable users of the repo, filtered here; Linear: members of the team", async () => {
    const gh = fake(() => [{ login: "ana" }, { login: "bao" }]);
    expect(await people(target({ platform: "github", project: "acme/app" }), gh.run, "BA")).toEqual([{ value: "bao", label: "" }]);
    expect(gh.seen[0]).toContain("repos/acme/app/assignees");

    const ln = fake(() => ({ data: { teams: { nodes: [{ members: { nodes: [{ displayName: "thao", name: "Thảo", active: true }, { displayName: "gone", name: "Gone", active: false }] } }] } } }));
    expect(await people(target({ platform: "linear", team: "ENG" }), ln.run)).toEqual([{ value: "thao", label: "Thảo" }]);
  });

  it("GitLab places search by name; nothing is asked without a place", async () => {
    const f = fake(() => [{ full_path: "acme/team", full_name: "Acme / Team", name: "Team" }]);
    const conn = { platform: "gitlab" as const, via: "token" as const, host: "", tokenEnv: "TOK" };
    expect(await places(conn, "group", f.run, "tea")).toEqual([{ value: "acme/team", label: "Team" }]);
    expect(f.seen[0]).toContain("groups?per_page=50&order_by=path&search=tea");
    expect(await people(target({ project: "" }), f.run)).toEqual([]);
    expect(f.seen).toHaveLength(1);
  });
});

describe("team members picker", () => {
  const MEMBERS: Option[] = [
    { value: "ana", label: "Ana Nguyen" },
    { value: "bao", label: "Bao Tran" },
  ];
  const load = async (q: string) => MEMBERS.filter((m) => m.value.includes(q.toLowerCase()) || m.label.toLowerCase().includes(q.toLowerCase()));

  function Harness(props: { initial: string; out: { value: string } }) {
    const [v, setV] = useState(props.initial);
    props.out.value = v;
    return (
      <I18nProvider locale="en">
        <PeopleField label="Team members" value={v} onChange={setV} load={load} loadKey="k" />
      </I18nProvider>
    );
  }

  it("suggests members, adds the picked one, and marks a name the tracker does not know", async () => {
    const out = { value: "" };
    render(<Harness initial="zed" out={out} />);
    expect(await screen.findByTitle(/zed was not found/)).toBeTruthy();

    const input = screen.getByRole("combobox", { name: "Team members" });
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "an" } });
    const option = await screen.findByRole("option", { name: /ana/ }, { timeout: 2000 });
    fireEvent.mouseDown(option);
    expect(out.value).toBe("zed, ana");
    await waitFor(() => expect(screen.getByText("Ana Nguyen")).toBeTruthy());

    fireEvent.change(input, { target: { value: "bao, " } });
    expect(out.value).toBe("zed, ana, bao");
    fireEvent.click(screen.getByRole("button", { name: "Remove zed" }));
    expect(out.value).toBe("ana, bao");
    fireEvent.keyDown(input, { key: "Backspace" });
    expect(out.value).toBe("ana");
  });
});
