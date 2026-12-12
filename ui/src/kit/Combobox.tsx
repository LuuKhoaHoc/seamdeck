import { AlertTriangle, LoaderCircle, X } from "lucide-react";
import { type KeyboardEvent, type ReactNode, useEffect, useId, useMemo, useRef, useState } from "react";
import { useT } from "../i18n";
import { Field } from "./kit";

/** One suggestion: what is stored (`value`) and what a person reads next to it (`label`). */
export interface Option {
  value: string;
  label: string;
}

/** Suggestions for a query, from the tracker. `null`: nothing to ask yet (no place chosen). */
export type Load = ((q: string) => Promise<Option[]>) | null;

type Rows = { rows: Option[]; busy: boolean; failed: boolean };

/** Ask `load` for `q` while `active`, once typing settles; `key` names what `load` reads. */
function useSuggest(load: Load, q: string, key: string, active: boolean): Rows {
  const [state, setState] = useState<Rows>({ rows: [], busy: false, failed: false });
  const fn = useRef(load);
  fn.current = load;
  useEffect(() => {
    const ask = fn.current;
    if (!ask || !active) return;
    let live = true;
    setState((s) => ({ ...s, busy: true, failed: false }));
    const h = setTimeout(() => {
      ask(q).then(
        (rows) => live && setState({ rows, busy: false, failed: false }),
        () => live && setState({ rows: [], busy: false, failed: true }),
      );
    }, 250);
    return () => {
      live = false;
      clearTimeout(h);
    };
  }, [q, key, active, !!load]); // eslint-disable-line react-hooks/exhaustive-deps
  return load ? state : { rows: [], busy: false, failed: false };
}

/** Arrow keys, Enter and Escape over a listbox; Escape closes the list, not the dialog. */
function useCursor(count: number, open: boolean, setOpen: (o: boolean) => void, pick: (i: number | null) => void) {
  const [cursor, setCursor] = useState(0);
  useEffect(() => setCursor((c) => Math.min(c, Math.max(count - 1, 0))), [count]);
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (!open) return setOpen(true);
      setCursor((c) => Math.min(c + 1, Math.max(count - 1, 0)));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setCursor((c) => Math.max(c - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      pick(open && count ? cursor : null);
    } else if (e.key === "Escape" && open) {
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
    }
  };
  return { cursor, setCursor, onKey };
}

function Menu(props: { id: string; rows: Option[]; cursor: number; setCursor: (i: number) => void; pick: (o: Option) => void; status: ReactNode; mono?: boolean }) {
  // In a scrolling dialog body the list could open below the fold: bring it into view once.
  const ref = useRef<HTMLUListElement>(null);
  // Braces: Chromium's scrollIntoView now returns a Promise, and an effect that returns
  // anything but a function crashes React when the menu unmounts.
  useEffect(() => {
    ref.current?.scrollIntoView?.({ block: "nearest" });
  }, []);
  return (
    <ul ref={ref} id={props.id} className="sd-colpick-menu sd-combo-menu" role="listbox">
      {props.rows.map((o, i) => (
        <li
          key={o.value}
          id={`${props.id}-${i}`}
          role="option"
          aria-selected={i === props.cursor}
          onMouseDown={(e) => {
            e.preventDefault();
            props.pick(o);
          }}
          onMouseEnter={() => props.setCursor(i)}
        >
          <span className={props.mono ? "sd-combo-value sd-mono" : "sd-combo-value"}>{o.value}</span>
          {o.label && o.label !== o.value ? <span className="sd-combo-label">{o.label}</span> : null}
        </li>
      ))}
      {props.status ? <li className="sd-combo-status" aria-live="polite">{props.status}</li> : null}
    </ul>
  );
}

function statusOf(t: ReturnType<typeof useT>, s: Rows, empty: string): ReactNode {
  if (s.busy && !s.rows.length)
    return (
      <>
        <LoaderCircle className="sd-icon sd-spin" />
        {t("common.loading")}
      </>
    );
  if (s.failed) return t("combo.failed");
  return s.rows.length ? null : empty;
}

/**
 * A text field with suggestions from the tracker (projects, groups, repositories, teams). Free
 * text stays allowed: a suggestion helps, it never limits.
 */
export function ComboField(props: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  load: Load;
  loadKey: string;
  placeholder?: string;
  hint?: string;
  mono?: boolean;
  autoFocus?: boolean;
}) {
  const t = useT();
  const listId = useId();
  const [open, setOpen] = useState(false);
  // On focus the list shows everything; it narrows once the user types.
  const [typed, setTyped] = useState(false);
  const s = useSuggest(props.load, typed ? props.value : "", props.loadKey, open);
  // The current value first, then names starting with it: Enter keeps what is there.
  const rows = useMemo(() => {
    const v = props.value.toLowerCase();
    const rank = (o: Option) => (o.value.toLowerCase() === v ? 0 : v && o.value.toLowerCase().startsWith(v) ? 1 : 2);
    return [...s.rows].sort((a, b) => rank(a) - rank(b)).slice(0, 50);
  }, [s.rows, props.value]);
  const pick = (o: Option) => {
    props.onChange(o.value);
    setOpen(false);
    setTyped(false);
  };
  const k = useCursor(rows.length, open, setOpen, (i) => {
    const o = i === null ? undefined : rows[i];
    if (o) pick(o);
    else setOpen(false);
  });
  const showMenu = open && !!props.load;
  return (
    <Field label={props.label} {...(props.hint ? { hint: props.hint } : {})}>
      {(id) => (
        <div className="sd-combo">
          <input
            id={id}
            className={props.mono ? "sd-input sd-mono" : "sd-input"}
            role="combobox"
            aria-expanded={showMenu}
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={showMenu && rows[k.cursor] ? `${listId}-${k.cursor}` : undefined}
            value={props.value}
            autoFocus={props.autoFocus}
            placeholder={props.placeholder}
            spellCheck={false}
            autoComplete="off"
            onChange={(e) => {
              props.onChange(e.target.value.trim());
              setTyped(true);
              setOpen(true);
              k.setCursor(0);
            }}
            onFocus={() => (setOpen(true), setTyped(false))}
            onBlur={() => setOpen(false)}
            onKeyDown={k.onKey}
          />
          {showMenu ? <Menu id={listId} rows={rows} cursor={k.cursor} setCursor={k.setCursor} pick={pick} status={statusOf(t, s, t("combo.none"))} mono={props.mono} /> : null}
        </div>
      )}
    </Field>
  );
}

const split = (s: string) => [...new Set(s.split(/[\s,]+/).map((x) => x.replace(/^@/, "")).filter(Boolean))];

/**
 * People as chips, picked from the tracker's members (BR-W03 "team" views). The value stays the
 * comma list work.json stores. A name the tracker does not know is kept but marked, so a typo is
 * seen before the view comes back empty.
 */
export function PeopleField(props: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  load: Load;
  loadKey: string;
  hint?: string;
  /** Shown instead of suggestions while `load` is null. */
  idle?: string;
}) {
  const t = useT();
  const listId = useId();
  const input = useRef<HTMLInputElement>(null);
  const chosen = useMemo(() => split(props.value), [props.value]);
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const s = useSuggest(props.load, q, props.loadKey, open);
  const rows = s.rows.filter((o) => !chosen.some((c) => c.toLowerCase() === o.value.toLowerCase())).slice(0, 50);

  // What the tracker said about each chosen name: its display name, or that it has none.
  const [seen, setSeen] = useState<Map<string, string | false>>(new Map());
  useEffect(() => setSeen(new Map()), [props.loadKey]);
  useEffect(() => {
    if (!s.rows.length) return;
    setSeen((m) => {
      const n = new Map(m);
      for (const o of s.rows) n.set(o.value.toLowerCase(), o.label);
      return n;
    });
  }, [s.rows]);
  const load = useRef(props.load);
  load.current = props.load;
  const unchecked = chosen.filter((c) => !seen.has(c.toLowerCase())).join(",");
  useEffect(() => {
    const ask = load.current;
    if (!ask || !unchecked) return;
    let live = true;
    for (const name of unchecked.split(",")) {
      ask(name).then(
        (found) => {
          if (!live) return;
          const hit = found.find((o) => o.value.toLowerCase() === name.toLowerCase());
          setSeen((m) => new Map(m).set(name.toLowerCase(), hit ? hit.label : false));
        },
        () => undefined,
      );
    }
    return () => {
      live = false;
    };
  }, [unchecked, props.loadKey]);

  // Latest value and query: a blur can land in the same tick as a pick, before React re-renders,
  // and a closure would then write the half-typed text over the picked name.
  const now = useRef({ chosen, q });
  now.current = { chosen, q };
  const set = (next: string[]) => {
    now.current.chosen = next;
    props.onChange(next.join(", "));
  };
  const add = (names: string[]) => {
    const cur = now.current.chosen;
    const fresh = names.filter((n) => !cur.some((c) => c.toLowerCase() === n.toLowerCase()));
    if (fresh.length) set([...cur, ...fresh]);
    now.current.q = "";
    setQ("");
    k.setCursor(0);
  };
  const k = useCursor(rows.length, open, setOpen, (i) => {
    const o = i === null ? undefined : rows[i];
    add(o ? [o.value] : split(q));
  });

  return (
    <Field label={props.label} {...(props.hint ? { hint: props.hint } : {})}>
      {(id) => (
        <div className="sd-combo">
          {/* biome-ignore lint/a11y/useKeyWithClickEvents: focuses the input, which has the keys */}
          <div className="sd-people" onClick={() => input.current?.focus()}>
            {chosen.map((c) => {
              const info = seen.get(c.toLowerCase());
              const missing = info === false;
              return (
                <span
                  key={c}
                  className={missing ? "sd-person sd-person-missing" : "sd-person"}
                  title={missing ? t("combo.notMember", { name: c }) : info || c}
                >
                  {missing ? <AlertTriangle className="sd-icon" /> : null}
                  <span className="sd-person-user">{c}</span>
                  {info ? <span className="sd-person-name">{info}</span> : null}
                  <button
                    type="button"
                    className="sd-person-x"
                    aria-label={t("combo.remove", { name: c })}
                    onClick={(e) => {
                      e.stopPropagation();
                      set(chosen.filter((x) => x !== c));
                    }}
                  >
                    <X className="sd-icon" />
                  </button>
                </span>
              );
            })}
            <input
              ref={input}
              id={id}
              className="sd-people-input sd-mono"
              role="combobox"
              aria-expanded={open && !!props.load}
              aria-controls={listId}
              aria-autocomplete="list"
              aria-activedescendant={open && rows[k.cursor] ? `${listId}-${k.cursor}` : undefined}
              value={q}
              placeholder={chosen.length ? "" : props.load ? t("combo.searchPeople") : (props.idle ?? "")}
              spellCheck={false}
              autoComplete="off"
              onChange={(e) => {
                const v = e.target.value;
                // A comma or space ends a name: pasting "ana, bao" adds both.
                if (/[\s,]/.test(v)) add(split(v));
                else {
                  setQ(v);
                  setOpen(true);
                  k.setCursor(0);
                }
              }}
              onFocus={() => setOpen(true)}
              onBlur={() => {
                setOpen(false);
                const left = now.current.q;
                if (left.trim()) add(split(left));
              }}
              onKeyDown={(e) => {
                if (e.key === "Backspace" && !q && chosen.length) set(now.current.chosen.slice(0, -1));
                else k.onKey(e);
              }}
            />
          </div>
          {open && props.load ? (
            <Menu
              id={listId}
              rows={rows}
              cursor={k.cursor}
              setCursor={k.setCursor}
              pick={(o) => add([o.value])}
              status={statusOf(t, s, q ? t("combo.noPeople", { q }) : t("combo.everyonePicked"))}
              mono
            />
          ) : null}
        </div>
      )}
    </Field>
  );
}
