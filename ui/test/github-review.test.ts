import { describe, expect, it } from "vitest";
import { isStaleSha } from "../src/work/review";
import { ghMergeStatus, ghStatus, githubReview, parseGhThreads, rollup } from "../src/work/reviewGithub";
import type { Req, Target } from "../src/work/transport";

// Fake data only: the repo is public.
const target = (p: Partial<Target> = {}): Target =>
  ({ platform: "github", via: "cli", host: "", tokenEnv: "", connName: "gh", project: "acme/app", scope: "project", kind: "mrs", who: "all", members: "", columns: "", team: "", branch: "", ...p }) as Target;

const pr = (n: number, p: Record<string, unknown> = {}) => ({
  number: n,
  title: `PR ${n}`,
  body: "",
  state: "open",
  draft: false,
  user: { login: "ana" },
  requested_reviewers: [],
  labels: [{ name: "bug" }],
  head: { ref: `feat/${n}`, sha: `sha${n}` },
  base: { ref: "main" },
  html_url: `https://github.com/acme/app/pull/${n}`,
  created_at: "2026-12-01T00:00:00Z",
  updated_at: `2026-12-0${n}T00:00:00Z`,
  ...p,
});

/** A fake `gh api`: answers by path, records method, path and -f fields. */
function fakeGh(routes: Record<string, unknown | ((path: string) => unknown)>) {
  const calls: Array<{ method: string; path: string; fields: Record<string, string> }> = [];
  const run = async (r: Req) => {
    if (r.kind !== "cli") throw new Error("expected gh");
    const a = r.args;
    const xi = a.indexOf("-X");
    const method = xi >= 0 ? (a[xi + 1] ?? "GET") : "GET";
    const path = a.find((x, i) => i > 0 && !x.startsWith("-") && a[i - 1] !== "-X" && a[i - 1] !== "-f") ?? "";
    const fields: Record<string, string> = {};
    a.forEach((x, i) => {
      if (a[i - 1] === "-f") {
        const [k, ...v] = x.split("=");
        fields[k ?? ""] = v.join("=");
      }
    });
    calls.push({ method, path, fields });
    const key = Object.keys(routes).find((k) => path.startsWith(k));
    if (!key) throw new Error(`no route for ${method} ${path}`);
    const v = routes[key];
    return JSON.stringify(typeof v === "function" ? v(path) : v);
  };
  return { run, calls };
}

describe("GitHub statuses map onto the shared ones", () => {
  it("runs, jobs and merge state", () => {
    expect(ghStatus("completed", "success")).toBe("success");
    expect(ghStatus("completed", "timed_out")).toBe("failed");
    expect(ghStatus("completed", "cancelled")).toBe("canceled");
    expect(ghStatus("in_progress", null)).toBe("running");
    expect(ghStatus("queued", null)).toBe("pending");
    expect(rollup(["success", "failed", "skipped"])).toBe("failed");
    expect(rollup(["success", "running"])).toBe("running");
    expect(rollup(["skipped", "success"])).toBe("success");
    expect(ghMergeStatus(pr(1, { mergeable_state: "clean" }))).toBe("mergeable");
    expect(ghMergeStatus(pr(1, { mergeable_state: "dirty" }))).toBe("conflict");
    expect(ghMergeStatus(pr(1, { draft: true, mergeable_state: "clean" }))).toBe("draft_status");
    expect(ghMergeStatus(pr(1, { merged_at: "2026-12-02" }))).toBe("merged");
    expect(ghMergeStatus(pr(1))).toBe("unchecked");
    expect(isStaleSha(new Error("gh: Head branch was modified. Review and try the merge again. (HTTP 409)"))).toBe(true);
  });
});

describe("GitHub pull requests", () => {
  const list = [pr(1, { user: { login: "ana" }, requested_reviewers: [{ login: "me" }] }), pr(2, { user: { login: "Me" } }), pr(3, { user: { login: "bao" } })];

  it("lists open pull requests; mine, review and team filter on the author or requested reviewer", async () => {
    const f = fakeGh({ "repos/acme/app/pulls?": list, user: { login: "me" } });
    expect((await githubReview(target(), f.run).mrs()).map((m) => m.key)).toEqual(["#1", "#2", "#3"]);
    expect((await githubReview(target({ who: "mine" }), f.run).mrs()).map((m) => m.key)).toEqual(["#2"]);
    expect((await githubReview(target({ who: "review" }), f.run).mrs()).map((m) => m.key)).toEqual(["#1"]);
    expect((await githubReview(target({ who: "team", members: "bao, ana" }), f.run).mrs()).map((m) => m.key)).toEqual(["#1", "#3"]);
    const m = (await githubReview(target(), f.run).mrs())[0];
    expect(m).toMatchObject({ id: "1", state: "opened", source: "feat/1", target: "main", sha: "sha1", labels: ["bug"], status: "unchecked" });
    expect(f.calls[0]?.path).toBe("repos/acme/app/pulls?state=open&per_page=100&sort=updated&direction=desc");
  });

  it("opening one reads its merge state and rolls the head commit's workflow runs into one check", async () => {
    const f = fakeGh({
      "repos/acme/app/pulls/7": pr(7, { mergeable_state: "clean", changed_files: 3, comments: 1, review_comments: 2 }),
      "repos/acme/app/actions/runs?head_sha=sha7": {
        workflow_runs: [
          { id: 11, workflow_id: 1, status: "completed", conclusion: "success" },
          { id: 12, workflow_id: 2, status: "completed", conclusion: "failure" },
          { id: 10, workflow_id: 1, status: "completed", conclusion: "failure" },
        ],
      },
    });
    const m = await githubReview(target(), f.run).getMr("7");
    expect(m).toMatchObject({ status: "mergeable", tone: "ok", pipeline: { id: "sha:sha7", status: "failed", tone: "bad" } });
    expect(m.raw).toMatchObject({ iid: 7, changes_count: "3", user_notes_count: 3, references: { full: "acme/app#7" } });
  });

  it("merge is a PUT pinned to the sha shown, with a method the repository allows; approve names the commit", async () => {
    const f = fakeGh({ "repos/acme/app/pulls/7/merge": { merged: true }, "repos/acme/app/pulls/7/reviews": {}, "repos/acme/app": { allow_merge_commit: false, allow_squash_merge: true } });
    const c = githubReview(target(), f.run);
    const m = { id: "7", sha: "abc123" } as never;
    await c.merge(m);
    expect(f.calls.at(-1)).toEqual({ method: "PUT", path: "repos/acme/app/pulls/7/merge", fields: { sha: "abc123", merge_method: "squash" } });
    expect(f.calls.some((x) => /auto/.test(JSON.stringify(x)))).toBe(false);
    await c.approve(m);
    expect(f.calls.at(-1)).toEqual({ method: "POST", path: "repos/acme/app/pulls/7/reviews", fields: { event: "APPROVE", commit_id: "abc123" } });
    await expect(c.unapprove(m)).rejects.toThrow(/cannot take an approval back/);
  });

  it("approvals: a reviewer's last verdict counts; your own PR cannot be approved; never revocable", async () => {
    const f = fakeGh({
      "repos/acme/app/pulls/7/reviews": [
        { user: { login: "bao" }, state: "APPROVED" },
        { user: { login: "bao" }, state: "COMMENTED" },
        { user: { login: "cuc" }, state: "APPROVED" },
        { user: { login: "cuc" }, state: "CHANGES_REQUESTED" },
        { user: { login: "me" }, state: "APPROVED" },
      ],
      "repos/acme/app/pulls/7": pr(7, { user: { login: "ana" } }),
      user: { login: "me" },
    });
    expect(await githubReview(target(), f.run).approvals("7")).toEqual({ by: ["bao", "me"], left: 0, mine: true, can: true, own: false, revocable: false });
  });

  it("conversation, reviews and line threads; files and commits in the shared shapes", async () => {
    const threads = parseGhThreads(
      [{ id: 1, user: { login: "ana" }, body: "hi", created_at: "2026-12-01T01:00:00Z" }],
      [
        { id: 2, user: { login: "bao" }, state: "APPROVED", body: "", submitted_at: "2026-12-01T02:00:00Z" },
        { id: 3, user: { login: "bao" }, state: "COMMENTED", body: "", submitted_at: "2026-12-01T02:30:00Z" },
      ],
      [
        { id: 5, user: { login: "cuc" }, body: "why?", path: "src/a.ts", line: 4, created_at: "2026-12-01T03:00:00Z" },
        { id: 6, user: { login: "ana" }, body: "because", path: "src/a.ts", line: 4, in_reply_to_id: 5, created_at: "2026-12-01T04:00:00Z" },
      ],
    );
    expect(threads.map((t) => [t.file, t.notes.map((n) => `${n.verdict ?? ""}${n.body}`)])).toEqual([
      [null, ["hi"]],
      [null, ["✅"]],
      ["src/a.ts:4", ["why?", "because"]],
    ]);

    const f = fakeGh({
      "repos/acme/app/pulls/7/files": [
        { filename: "b.ts", previous_filename: "a.ts", status: "renamed", patch: "@@ -1 +1 @@\n-a\n+b" },
        { filename: "big.bin", status: "added", changes: 9 },
      ],
      "repos/acme/app/pulls/7/commits": [{ sha: "abcdef1234567", html_url: "u", commit: { message: "feat: x\n\nbody", author: { name: "Ana", date: "2026-12-01" } } }],
    });
    const c = githubReview(target(), f.run);
    expect(await c.diffs("7")).toEqual([
      { old_path: "a.ts", new_path: "b.ts", diff: "@@ -1 +1 @@\n-a\n+b", new_file: false, deleted_file: false, renamed_file: true, too_large: false },
      { old_path: "big.bin", new_path: "big.bin", diff: "", new_file: true, deleted_file: false, renamed_file: false, too_large: true },
    ]);
    expect(await c.commits("7")).toEqual([{ id: "abcdef1234567", short_id: "abcdef12", title: "feat: x", author_name: "Ana", authored_date: "2026-12-01", web_url: "u" }]);
  });
});

describe("GitHub Actions runs", () => {
  const runs = {
    workflow_runs: [
      {
        id: 99,
        run_number: 12,
        workflow_id: 1,
        name: "CI",
        display_title: "fix: login",
        status: "completed",
        conclusion: "failure",
        head_branch: "main",
        head_sha: "abcdef1234",
        event: "push",
        actor: { login: "ana" },
        html_url: "https://github.com/acme/app/actions/runs/99",
        created_at: "2026-12-01T00:00:00Z",
        run_started_at: "2026-12-01T00:00:10Z",
        updated_at: "2026-12-01T00:02:10Z",
      },
    ],
  };

  it("lists runs as pipelines, per branch when the view names one", async () => {
    const f = fakeGh({ "repos/acme/app/actions/runs?": runs });
    const [p] = await githubReview(target({ kind: "pipelines", branch: "main" }), f.run).pipelines();
    expect(f.calls[0]?.path).toBe("repos/acme/app/actions/runs?per_page=50&branch=main");
    expect(p).toMatchObject({ id: "99", key: "#12", status: "failed", tone: "bad", ref: "main", sha: "abcdef12", source: "push", user: "ana" });
    expect(p?.raw).toMatchObject({ name: "fix: login", duration: 120, queued_duration: 10 });
  });

  it("jobs of a run or of every workflow of a commit; retry re-runs only what failed", async () => {
    const f = fakeGh({
      "repos/acme/app/actions/runs/99/jobs": { jobs: [{ id: 1, name: "test", workflow_name: "CI", status: "completed", conclusion: "failure", started_at: "2026-12-01T00:00:00Z", completed_at: "2026-12-01T00:01:00Z" }] },
      "repos/acme/app/actions/runs/98/jobs": { jobs: [{ id: 2, name: "lint", workflow_name: "Lint", status: "completed", conclusion: "success" }] },
      "repos/acme/app/actions/runs?head_sha=abc": {
        workflow_runs: [
          { id: 99, workflow_id: 1, status: "completed", conclusion: "failure" },
          { id: 98, workflow_id: 2, status: "completed", conclusion: "success" },
        ],
      },
      "repos/acme/app/actions/runs/99/rerun-failed-jobs": {},
      "repos/acme/app/actions/runs/99": runs.workflow_runs[0],
    });
    const c = githubReview(target({ kind: "pipelines" }), f.run);
    expect((await c.jobs("99")).map((j) => [j.stage, j.name, j.status, j.duration])).toEqual([["CI", "test", "failed", 60]]);
    expect((await c.jobs("sha:abc")).map((j) => j.name)).toEqual(["test", "lint"]);
    await c.retry("sha:abc");
    const posts = f.calls.filter((x) => x.method === "POST").map((x) => x.path);
    expect(posts).toEqual(["repos/acme/app/actions/runs/99/rerun-failed-jobs"]);
  });
});
