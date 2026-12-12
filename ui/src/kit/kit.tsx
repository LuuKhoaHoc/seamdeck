import { useId, type ReactNode } from "react";

/** Small form kit shared by every page. Styling comes from `styles.css` through `sd-*` classes. */

export function Field({ label, hint, children }: { label: string; hint?: string; children: (id: string) => ReactNode }) {
  const id = useId();
  return (
    <div className="sd-field">
      <label htmlFor={id}>{label}</label>
      {children(id)}
      {hint ? <small className="sd-hint">{hint}</small> : null}
    </div>
  );
}

export function TextField(props: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  hint?: string;
  placeholder?: string;
  mono?: boolean;
  /** Suggestions: the id of a <datalist>. */
  list?: string;
  autoFocus?: boolean;
}) {
  return (
    <Field label={props.label} {...(props.hint ? { hint: props.hint } : {})}>
      {(id) => (
        <input
          id={id}
          className={props.mono ? "sd-input sd-mono" : "sd-input"}
          value={props.value}
          list={props.list}
          autoFocus={props.autoFocus}
          placeholder={props.placeholder}
          spellCheck={false}
          onChange={(e) => props.onChange(e.target.value)}
        />
      )}
    </Field>
  );
}

export function SelectField<T extends string>(props: {
  label: string;
  value: T;
  options: Array<{ value: T; label: string }>;
  onChange: (v: T) => void;
  hint?: string;
  disabled?: boolean;
}) {
  return (
    <Field label={props.label} {...(props.hint ? { hint: props.hint } : {})}>
      {(id) => (
        <select id={id} className="sd-input" value={props.value} disabled={props.disabled} onChange={(e) => props.onChange(e.target.value as T)}>
          {props.options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      )}
    </Field>
  );
}

export function Button(props: {
  children: ReactNode;
  onClick: () => void;
  kind?: "primary" | "danger" | "plain";
  disabled?: boolean;
  title?: string;
}) {
  return (
    <button
      type="button"
      className={`sd-btn sd-btn-${props.kind ?? "plain"}`}
      disabled={props.disabled}
      title={props.title}
      onClick={props.onClick}
    >
      {props.children}
    </button>
  );
}

export function Toggle(props: { label: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <label className="sd-toggle">
      <input
        type="checkbox"
        role="switch"
        aria-label={props.label}
        checked={props.checked}
        disabled={props.disabled}
        onChange={(e) => props.onChange(e.target.checked)}
      />
      <span aria-hidden="true" />
    </label>
  );
}

export function Notice({ kind, children }: { kind: "error" | "warn" | "info"; children: ReactNode }) {
  return (
    <div className={`sd-notice sd-notice-${kind}`} role={kind === "error" ? "alert" : "status"}>
      {children}
    </div>
  );
}

export const newId = (prefix: string): string => `${prefix}${crypto.randomUUID().replaceAll("-", "").slice(0, 10)}`;
