// Loading a view's items, and a small store the sidebar reads its counts from.

import { useSyncExternalStore } from "react";
import { type Ticket, issueClient } from "./issues";
import { type Mr, type Pipeline, reviewClient } from "./review";
import type { Run, Target } from "./transport";

export type Loaded =
  | { kind: "issues"; items: Ticket[]; columns: string[] }
  | { kind: "mrs"; items: Mr[] }
  | { kind: "pipelines"; items: Pipeline[] };

/** Group pipelines are refused before any request (BR-W04). */
export const needsOneProject = (t: Target) => t.kind === "pipelines" && t.scope === "group";

export async function loadItems(t: Target, run: Run): Promise<Loaded> {
  if (t.kind === "issues") {
    const c = issueClient(t, run);
    const items = await c.list();
    return { kind: "issues", items, columns: c.columns() };
  }
  const r = reviewClient(t, run);
  if (t.kind === "mrs") return { kind: "mrs", items: await r.mrs() };
  return { kind: "pipelines", items: await r.pipelines() };
}

/** What the sidebar shows next to a view: open issues, open MRs, or the last pipeline's status. */
export interface Badge {
  count?: number;
  status?: string;
  tone?: string;
}

export function badgeOf(d: Loaded): Badge {
  if (d.kind === "issues") return { count: d.items.filter((x) => x.state !== "closed").length };
  if (d.kind === "mrs") return { count: d.items.length };
  const last = d.items[0];
  return last ? { status: last.status, tone: last.tone } : {};
}

const badges = new Map<string, Badge>();
const subs = new Set<() => void>();
let version = 0;
export function setBadge(viewId: string, b: Badge) {
  badges.set(viewId, b);
  version++;
  for (const f of subs) f();
}
export const hasBadge = (viewId: string) => badges.has(viewId);
const subscribe = (f: () => void) => {
  subs.add(f);
  return () => {
    subs.delete(f);
  };
};
export function useBadge(viewId: string): Badge | undefined {
  useSyncExternalStore(subscribe, () => version);
  return badges.get(viewId);
}

/**
 * The last list of each view, so going back to a view shows it at once and refreshes behind it
 * (stale-while-revalidate). Keyed by the resolved target: an edited view never shows old rows.
 */
export interface CachedList {
  data: Loaded;
  at: number;
}
const lists = new Map<string, CachedList & { key: string }>();
/** Younger than this, a revisit does not refetch at once; the regular poll still runs. */
export const FRESH_MS = 30_000;
export function cachedList(viewId: string, t: Target): CachedList | undefined {
  const c = lists.get(viewId);
  return c && c.key === JSON.stringify(t) ? c : undefined;
}
export function rememberList(viewId: string, t: Target, data: Loaded): CachedList {
  const c = { key: JSON.stringify(t), data, at: Date.now() };
  lists.set(viewId, c);
  setBadge(viewId, badgeOf(data));
  return c;
}
/** Tests start from nothing. */
export function resetWorkCache() {
  lists.clear();
  badges.clear();
  version++;
}
