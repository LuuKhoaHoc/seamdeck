import { Check, Copy, ExternalLink, Maximize2, MessageSquarePlus, Minimize2, X } from "lucide-react";
import { type ReactNode, createContext, useContext, useEffect, useState } from "react";
import { useHost } from "../../host/context";
import { type MessageKey, type Translate, useT } from "../../i18n";
import { en } from "../../i18n/en";
import { Markdown } from "../../kit/Markdown";
import { useNotify } from "../../kit/overlay";
import { Avatar } from "../../kit/visual";
import { ago } from "../board";
import { type Thread, chatDraft } from "../issues";

const known = (k: string): k is MessageKey => k in en;

/** A tracker status in words: the catalog's when there is one, else GitLab's own, de-underscored. */
export const statusText = (t: Translate, prefix: "mr.status" | "pipe.status", s: string): string => {
  const k = `${prefix}.${s}`;
  return known(k) ? t(k) : s.replace(/_/g, " ");
};

export const errText = (e: unknown): string => (e instanceof Error ? e.message : String(e));

export const shortDate = (iso: string | null | undefined): string => {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isFinite(d.getTime()) ? d.toLocaleDateString(undefined, { dateStyle: "medium" }) : "";
};

export const fullDate = (iso: string | null | undefined): string => {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isFinite(d.getTime()) ? d.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : "";
};

/** Whether the detail takes the whole page (true) or sits beside the list. */
export const DetailMode = createContext<{ expanded: boolean; toggle: () => void }>({ expanded: false, toggle: () => undefined });

/** Header, optional tabs, scrolling body and an optional footer; Escape closes. Beside the list, or the full page. */
export function DrawerShell(props: {
  label: string;
  item: { key: string; title: string; url: string };
  onClose: () => void;
  children: ReactNode;
  foot?: ReactNode;
  tabs?: ReactNode;
  crumb?: ReactNode;
}) {
  const t = useT();
  const host = useHost();
  const mode = useContext(DetailMode);
  const notify = useNotify();
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !document.querySelector("dialog[open]")) props.onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [props.onClose]);

  const share = async () => {
    const text = chatDraft(props.item);
    if (host.addToChat) {
      await host.addToChat(text);
      notify(t("drawer.added"));
    } else {
      await navigator.clipboard?.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    }
  };

  return (
    <>
    <div className="sd-drawer-scrim" onClick={props.onClose} />
    <aside className="sd-drawer" data-expanded={mode.expanded || undefined} aria-label={props.label}>
      <header className="sd-drawer-head">
        {props.crumb ?? <span className="sd-key">{props.item.key}</span>}
        <span className="sd-toolbar-gap" />
        <button
          type="button"
          className="sd-btn sd-btn-ghost sd-btn-icon"
          title={host.addToChat ? t("drawer.addToChat") : copied ? t("drawer.copied") : t("drawer.copy")}
          aria-label={host.addToChat ? t("drawer.addToChat") : t("drawer.copy")}
          onClick={() => void share()}
        >
          {host.addToChat ? <MessageSquarePlus className="sd-icon" /> : copied ? <Check className="sd-icon" /> : <Copy className="sd-icon" />}
        </button>
        {props.item.url ? (
          <button
            type="button"
            className="sd-btn sd-btn-ghost sd-btn-icon"
            title={t("drawer.open")}
            aria-label={t("drawer.open")}
            onClick={() => host.openUrl(props.item.url, true)}
          >
            <ExternalLink className="sd-icon" />
          </button>
        ) : null}
        <button
          type="button"
          className="sd-btn sd-btn-ghost sd-btn-icon sd-hide-narrow"
          title={mode.expanded ? t("drawer.collapse") : t("drawer.expand")}
          aria-label={mode.expanded ? t("drawer.collapse") : t("drawer.expand")}
          aria-pressed={mode.expanded}
          onClick={mode.toggle}
        >
          {mode.expanded ? <Minimize2 className="sd-icon" /> : <Maximize2 className="sd-icon" />}
        </button>
        <button type="button" className="sd-btn sd-btn-ghost sd-btn-icon" title={t("drawer.close")} aria-label={t("drawer.close")} onClick={props.onClose}>
          <X className="sd-icon" />
        </button>
      </header>
      {props.tabs ? <div className="sd-drawer-tabs">{props.tabs}</div> : null}
      <div className="sd-drawer-body">
        <div className="sd-drawer-inner">{props.children}</div>
      </div>
      {props.foot ? <footer className="sd-drawer-foot">{props.foot}</footer> : null}
    </aside>
    </>
  );
}

export function Prop({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </>
  );
}

/** Comment threads, oldest first; a diff thread shows its file:line. */
export function Threads({ threads, loading }: { threads: Thread[]; loading: boolean }) {
  const t = useT();
  const host = useHost();
  if (loading) return <div className="sd-skeleton sd-skeleton-block" />;
  if (!threads.length) return <p className="sd-muted">{t("drawer.noActivity")}</p>;
  return (
    <>
      {threads.map((th) => (
        <div key={th.id} className="sd-thread">
          {th.file ? (
            <div className="sd-thread-file">
              <span>{th.file}</span>
              {th.resolvable && th.resolved ? <span className="sd-tone-ok">{t("drawer.resolved")}</span> : null}
            </div>
          ) : null}
          {th.notes.map((n) => (
            <div key={n.id} className="sd-note">
              <Avatar name={n.author || n.name} />
              <div>
                <div className="sd-note-head">
                  <strong>{n.name || n.author}</strong>
                  <span title={fullDate(n.createdAt)}>{ago(n.createdAt)}</span>
                  {n.edited ? <span>· {t("drawer.edited")}</span> : null}
                </div>
                <Markdown text={n.body} onLink={(u) => host.openUrl(u, true)} />
              </div>
            </div>
          ))}
        </div>
      ))}
    </>
  );
}

/** Comment box: Ctrl+Enter posts. Only rendered when the host may write (AC-W02). */
export function Composer({ onPost }: { onPost: (body: string) => Promise<void> }) {
  const t = useT();
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const post = async () => {
    if (!body.trim() || busy) return;
    setBusy(true);
    try {
      await onPost(body.trim());
      setBody("");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="sd-composer">
      <textarea
        className="sd-textarea"
        aria-label={t("drawer.comment")}
        placeholder={t("drawer.commentPlaceholder")}
        value={body}
        onChange={(e) => setBody(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
            e.preventDefault();
            void post();
          }
        }}
      />
      <div className="sd-row-end">
        <button type="button" className="sd-btn sd-btn-primary" disabled={!body.trim() || busy} onClick={() => void post()}>
          {t("drawer.comment")} <span className="sd-kbd">Ctrl ↵</span>
        </button>
      </div>
    </div>
  );
}
