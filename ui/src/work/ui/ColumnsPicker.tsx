import { ArrowDown, ArrowUp, GripVertical, Plus, X } from "lucide-react";
import { type KeyboardEvent, useId, useMemo, useState } from "react";
import { useT } from "../../i18n";
import { Field } from "../../kit/kit";
import { columnsOf } from "../issues";
import { splitLabel } from "../model";

/**
 * Board columns as an ordered list of labels (BR-W07): pick from the tracker's labels with a
 * filter, add a whole scope ("STATUS::…") at once, drag or use the arrow keys to reorder.
 * The value stays the comma list work.json stores; a name the tracker does not know is kept.
 */
export function ColumnsPicker(props: {
  value: string;
  onChange: (v: string) => void;
  labels: Map<string, string> | null;
  failed: boolean;
}) {
  const t = useT();
  const listId = useId();
  const cols = useMemo(() => columnsOf({ columns: props.value }), [props.value]);
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [cursor, setCursor] = useState(0);
  const [drag, setDrag] = useState<number | null>(null);
  const [over, setOver] = useState<number | null>(null);
  const known = props.labels;
  const set = (next: string[]) => props.onChange(next.join(", "));

  const hits = useMemo(() => {
    if (!known) return [];
    const needle = q.trim().toLowerCase();
    return [...known.keys()].filter((l) => !cols.includes(l) && (!needle || l.toLowerCase().includes(needle))).slice(0, 50);
  }, [known, q, cols]);

  // Scopes with two or more labels left to add: one click adds them all, in the tracker's order.
  const scopes = useMemo(() => {
    const m = new Map<string, string[]>();
    for (const l of known?.keys() ?? []) {
      const { scope } = splitLabel(l);
      if (scope && !cols.includes(l)) m.set(scope, [...(m.get(scope) ?? []), l]);
    }
    return [...m].filter(([, ls]) => ls.length > 1).slice(0, 6);
  }, [known, cols]);

  const add = (l: string) => {
    const name = l.trim();
    if (!name || cols.includes(name)) return;
    set([...cols, name]);
    setQ("");
    setCursor(0);
  };
  const move = (from: number, to: number) => {
    if (to < 0 || to >= cols.length || from === to) return;
    const next = [...cols];
    const [x] = next.splice(from, 1);
    if (x !== undefined) next.splice(to, 0, x);
    set(next);
  };
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setOpen(true);
      setCursor((c) => Math.min(c + 1, Math.max(hits.length - 1, 0)));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setCursor((c) => Math.max(c - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      add(open && hits[cursor] ? hits[cursor] : q);
    } else if (e.key === "Escape" && open) {
      e.stopPropagation();
      setOpen(false);
    } else if (e.key === "Backspace" && !q && cols.length) {
      set(cols.slice(0, -1));
    }
  };

  return (
    <Field label={t("view.columns")} hint={props.failed ? t("view.columns.noLabels") : t("view.columns.hintPick")}>
      {(id) => (
        <div className="sd-colpick">
          <div className="sd-colpick-add">
            <input
              id={id}
              className="sd-input sd-mono"
              role="combobox"
              aria-expanded={open && hits.length > 0}
              aria-controls={listId}
              aria-autocomplete="list"
              aria-activedescendant={open && hits[cursor] ? `${listId}-${cursor}` : undefined}
              value={q}
              placeholder={known ? t("view.columns.search", { n: known.size }) : t("common.loading")}
              spellCheck={false}
              onChange={(e) => {
                setQ(e.target.value);
                setOpen(true);
                setCursor(0);
              }}
              onFocus={() => setOpen(true)}
              onBlur={() => setOpen(false)}
              onKeyDown={onKey}
            />
            {open && hits.length ? (
              <ul id={listId} className="sd-colpick-menu" role="listbox">
                {hits.map((l, i) => (
                  <li
                    key={l}
                    id={`${listId}-${i}`}
                    role="option"
                    aria-selected={i === cursor}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      add(l);
                    }}
                    onMouseEnter={() => setCursor(i)}
                  >
                    <span className="sd-label-dot" style={{ background: known?.get(l) }} />
                    <span className="sd-mono">{l}</span>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
          {scopes.length ? (
            <div className="sd-colpick-scopes">
              <span className="sd-hint">{t("view.columns.addScope")}</span>
              {scopes.map(([s, ls]) => (
                <button key={s} type="button" className="sd-btn sd-btn-ghost" onClick={() => set([...cols, ...ls])}>
                  <Plus className="sd-icon" />
                  {s} <span className="sd-muted">({ls.length})</span>
                </button>
              ))}
            </div>
          ) : null}
          {cols.length ? (
            <ol className="sd-colpick-list" aria-label={t("view.columns.order")}>
              {cols.map((c, i) => (
                <li
                  key={c}
                  draggable
                  data-drop={over === i && drag !== null && drag !== i ? "true" : undefined}
                  data-dragging={drag === i ? "true" : undefined}
                  onDragStart={(e) => {
                    setDrag(i);
                    e.dataTransfer.effectAllowed = "move";
                    e.dataTransfer.setData("text/plain", c);
                  }}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setOver(i);
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    if (drag !== null) move(drag, i);
                    setDrag(null);
                    setOver(null);
                  }}
                  onDragEnd={() => {
                    setDrag(null);
                    setOver(null);
                  }}
                >
                  <GripVertical className="sd-icon sd-colpick-grip" aria-hidden="true" />
                  <span className="sd-colpick-n">{i + 1}</span>
                  <span className="sd-label-dot" style={{ background: known?.get(c) ?? "var(--sd-border-strong)" }} />
                  <span className="sd-colpick-name" title={c}>
                    {c}
                  </span>
                  {known && !known.has(c) ? <span className="sd-tag sd-tag-warn">{t("view.columns.unknown")}</span> : null}
                  <button
                    type="button"
                    className="sd-btn sd-btn-ghost sd-btn-icon"
                    aria-label={`${t("common.moveUp")}: ${c}`}
                    disabled={i === 0}
                    onClick={() => move(i, i - 1)}
                  >
                    <ArrowUp className="sd-icon" />
                  </button>
                  <button type="button" className="sd-btn sd-btn-ghost sd-btn-icon" aria-label={`${t("common.moveDown")}: ${c}`} disabled={i === cols.length - 1} onClick={() => move(i, i + 1)}>
                    <ArrowDown className="sd-icon" />
                  </button>
                  <button type="button" className="sd-btn sd-btn-ghost sd-btn-icon" aria-label={`${t("common.remove")}: ${c}`} onClick={() => set(cols.filter((x) => x !== c))}>
                    <X className="sd-icon" />
                  </button>
                </li>
              ))}
            </ol>
          ) : (
            <p className="sd-colpick-empty">{t("view.columns.none")}</p>
          )}
        </div>
      )}
    </Field>
  );
}
