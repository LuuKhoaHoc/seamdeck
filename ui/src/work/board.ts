/** Board helpers: column names and tones, quick filters. Pure. */
import type { Tone } from "./review";

export type ColumnTone = "idle" | "active" | "review" | "blocked" | "done";

/** "STATUS - ON HOLD" → "On Hold"; the name picks the status glyph's tone. */
export function columnMeta(col: string): { label: string; tone: ColumnTone } {
  const cleaned = col.replace(/^(?:status\s*(?:-|::|:|\/)\s*)/i, "").trim() || col;
  const label =
    cleaned === cleaned.toUpperCase() && cleaned.length > 3
      ? cleaned.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase())
      : cleaned;
  const low = col.toLowerCase();
  const tone: ColumnTone = /block|reject|fail|hold|stuck/.test(low)
    ? "blocked"
    : /done|close|resolv|merg|complete|ship|cancel/.test(low)
      ? "done"
      : /review|test|qa|verif|approv/.test(low)
        ? "review"
        : /assign|progress|doing|active|wip|started|dev/.test(low)
          ? "active"
          : "idle";
  return { label, tone };
}

export const toneOfColumn: Record<ColumnTone, Tone> = { idle: "idle", active: "warn", review: "ok", blocked: "bad", done: "ok" };

export interface Filter {
  q: string;
  person: string | null;
  label: string | null;
  closed: boolean;
}

export const NO_FILTER: Filter = { q: "", person: null, label: null, closed: false };
/** The "nobody" choice of the people filter. */
export const NOBODY = "\u0000none";

interface Filterable {
  key: string;
  title: string;
  labels: string[];
  state?: string;
}

/** Apply the quick filters. `people` picks whose names count (assignees for issues, author for MRs). */
export function applyFilter<T extends Filterable>(items: T[], f: Filter, people: (x: T) => string[]): T[] {
  const q = f.q.trim().toLowerCase();
  return items.filter((x) => {
    if (!f.closed && x.state === "closed") return false;
    if (q && !`${x.key} ${x.title}`.toLowerCase().includes(q)) return false;
    if (f.label && !x.labels.includes(f.label)) return false;
    if (f.person) {
      const ps = people(x);
      if (f.person === NOBODY ? ps.length > 0 : !ps.includes(f.person)) return false;
    }
    return true;
  });
}

/** Choices with counts, most used first. Board column labels are not offered as labels. */
export function counts(values: string[][], skip: string[] = []): Array<[string, number]> {
  const m = new Map<string, number>();
  for (const vs of values) for (const v of vs) if (!skip.includes(v)) m.set(v, (m.get(v) ?? 0) + 1);
  return [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

/** "3m", "5h", "2d", "4w" or a date: compact relative time like GitHub and Linear lists. */
export function ago(iso: string, now = Date.now()): string {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return "";
  const s = Math.max(0, Math.round((now - t) / 1000));
  if (s < 60) return "now";
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  if (s < 86400 * 7) return `${Math.floor(s / 86400)}d`;
  if (s < 86400 * 30) return `${Math.floor(s / (86400 * 7))}w`;
  return new Date(t).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}
