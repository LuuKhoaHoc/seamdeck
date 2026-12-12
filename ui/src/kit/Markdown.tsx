import { marked } from "marked";
import { ImageViewer } from "./ImageViewer";
import { type ReactNode, createContext, createElement, useContext, useEffect, useMemo, useState } from "react";

/**
 * Tracker Markdown (GitLab / GitHub flavoured), rendered as React elements only. `marked` turns it
 * into HTML, the browser parses that into an inert document, and only an allow-list of tags and
 * attributes becomes React elements: no HTML string is ever injected, scripts and frames are
 * dropped, and only http(s) links are live (accepted-risk defence, docs/plan/p1.md).
 *
 * Images: an upload sits behind the tracker's sign-in, so it is fetched through core with the
 * connection's auth (`MarkdownContext`) and shown from a data: URL; a click opens it in the plugin's
 * viewer (annotate, copy, download). Anything else is a link.
 */
export interface MarkdownEnv {
  /** A data: URL for an image `src` of the item at `base`; null when it cannot be shown inline. */
  loadImage?: (src: string, base: string) => Promise<string | null>;
}
export const MarkdownContext = createContext<MarkdownEnv>({});

/**
 * `onTask`: task-list checkboxes become clickable and report (index, checked) in document order.
 * `taskCount` is how many task items the caller found in the source; when the rendered list
 * differs (a raw `<input>` in the text), every checkbox stays read-only rather than tick the
 * wrong line.
 */
export function Markdown({
  text,
  onLink,
  base = "",
  onTask,
  taskCount,
}: {
  text: string;
  onLink: (url: string) => void;
  base?: string;
  onTask?: (index: number, checked: boolean) => void;
  taskCount?: number;
}) {
  const env = useContext(MarkdownContext);
  const doc = useMemo(() => parse(text), [text]);
  if (!doc || !doc.body.childNodes.length) return null;
  const rendered = doc.body.querySelectorAll("li input[type=checkbox]").length;
  const live = onTask && (taskCount == null || taskCount === rendered) ? onTask : undefined;
  const ctx: Ctx = { onLink, base, env, task: { next: 0, on: live } };
  return <div className="sd-md">{children(doc.body, ctx, false)}</div>;
}

interface Ctx {
  onLink: (url: string) => void;
  base: string;
  env: MarkdownEnv;
  task: { next: number; on?: (index: number, checked: boolean) => void };
}

function parse(text: string): Document | null {
  const src = text.replace(/\r\n?/g, "\n").trim();
  if (!src) return null;
  let html: string;
  try {
    html = marked.parse(src, { gfm: true, breaks: true, async: false });
  } catch {
    html = "";
  }
  // DOMParser documents are inert: no script runs and no image loads while we walk them.
  return new DOMParser().parseFromString(`<body>${html}</body>`, "text/html");
}

const TAGS = new Set([
  "p", "br", "hr", "h1", "h2", "h3", "h4", "h5", "h6", "strong", "b", "em", "i", "s", "del", "ins", "u", "mark",
  "code", "pre", "kbd", "sup", "sub", "small", "blockquote", "ul", "ol", "li", "table", "thead", "tbody", "tfoot",
  "tr", "th", "td", "details", "summary", "dl", "dt", "dd", "a", "img", "input", "span", "div",
]);
const DROP = new Set([
  "script", "style", "iframe", "frame", "frameset", "object", "embed", "applet", "form", "textarea", "select",
  "option", "button", "svg", "math", "link", "meta", "base", "noscript", "template", "canvas", "audio", "video",
  "source", "track", "head", "title",
]);
const VOID = new Set(["br", "hr", "img", "input"]);

function children(el: Element, ctx: Ctx, inCode: boolean): ReactNode[] {
  return [...el.childNodes].map((n, i) => node(n, i, ctx, inCode));
}

function node(n: Node, key: number, ctx: Ctx, inCode: boolean): ReactNode {
  if (n.nodeType === Node.TEXT_NODE) return inCode ? n.nodeValue : refs(n.nodeValue ?? "", key, ctx);
  if (n.nodeType !== Node.ELEMENT_NODE) return null;
  const el = n as Element;
  const tag = el.tagName.toLowerCase();
  if (DROP.has(tag)) return null;
  const code = inCode || tag === "code" || tag === "pre";
  if (!TAGS.has(tag)) return <span key={key}>{children(el, ctx, code)}</span>;
  switch (tag) {
    case "a": {
      const href = absUrl(el.getAttribute("href") ?? "", ctx.base);
      const kids = children(el, ctx, true);
      if (!href) return <span key={key}>{kids}</span>;
      return (
        <a
          key={key}
          href={href}
          rel="noopener noreferrer"
          target="_blank"
          onClick={(e) => {
            e.preventDefault();
            ctx.onLink(href);
          }}
        >
          {kids}
        </a>
      );
    }
    case "img":
      return <MdImage key={key} src={el.getAttribute("src") ?? ""} alt={el.getAttribute("alt") ?? ""} ctx={ctx} />;
    case "input": {
      if (el.getAttribute("type") !== "checkbox") return null;
      const checked = el.hasAttribute("checked");
      if (!el.closest("li")) return <input key={key} type="checkbox" checked={checked} disabled readOnly />;
      const index = ctx.task.next++;
      const on = ctx.task.on;
      return on ? (
        <input key={key} type="checkbox" className="sd-md-tick" checked={checked} onChange={(e) => on(index, e.target.checked)} />
      ) : (
        <input key={key} type="checkbox" checked={checked} disabled readOnly />
      );
    }
    case "li": {
      const task = el.querySelector(":scope > input[type=checkbox], :scope > p > input[type=checkbox]");
      return (
        <li key={key} className={task ? "sd-md-task" : undefined}>
          {children(el, ctx, code)}
        </li>
      );
    }
    case "th":
    case "td": {
      const align = el.getAttribute("align");
      const cls = align && /^(left|right|center)$/.test(align) ? `sd-md-${align}` : undefined;
      return createElement(tag, { key, className: cls }, ...children(el, ctx, code));
    }
    case "pre":
      return (
        <pre key={key} className="sd-md-code">
          {children(el, ctx, true)}
        </pre>
      );
    case "details":
      return (
        <details key={key} open={el.hasAttribute("open") || undefined}>
          {children(el, ctx, code)}
        </details>
      );
    case "table":
      return (
        <div key={key} className="sd-md-table">
          <table>{children(el, ctx, code)}</table>
        </div>
      );
    default:
      return VOID.has(tag) ? createElement(tag, { key }) : createElement(tag, { key }, ...children(el, ctx, code));
  }
}

/** http(s) only; a tracker-relative path resolves against the item's web URL. */
export function absUrl(href: string, base: string): string | null {
  if (!href) return null;
  try {
    const u = new URL(href, base || undefined);
    return /^https?:$/.test(u.protocol) ? u.href : null;
  } catch {
    return null;
  }
}

/** The project's web URL from an item's: `https://h/g/p/-/issues/1` → `https://h/g/p`. */
export const projectUrl = (base: string) => (base.includes("/-/") ? base.slice(0, base.indexOf("/-/")) : "");

const REF = /(^|[\s(\[])((?:[\w.-]+\/)*[\w.-]+)?([#!])(\d+)\b|(^|[\s(\[])@([\w.-]*\w)/g;

/** GitLab references in plain text: `#12`, `!34`, `group/project#12` become links; `@user` is marked. */
function refs(text: string, key: number, ctx: Ctx): ReactNode {
  const home = projectUrl(ctx.base);
  if (!home || !/[#!@]/.test(text)) return text;
  const origin = new URL(home).origin;
  const out: ReactNode[] = [];
  let last = 0;
  REF.lastIndex = 0;
  for (let m = REF.exec(text); m; m = REF.exec(text)) {
    if (m[6] != null) {
      const start = m.index + (m[5] ?? "").length;
      out.push(
        text.slice(last, start),
        <span key={`${key}-${start}`} className="sd-md-mention">
          @{m[6]}
        </span>,
      );
      last = m.index + m[0].length;
      continue;
    }
    const path = m[2];
    // a bare `proj#12` is ambiguous (which group?); only a full path or the item's own project.
    if (path && !path.includes("/")) continue;
    const start = m.index + (m[1] ?? "").length;
    const url = `${path ? `${origin}/${path}` : home}/-/${m[3] === "#" ? "issues" : "merge_requests"}/${m[4]}`;
    out.push(
      text.slice(last, start),
      <a
        key={`${key}-${start}`}
        href={url}
        className="sd-md-ref"
        rel="noopener noreferrer"
        target="_blank"
        onClick={(e) => {
          e.preventDefault();
          ctx.onLink(url);
        }}
      >
        {`${path ?? ""}${m[3]}${m[4]}`}
      </a>,
    );
    last = m.index + m[0].length;
  }
  if (!out.length) return text;
  out.push(text.slice(last));
  return <span key={key}>{out}</span>;
}

function MdImage({ src, alt, ctx }: { src: string; alt: string; ctx: Ctx }) {
  const load = ctx.env.loadImage;
  const [url, setUrl] = useState<string | null | undefined>(() => (load ? undefined : null));
  const [viewing, setViewing] = useState(false);
  useEffect(() => {
    if (!load) return;
    let live = true;
    setUrl(undefined);
    load(src, ctx.base).then(
      (u) => live && setUrl(u),
      () => live && setUrl(null),
    );
    return () => {
      live = false;
    };
  }, [load, src, ctx.base]);
  const href = absUrl(src.startsWith("/uploads/") ? `${projectUrl(ctx.base)}${src}` : src, ctx.base);
  const open = (e: { preventDefault: () => void }) => {
    e.preventDefault();
    if (href) ctx.onLink(href);
  };
  if (url === undefined) return <span className="sd-md-img sd-md-img-wait sd-skeleton" role="img" aria-label={alt || "image"} />;
  if (!url)
    return href ? (
      <a className="sd-md-imglink" href={href} rel="noopener noreferrer" target="_blank" onClick={open}>
        {alt || href.split("/").pop()}
      </a>
    ) : (
      <span className="sd-md-imglink">{alt}</span>
    );
  return (
    <>
      <a
        className="sd-md-img"
        href={href ?? undefined}
        rel="noopener noreferrer"
        target="_blank"
        title={alt}
        onClick={(e) => {
          // Viewed in place: the plugin's own viewer, not a browser tab.
          e.preventDefault();
          setViewing(true);
        }}
      >
        <img src={url} alt={alt} />
      </a>
      {viewing ? <ImageViewer src={url} alt={alt} href={href} onOpenOriginal={ctx.onLink} onClose={() => setViewing(false)} /> : null}
    </>
  );
}
