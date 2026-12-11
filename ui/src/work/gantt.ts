/** Timeline (Gantt) maths. Pure; dates are local days. Ported from the omp fork's work-gantt.js. */

export const DAY = 24 * 60 * 60 * 1000;
const MIN_SPAN = 3 * DAY;

export type Zoom = "day" | "week" | "month" | "quarter";
/** Pixels per day at each zoom. */
export const DAY_PX: Record<Zoom, number> = { day: 40, week: 14, month: 4, quarter: 1.6 };

const asDate = (v: string | null | undefined): Date | null => {
  if (!v) return null;
  const d = new Date(v);
  return Number.isFinite(d.getTime()) ? d : null;
};

export interface Span {
  start: Date;
  end: Date;
  hasDue: boolean;
}

/**
 * BR-W08: a due date anchors the bar; without one it runs from creation to closure (or last
 * update), at least three days.
 */
export function spanOf(x: { createdAt: string; updatedAt: string; closedAt: string | null; dueDate: string | null }, now = new Date()): Span {
  const created = asDate(x.createdAt) ?? asDate(x.updatedAt) ?? now;
  const due = asDate(x.dueDate);
  let start = created;
  let end: Date;
  if (due) {
    if (start > due) start = new Date(due.getTime() - 7 * DAY);
    end = due;
  } else end = asDate(x.closedAt) ?? asDate(x.updatedAt) ?? now;
  if (end.getTime() - start.getTime() < MIN_SPAN) end = new Date(start.getTime() + MIN_SPAN);
  return { start, end, hasDue: !!due };
}

export const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());

/** Whole days covered by a span, counting the first and the last (AC-W08: 01→02 shows 3). */
export const daysOf = (s: Span) => Math.round((startOfDay(s.end).getTime() - startOfDay(s.start).getTime()) / DAY);

/** Visible range: every span plus a week of air on both sides, whole days. */
export function bounds(spans: Span[], now = new Date()): { min: Date; max: Date } {
  let lo = now.getTime();
  let hi = now.getTime();
  for (const s of spans) {
    lo = Math.min(lo, s.start.getTime());
    hi = Math.max(hi, s.end.getTime());
  }
  return { min: startOfDay(new Date(lo - 7 * DAY)), max: startOfDay(new Date(hi + 8 * DAY)) };
}

export interface Tick {
  date: Date;
  x: number;
  major: boolean;
}

/** Grid ticks: days, Mondays or first-of-month, with `x` in pixels from `min`. */
export function ticks(min: Date, max: Date, zoom: Zoom): Tick[] {
  const out: Tick[] = [];
  const c = startOfDay(min);
  if (zoom === "week") c.setDate(c.getDate() - ((c.getDay() + 6) % 7));
  if (zoom === "month" || zoom === "quarter") c.setDate(1);
  while (c <= max) {
    const x = ((c.getTime() - min.getTime()) / DAY) * DAY_PX[zoom];
    if (x >= 0) out.push({ date: new Date(c), x, major: zoom === "quarter" ? c.getMonth() % 3 === 0 : zoom === "month" ? c.getMonth() === 0 : c.getDate() === 1 || (zoom === "week" && c.getDate() <= 7) });
    if (zoom === "month" || zoom === "quarter") c.setMonth(c.getMonth() + 1);
    else c.setDate(c.getDate() + (zoom === "week" ? 7 : 1));
  }
  return out;
}

export const xOf = (d: Date, min: Date, zoom: Zoom) => ((d.getTime() - min.getTime()) / DAY) * DAY_PX[zoom];
