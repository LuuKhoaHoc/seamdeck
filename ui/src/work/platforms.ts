// What each tracker offers a view: the one table the view form reads its choices from, so a
// select only ever lists what the adapters can load (issues.ts, review.ts).

import type { Platform } from "@schema/Platform";
import type { Scope } from "@schema/Scope";
import type { View } from "@schema/View";
import type { ViewKind } from "@schema/ViewKind";

export type Who = "mine" | "review" | "team" | "all";

export interface PlatformSpec {
  label: string;
  kinds: ViewKind[];
  /** Places a view can cover; one entry means there is nothing to choose. */
  scopes: (kind: ViewKind) => Scope[];
  /** "Whose" filters for a kind; empty: the kind has none. */
  whos: (kind: ViewKind) => Who[];
  /** What the place field holds: a GitLab project/group, a GitHub repo, a Linear team. */
  place: "path" | "repo" | "team";
  /** What a team member is stored as (`View.members`). */
  member: "username" | "login" | "displayName";
}

export const PLATFORMS: Record<Platform, PlatformSpec> = {
  gitlab: {
    label: "GitLab",
    kinds: ["issues", "mrs", "pipelines"],
    // BR-W04: GitLab lists pipelines per project.
    scopes: (k) => (k === "pipelines" ? ["project"] : ["project", "group"]),
    whos: (k) => (k === "pipelines" ? [] : k === "mrs" ? ["mine", "review", "team", "all"] : ["mine", "team", "all"]),
    place: "path",
    member: "username",
  },
  github: {
    label: "GitHub",
    // Pull requests and Actions runs, in the merge request / pipeline views (reviewGithub.ts).
    kinds: ["issues", "mrs", "pipelines"],
    scopes: () => ["project"],
    whos: (k) => (k === "pipelines" ? [] : k === "mrs" ? ["mine", "review", "team", "all"] : ["mine", "team", "all"]),
    place: "repo",
    member: "login",
  },
  linear: {
    label: "Linear",
    kinds: ["issues"],
    scopes: () => ["project"],
    whos: () => ["mine", "team", "all"],
    place: "team",
    member: "displayName",
  },
};

/** What a kind is called on a tracker: GitHub says pull request and Actions. */
export const kindKey = (kind: ViewKind, platform: Platform | undefined) =>
  platform === "github" && kind !== "issues" ? (`view.kind.${kind}.github` as const) : (`view.kind.${kind}` as const);

/** The view with every choice made valid for `platform` (after the connection or kind changed). */
export function fitView(v: View, platform: Platform): View {
  const spec = PLATFORMS[platform];
  const kind = spec.kinds.includes(v.kind) ? v.kind : (spec.kinds[0] ?? "issues");
  const scopes = spec.scopes(kind);
  const scope = scopes.includes(v.scope) ? v.scope : (scopes[0] ?? "project");
  const whos = spec.whos(kind);
  const who = whos.length === 0 ? "all" : whos.includes(v.who as Who) ? v.who : "all";
  return kind === v.kind && scope === v.scope && who === v.who ? v : { ...v, kind, scope, who };
}
