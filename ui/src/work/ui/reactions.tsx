import { SmilePlus } from "lucide-react";
import { type ReactNode, createContext, useCallback, useContext, useEffect, useId, useRef, useState } from "react";
import { useT } from "../../i18n";
import { useNotify } from "../../kit/overlay";
import type { Choice, Reaction, ReactionClient } from "../reactions";

/** Reactions of one drawer: what each subject has, and how to toggle one. */
export interface ReactState {
  get(subject: string | undefined): Reaction[] | undefined;
  toggle(subject: string, choice: Choice): void;
  palette: Choice[];
  write: boolean;
}

const errText = (e: unknown): string => (e instanceof Error ? e.message : String(e));

export const ReactCtx = createContext<ReactState | null>(null);

/** Load every subject's reactions in one request; toggles are optimistic, rolled back on error. */
export function useReactions(client: ReactionClient | null, subjects: Array<string | undefined>, write: boolean): ReactState | null {
  const t = useT();
  const notify = useNotify();
  const [map, setMap] = useState<Map<string, Reaction[]>>(new Map());
  const list = subjects.filter((s): s is string => !!s);
  const key = list.join("|");
  useEffect(() => {
    if (!client || !list.length) return;
    let live = true;
    client.load(list).then(
      (m) => live && setMap(m),
      () => undefined, // reactions are extra: the drawer works without them
    );
    return () => {
      live = false;
    };
  }, [client, key]); // eslint-disable-line react-hooks/exhaustive-deps

  const toggle = useCallback(
    (subject: string, c: Choice) => {
      if (!client) return;
      const before = map.get(subject) ?? [];
      const current = before.find((r) => r.name === c.name);
      const on = !current?.mine;
      const next = on
        ? current
          ? before.map((r) => (r === current ? { ...r, count: r.count + 1, mine: true } : r))
          : [...before, { name: c.name, emoji: c.emoji, count: 1, mine: true }]
        : before.map((r) => (r === current ? { ...r, count: r.count - 1, mine: false } : r)).filter((r) => r.count > 0);
      setMap((m) => new Map(m).set(subject, next));
      client
        .toggle(subject, c.name, on, current)
        .then(() => client.load([subject]))
        .then(
          (m) => setMap((old) => new Map(old).set(subject, m.get(subject) ?? next)),
          (e) => {
            setMap((m) => new Map(m).set(subject, before));
            notify(t("react.failed", { message: errText(e) }), "error");
          },
        );
    },
    [client, map, notify, t],
  );
  if (!client) return null;
  return { get: (s) => (s ? map.get(s) : undefined), toggle, palette: client.palette, write };
}

/** A small button that opens a grid of emoji (a top-layer popover: never clipped by the drawer). */
export function EmojiPicker(props: { choices: Choice[]; onPick: (c: Choice) => void; label: string; icon?: ReactNode; className?: string }) {
  const pop = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const id = useId();
  const open = () => {
    const el = pop.current;
    const b = btn.current;
    if (!el || !b || typeof el.showPopover !== "function") return;
    let shown = false;
    try {
      shown = el.matches(":popover-open");
    } catch {
      // an engine without popovers: showPopover is missing too, handled above
    }
    if (shown) return el.hidePopover();
    el.showPopover();
    const r = b.getBoundingClientRect();
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    const below = r.bottom + 6 + h <= window.innerHeight;
    el.style.left = `${Math.max(8, Math.min(r.left, window.innerWidth - w - 8))}px`;
    el.style.top = `${below ? r.bottom + 6 : Math.max(8, r.top - 6 - h)}px`;
    el.querySelector<HTMLButtonElement>("button")?.focus();
    // Placed once against the button: a scroll would leave it floating elsewhere, so close.
    const close = () => el.hidePopover?.();
    window.addEventListener("scroll", close, { capture: true, once: true });
    const done = (e: Event) => {
      if ((e as ToggleEvent).newState !== "closed") return; // the toggle event of this opening
      window.removeEventListener("scroll", close, { capture: true });
      el.removeEventListener("toggle", done);
    };
    el.addEventListener("toggle", done);
  };
  return (
    <>
      <button ref={btn} type="button" className={props.className ?? "sd-btn sd-btn-ghost sd-btn-icon"} aria-label={props.label} title={props.label} aria-haspopup="true" aria-controls={id} onClick={open}>
        {props.icon ?? <SmilePlus size={15} aria-hidden />}
      </button>
      <div ref={pop} id={id} popover="auto" className="sd-emoji-pop" role="menu" aria-label={props.label}>
        {props.choices.map((c) => (
          <button
            key={c.name}
            type="button"
            role="menuitem"
            className="sd-emoji-cell"
            title={c.name.toLowerCase().replace(/_/g, " ")}
            aria-label={c.name.toLowerCase().replace(/_/g, " ")}
            onClick={() => {
              pop.current?.hidePopover?.();
              props.onPick(c);
              btn.current?.focus();
            }}
          >
            {c.emoji}
          </button>
        ))}
      </div>
    </>
  );
}

/** The reactions under an issue, a merge request or a comment, and the button to add one. */
export function ReactionBar({ subject }: { subject?: string }) {
  const t = useT();
  const ctx = useContext(ReactCtx);
  if (!ctx || !subject) return null;
  const list = ctx.get(subject) ?? [];
  if (!list.length && !ctx.write) return null;
  return (
    <div className="sd-reactions">
      {list.map((r) => (
        <button
          key={r.name}
          type="button"
          className="sd-react"
          aria-pressed={r.mine}
          disabled={!ctx.write}
          title={t(r.mine ? "react.undo" : "react.add", { name: r.name.toLowerCase().replace(/_/g, " ") })}
          onClick={() => ctx.toggle(subject, r)}
        >
          <span>{r.emoji}</span>
          <span className="sd-react-n">{r.count}</span>
        </button>
      ))}
      {ctx.write ? <EmojiPicker choices={ctx.palette} onPick={(c) => ctx.toggle(subject, c)} label={t("react.pick")} className="sd-react sd-react-add" /> : null}
    </div>
  );
}
