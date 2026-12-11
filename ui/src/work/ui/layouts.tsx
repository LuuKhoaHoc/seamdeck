import { ArrowRight, Calendar } from "lucide-react";
import { type KeyboardEvent, useEffect, useMemo, useRef, useState } from "react";
import { useT } from "../../i18n";
import { Avatars, IssueGlyph, Label, MrGlyph, PipeGlyph } from "../../kit/visual";
import { ago, columnMeta, toneOfColumn } from "../board";
import { DAY_PX, type Zoom, bounds, spanOf, startOfDay, ticks, xOf } from "../gantt";
import type { Ticket } from "../issues";
import type { Mr, Pipeline } from "../review";
import { statusText } from "./drawer";

const MAX_LABELS = 3;

function Due({ date }: { date: string }) {
  const t = useT();
  const d = new Date(date);
  const late = d.getTime() < startOfDay(new Date()).getTime();
  return (
    <span className={late ? "sd-due sd-due-late" : "sd-due"} title={late ? `${t("drawer.overdue")} · ${d.toLocaleDateString()}` : d.toLocaleDateString()}>
      <Calendar className="sd-icon" />
      {d.toLocaleDateString(undefined, { day: "numeric", month: "short" })}
    </span>
  );
}

// ── Board ─────────────────────────────────────────────────────────────────

/**
 * Columns in board order. With write on, a card drags to another column, or moves with
 * Alt+← / Alt+→ when focused. Read-only: no drag, no move (AC-W02).
 */
export function IssueBoard(props: {
  tickets: Ticket[];
  columns: string[];
  write: boolean;
  selected: string | null;
  busy: Set<string>;
  onOpen: (t: Ticket) => void;
  onMove: (t: Ticket, column: string) => void;
}) {
  const t = useT();
  const [drag, setDrag] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const byCol = useMemo(() => {
    const m = new Map<string, Ticket[]>(props.columns.map((c) => [c, []]));
    for (const x of props.tickets) (m.get(x.column) ?? m.set(x.column, []).get(x.column))?.push(x);
    return m;
  }, [props.tickets, props.columns]);
  const cols = [...byCol.keys()];

  const onKey = (e: KeyboardEvent, x: Ticket) => {
    if (!props.write || !e.altKey || (e.key !== "ArrowLeft" && e.key !== "ArrowRight")) return;
    e.preventDefault();
    const i = cols.indexOf(x.column) + (e.key === "ArrowLeft" ? -1 : 1);
    const to = cols[i];
    if (to) props.onMove(x, to);
  };

  return (
    <div className="sd-board">
      {cols.map((c) => {
        const meta = columnMeta(c);
        const items = byCol.get(c) ?? [];
        return (
          <section
            key={c}
            className="sd-col"
            aria-label={meta.label}
            data-drop={over === c && drag !== null}
            onDragOver={(e) => {
              if (!props.write || drag === null) return;
              e.preventDefault();
              setOver(c);
            }}
            onDragLeave={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(null);
            }}
            onDrop={(e) => {
              e.preventDefault();
              const x = props.tickets.find((y) => y.id === drag);
              setDrag(null);
              setOver(null);
              if (x && x.column !== c) props.onMove(x, c);
            }}
          >
            <header className="sd-col-head">
              <IssueGlyph tone={meta.tone} />
              <span>{meta.label}</span>
              <span className="sd-nav-count">{items.length}</span>
            </header>
            <div className="sd-col-list">
              {items.length === 0 ? <div className="sd-col-empty">{t("board.empty")}</div> : null}
              {items.map((x) => (
                <button
                  key={x.id}
                  type="button"
                  className="sd-tcard"
                  aria-current={props.selected === x.id}
                  data-dragging={drag === x.id}
                  data-busy={props.busy.has(x.id)}
                  draggable={props.write}
                  title={props.write ? t("board.dragHint") : undefined}
                  onDragStart={(e) => {
                    e.dataTransfer.effectAllowed = "move";
                    e.dataTransfer.setData("text/plain", x.key);
                    setDrag(x.id);
                  }}
                  onDragEnd={() => {
                    setDrag(null);
                    setOver(null);
                  }}
                  onKeyDown={(e) => onKey(e, x)}
                  onClick={() => props.onOpen(x)}
                >
                  <span className="sd-tcard-top">
                    <span className="sd-key">{x.key}</span>
                    <Avatars names={x.assignees} />
                  </span>
                  <span className="sd-tcard-title">{x.title}</span>
                  {x.labels.some((l) => !props.columns.includes(l)) || x.dueDate ? (
                    <span className="sd-tcard-foot">
                      <span className="sd-labels">
                        {x.labels
                          .filter((l) => !props.columns.includes(l))
                          .slice(0, MAX_LABELS)
                          .map((l) => (
                            <Label key={l} name={l} />
                          ))}
                      </span>
                      {x.dueDate && x.state !== "closed" ? <Due date={x.dueDate} /> : null}
                    </span>
                  ) : null}
                </button>
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}

// ── List ──────────────────────────────────────────────────────────────────

/** Rows grouped by column (Linear), each row a GitHub-style issue line. */
export function IssueList(props: { tickets: Ticket[]; columns: string[]; selected: string | null; onOpen: (t: Ticket) => void }) {
  const t = useT();
  const groups = useMemo(() => {
    const m = new Map<string, Ticket[]>(props.columns.map((c) => [c, []]));
    for (const x of props.tickets) (m.get(x.column) ?? m.set(x.column, []).get(x.column))?.push(x);
    return [...m.entries()].filter(([, v]) => v.length);
  }, [props.tickets, props.columns]);
  return (
    <div className="sd-list">
      {groups.map(([col, items]) => {
        const meta = columnMeta(col);
        return (
          <section key={col} aria-label={meta.label}>
            <div className="sd-group">
              <IssueGlyph tone={meta.tone} />
              <span>{meta.label}</span>
              <span className="sd-nav-count">{items.length}</span>
            </div>
            {items.map((x) => (
              <button key={x.id} type="button" className="sd-row" aria-current={props.selected === x.id} onClick={() => props.onOpen(x)}>
                <IssueGlyph tone={meta.tone} />
                <span className="sd-row-main">
                  <span className="sd-row-title">
                    <span>{x.title}</span>
                    <span className="sd-labels sd-hide-narrow">
                      {x.labels
                        .filter((l) => !props.columns.includes(l))
                        .slice(0, MAX_LABELS)
                        .map((l) => (
                          <Label key={l} name={l} />
                        ))}
                    </span>
                  </span>
                  <span className="sd-row-meta">
                    <span className="sd-key">{x.key}</span>
                    {x.author ? (
                      <>
                        <span className="sd-sep">·</span>
                        <span>{t("meta.openedBy", { name: x.author })}</span>
                      </>
                    ) : null}
                    <span className="sd-sep">·</span>
                    <span>{t("meta.updated", { when: ago(x.updatedAt) })}</span>
                  </span>
                </span>
                <span className="sd-row-side">
                  {x.dueDate && x.state !== "closed" ? <Due date={x.dueDate} /> : null}
                  <Avatars names={x.assignees} />
                </span>
              </button>
            ))}
          </section>
        );
      })}
    </div>
  );
}

// ── Timeline ──────────────────────────────────────────────────────────────

/** Gantt by column: a due date anchors a bar; otherwise creation → closure, ≥ 3 days (BR-W08). */
export function IssueTimeline(props: { tickets: Ticket[]; columns: string[]; zoom: Zoom; onOpen: (t: Ticket) => void; todayTick: number }) {
  const t = useT();
  const scroller = useRef<HTMLDivElement>(null);
  const rows = useMemo(() => {
    const m = new Map<string, Ticket[]>(props.columns.map((c) => [c, []]));
    for (const x of props.tickets) (m.get(x.column) ?? m.set(x.column, []).get(x.column))?.push(x);
    return [...m.entries()].filter(([, v]) => v.length);
  }, [props.tickets, props.columns]);
  const spans = useMemo(() => new Map(props.tickets.map((x) => [x.id, spanOf(x)])), [props.tickets]);
  const { min, max } = useMemo(() => bounds([...spans.values()]), [spans]);
  const width = Math.ceil(((max.getTime() - min.getTime()) / 86400000) * DAY_PX[props.zoom]);
  const grid = useMemo(() => ticks(min, max, props.zoom), [min, max, props.zoom]);
  const today = xOf(new Date(), min, props.zoom);

  // Scroll today into view on first paint and when "Today" is pressed.
  useEffect(() => {
    const el = scroller.current?.closest(".sd-content");
    if (el) el.scrollLeft = Math.max(0, today - el.clientWidth / 2 + 280);
  }, [props.todayTick, props.zoom]); // eslint-disable-line react-hooks/exhaustive-deps

  // Majors name the month (Jan also the year); minors show only the day number.
  const fmt = (d: Date, major: boolean) =>
    props.zoom === "month"
      ? d.toLocaleDateString(undefined, major ? { month: "short", year: "numeric" } : { month: "short" })
      : major
        ? d.toLocaleDateString(undefined, { month: "short", ...(d.getMonth() === 0 ? { year: "numeric" } : {}) })
        : String(d.getDate());

  return (
    <div className="sd-tl" ref={scroller}>
      <div className="sd-tl-names">
        <div className="sd-tl-head">{t("tl.issue")}</div>
        {rows.map(([col, items]) => {
          const meta = columnMeta(col);
          return (
            <div key={col}>
              <div className="sd-tl-grouprow">
                <IssueGlyph tone={meta.tone} size={12} />
                {meta.label}
                <span className="sd-nav-count">{items.length}</span>
              </div>
              {items.map((x) => (
                <button key={x.id} type="button" className="sd-tl-name" onClick={() => props.onOpen(x)}>
                  <span className="sd-key">{x.key}</span>
                  <span>{x.title}</span>
                </button>
              ))}
            </div>
          );
        })}
      </div>
      <div className="sd-tl-canvas" style={{ width }}>
        <div className="sd-tl-head sd-tl-scale">
          {grid.map((g) => (
            <span key={g.date.getTime()} className={g.major ? "sd-tl-tick-label sd-tl-tick-major" : "sd-tl-tick-label"} style={{ left: g.x }}>
              {fmt(g.date, g.major)}
            </span>
          ))}
          <span className="sd-tl-now" style={{ left: today }}>
            {t("tl.today")}
          </span>
        </div>
        <div className="sd-tl-body">
        {grid.map((g) => (
          <div key={g.date.getTime()} className="sd-tl-tick" style={{ left: g.x }} />
        ))}
        <div className="sd-tl-today" style={{ left: today }} />
        {rows.map(([col, items]) => {
          const ct = columnMeta(col).tone;
          const cls = ct === "done" ? "sd-tone-merged" : `sd-tone-${toneOfColumn[ct]}`;
          return (
            <div key={col}>
              <div className="sd-tl-row sd-tl-row-group" />
              {items.map((x) => {
                const s = spans.get(x.id);
                if (!s) return null;
                const left = xOf(s.start, min, props.zoom);
                const w = Math.max(xOf(s.end, min, props.zoom) - left, 6);
                const inside = w >= 120;
                return (
                  <div key={x.id} className="sd-tl-row">
                    <button
                      type="button"
                      className={`sd-tl-bar ${cls}`}
                      style={{ left, width: w }}
                      title={`${x.key} ${x.title}\n${s.start.toLocaleDateString()} → ${s.end.toLocaleDateString()}`}
                      aria-label={`${x.key} ${x.title}`}
                      onClick={() => props.onOpen(x)}
                    >
                      {inside ? <span>{x.title}</span> : null}
                    </button>
                    {inside ? null : (
                      <span className="sd-tl-out" style={{ left: left + w + 6 }}>
                        {x.title}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          );
        })}
        </div>
      </div>
    </div>
  );
}

// ── Merge requests and pipelines ──────────────────────────────────────────

export function MrList(props: { mrs: Mr[]; selected: string | null; onOpen: (m: Mr) => void }) {
  const t = useT();
  return (
    <div className="sd-list">
      {props.mrs.map((m) => (
        <button key={m.id} type="button" className="sd-row" aria-current={props.selected === m.id} onClick={() => props.onOpen(m)}>
          <MrGlyph state={m.state} draft={m.draft} tone={m.tone} />
          <span className="sd-row-main">
            <span className="sd-row-title">
              <span>{m.title}</span>
              <span className="sd-labels sd-hide-narrow">
                {m.labels.slice(0, MAX_LABELS).map((l) => (
                  <Label key={l} name={l} />
                ))}
              </span>
            </span>
            <span className="sd-row-meta">
              <span className="sd-key">{m.key}</span>
              <span className="sd-sep">·</span>
              <span className="sd-branch sd-hide-narrow">{m.source}</span>
              <ArrowRight className="sd-icon sd-icon-xs sd-hide-narrow" aria-label="→" />
              <span className="sd-branch sd-hide-narrow">{m.target}</span>
              <span className="sd-sep sd-hide-narrow">·</span>
              <span>{t("meta.by", { name: m.author })}</span>
              <span className="sd-sep">·</span>
              <span>{ago(m.updatedAt)}</span>
            </span>
          </span>
          <span className="sd-row-side">
            <span className="sd-slot-icon">{m.pipeline ? <PipeGlyph status={m.pipeline.status} tone={m.pipeline.tone} /> : null}</span>
            <span className={`sd-pill sd-tone-${m.tone} sd-hide-narrow`}>{statusText(t, "mr.status", m.status)}</span>
            <span className="sd-slot-people">
              <Avatars names={m.reviewers} />
            </span>
          </span>
        </button>
      ))}
    </div>
  );
}

export function PipelineList(props: { pipelines: Pipeline[]; selected: string | null; onOpen: (p: Pipeline) => void }) {
  const t = useT();
  return (
    <div className="sd-list">
      {props.pipelines.map((p) => (
        <button key={p.id} type="button" className="sd-row" aria-current={props.selected === p.id} onClick={() => props.onOpen(p)}>
          <PipeGlyph status={p.status} tone={p.tone} />
          <span className="sd-row-main">
            <span className="sd-row-title">
              <span>{p.ref}</span>
              <span className="sd-key">{p.key}</span>
            </span>
            <span className="sd-row-meta">
              <span className="sd-mono">{p.sha}</span>
              {p.source ? (
                <>
                  <span className="sd-sep">·</span>
                  <span>{p.source}</span>
                </>
              ) : null}
              {p.user ? (
                <>
                  <span className="sd-sep">·</span>
                  <span>{t("meta.by", { name: p.user })}</span>
                </>
              ) : null}
            </span>
          </span>
          <span className="sd-row-side">
            <span className={`sd-pill sd-tone-${p.tone}`}>{statusText(t, "pipe.status", p.status)}</span>
            <span className="sd-num sd-hide-narrow">{ago(p.updatedAt)}</span>
          </span>
        </button>
      ))}
    </div>
  );
}
