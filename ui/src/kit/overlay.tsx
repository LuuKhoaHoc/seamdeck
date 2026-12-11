import { Check, CircleAlert, CircleCheck, X } from "lucide-react";
import { type ReactNode, createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState } from "react";

// ── Choice menu: a button that opens a filterable list (Linear's filter chips) ──

export interface Choice {
  value: string;
  label: string;
  count?: number;
  icon?: ReactNode;
}

export function ChoiceMenu(props: {
  /** The trigger's content. */
  trigger: ReactNode;
  triggerClass: string;
  triggerLabel: string;
  choices: Choice[];
  selected: string | null;
  onPick: (value: string) => void;
  searchPlaceholder: string;
  emptyText: string;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [active, setActive] = useState(0);
  const wrap = useRef<HTMLDivElement>(null);
  const listId = useId();

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => wrap.current?.contains(e.target as Node) || setOpen(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  const shown = useMemo(() => {
    const n = q.trim().toLowerCase();
    return n ? props.choices.filter((c) => c.label.toLowerCase().includes(n)) : props.choices;
  }, [props.choices, q]);

  const pick = (v: string) => {
    props.onPick(v);
    setOpen(false);
    setQ("");
  };

  return (
    <div className="sd-pop-wrap" ref={wrap}>
      <button
        type="button"
        className={props.triggerClass}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={props.triggerLabel}
        onClick={() => {
          setOpen(!open);
          setActive(0);
        }}
      >
        {props.trigger}
      </button>
      {open ? (
        <div className="sd-pop">
          <input
            className="sd-pop-search"
            autoFocus
            value={q}
            placeholder={props.searchPlaceholder}
            aria-controls={listId}
            onChange={(e) => {
              setQ(e.target.value);
              setActive(0);
            }}
            onKeyDown={(e) => {
              if (e.key === "Escape") setOpen(false);
              else if (e.key === "ArrowDown") setActive((a) => Math.min(a + 1, shown.length - 1));
              else if (e.key === "ArrowUp") setActive((a) => Math.max(a - 1, 0));
              else if (e.key === "Enter" && shown[active]) pick(shown[active].value);
              else return;
              e.preventDefault();
            }}
          />
          <div className="sd-pop-list" role="listbox" id={listId}>
            {shown.length === 0 ? <div className="sd-pop-empty">{props.emptyText}</div> : null}
            {shown.map((c, i) => (
              <button
                key={c.value}
                type="button"
                role="option"
                aria-selected={c.value === props.selected}
                data-active={i === active}
                className="sd-pop-item"
                onMouseEnter={() => setActive(i)}
                onClick={() => pick(c.value)}
              >
                {c.icon}
                <span className="sd-nav-text">{c.label}</span>
                {c.count != null ? <span className="sd-nav-count">{c.count}</span> : null}
                <Check className="sd-icon sd-check" aria-hidden="true" />
              </button>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}

// ── Toasts ────────────────────────────────────────────────────────────────

interface Toast {
  id: number;
  kind: "ok" | "error";
  text: string;
}
type Notify = (text: string, kind?: Toast["kind"]) => void;
const ToastContext = createContext<Notify>(() => undefined);
export const useNotify = () => useContext(ToastContext);

export function ToastProvider({ children, closeLabel }: { children: ReactNode; closeLabel: string }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const next = useRef(0);
  const drop = useCallback((id: number) => setToasts((ts) => ts.filter((t) => t.id !== id)), []);
  const notify = useCallback<Notify>(
    (text, kind = "ok") => {
      const id = ++next.current;
      setToasts((ts) => [...ts.slice(-2), { id, kind, text }]);
      setTimeout(() => drop(id), kind === "error" ? 8000 : 3500);
    },
    [drop],
  );
  return (
    <ToastContext.Provider value={notify}>
      {children}
      <div className="sd-toasts" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`sd-toast sd-toast-${t.kind}`} role={t.kind === "error" ? "alert" : "status"}>
            {t.kind === "error" ? <CircleAlert className="sd-icon" /> : <CircleCheck className="sd-icon" />}
            <p>{t.text}</p>
            <button type="button" className="sd-btn sd-btn-ghost sd-btn-icon" aria-label={closeLabel} onClick={() => drop(t.id)}>
              <X className="sd-icon" />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

// ── Confirm dialog: protected focus for actions that cannot be undone ─────

export function Confirm(props: {
  open: boolean;
  title: string;
  children: ReactNode;
  confirmLabel: string;
  cancelLabel: string;
  kind?: "primary" | "merge" | "danger";
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (props.open && !d.open) {
      if (typeof d.showModal === "function") d.showModal();
      else d.setAttribute("open", "");
    }
    if (!props.open && d.open) {
      if (typeof d.close === "function") d.close();
      else d.removeAttribute("open");
    }
  }, [props.open]);
  return (
    <dialog
      ref={ref}
      className="sd-dialog"
      aria-label={props.title}
      onCancel={(e) => {
        e.preventDefault();
        props.onCancel();
      }}
    >
      {props.open ? (
        <>
          <div className="sd-dialog-body">
            <h2>{props.title}</h2>
            {props.children}
          </div>
          <div className="sd-row-end">
            <button type="button" className="sd-btn" onClick={props.onCancel}>
              {props.cancelLabel}
            </button>
            <button
              type="button"
              autoFocus
              className={`sd-btn sd-btn-${props.kind ?? "primary"}`}
              disabled={props.busy}
              onClick={props.onConfirm}
            >
              {props.confirmLabel}
            </button>
          </div>
        </>
      ) : null}
    </dialog>
  );
}
