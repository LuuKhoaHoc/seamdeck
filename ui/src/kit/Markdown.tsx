import { type ReactNode, Fragment } from "react";

/**
 * Markdown from trackers, rendered as React elements only. No HTML string is ever injected (raw
 * tags in a description show as text), and only http(s) links are live: tracker content cannot
 * run script in a host page (accepted-risk defence, docs/plan/p1.md).
 */
export function Markdown({ text, onLink }: { text: string; onLink: (url: string) => void }) {
  const blocks = parseBlocks(text.replace(/\r\n?/g, "\n"));
  if (!blocks.length) return null;
  return <div className="sd-md">{blocks.map((b, i) => renderBlock(b, i, onLink))}</div>;
}

type Block =
  | { kind: "code"; lang: string; text: string }
  | { kind: "heading"; level: number; text: string }
  | { kind: "list"; ordered: boolean; items: Array<{ text: string; checked: boolean | null }> }
  | { kind: "quote"; text: string }
  | { kind: "rule" }
  | { kind: "para"; text: string };

function parseBlocks(src: string): Block[] {
  const lines = src.split("\n");
  const out: Block[] = [];
  let i = 0;
  const item = /^\s*(?:([-*+])|(\d+)[.)])\s+(.*)$/;
  while (i < lines.length) {
    const line = lines[i] ?? "";
    const fence = /^\s*(```+|~~~+)\s*([\w+-]*)/.exec(line);
    if (fence) {
      const close = fence[1] ?? "```";
      const body: string[] = [];
      i++;
      while (i < lines.length && !(lines[i] ?? "").trim().startsWith(close)) body.push(lines[i++] ?? "");
      i++;
      out.push({ kind: "code", lang: fence[2] ?? "", text: body.join("\n") });
      continue;
    }
    if (!line.trim()) {
      i++;
      continue;
    }
    const h = /^(#{1,6})\s+(.*)$/.exec(line);
    if (h) {
      out.push({ kind: "heading", level: (h[1] ?? "#").length, text: h[2] ?? "" });
      i++;
      continue;
    }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) {
      out.push({ kind: "rule" });
      i++;
      continue;
    }
    if (/^\s*>/.test(line)) {
      const body: string[] = [];
      while (i < lines.length && /^\s*>/.test(lines[i] ?? "")) body.push((lines[i++] ?? "").replace(/^\s*>\s?/, ""));
      out.push({ kind: "quote", text: body.join("\n") });
      continue;
    }
    const first = item.exec(line);
    if (first) {
      const ordered = !first[1];
      const items: Array<{ text: string; checked: boolean | null }> = [];
      while (i < lines.length) {
        const m = item.exec(lines[i] ?? "");
        if (!m) {
          // a wrapped line continues the item before it
          const cont = lines[i] ?? "";
          if (cont.trim() && /^\s{2,}/.test(cont) && items.length) {
            const last = items[items.length - 1];
            if (last) last.text += ` ${cont.trim()}`;
            i++;
            continue;
          }
          break;
        }
        const task = /^\[([ xX])\]\s+(.*)$/.exec(m[3] ?? "");
        items.push(task ? { text: task[2] ?? "", checked: task[1] !== " " } : { text: m[3] ?? "", checked: null });
        i++;
      }
      out.push({ kind: "list", ordered, items });
      continue;
    }
    const para: string[] = [];
    while (i < lines.length) {
      const l = lines[i] ?? "";
      if (!l.trim() || /^(#{1,6})\s/.test(l) || /^\s*(```|~~~)/.test(l) || /^\s*>/.test(l) || item.test(l)) break;
      para.push(l);
      i++;
    }
    out.push({ kind: "para", text: para.join("\n") });
  }
  return out;
}

function renderBlock(b: Block, k: number, onLink: (url: string) => void): ReactNode {
  switch (b.kind) {
    case "code":
      return (
        <pre key={k} className="sd-md-code">
          <code>{b.text}</code>
        </pre>
      );
    case "heading": {
      const Tag = `h${Math.min(6, b.level + 2)}` as "h3";
      return <Tag key={k}>{inline(b.text, onLink)}</Tag>;
    }
    case "list": {
      const Tag = b.ordered ? "ol" : "ul";
      return (
        <Tag key={k}>
          {b.items.map((it, j) => (
            <li key={j} className={it.checked === null ? undefined : "sd-md-task"}>
              {it.checked === null ? null : <input type="checkbox" checked={it.checked} disabled readOnly />}
              {inline(it.text, onLink)}
            </li>
          ))}
        </Tag>
      );
    }
    case "quote":
      return <blockquote key={k}>{inline(b.text, onLink)}</blockquote>;
    case "rule":
      return <hr key={k} />;
    default:
      return <p key={k}>{inline(b.text, onLink)}</p>;
  }
}

const SAFE_URL = /^https?:\/\/[^\s<>"]+$/i;

/** Inline spans: `code`, **bold**, *em* / _em_, ~~strike~~, [text](url), bare URLs, line breaks. */
export function inline(text: string, onLink: (url: string) => void): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /(`+)([^`]+?)\1|\*\*([^*]+)\*\*|__([^_]+)__|~~([^~]+)~~|\*([^*\s][^*]*)\*|\b_([^_\s][^_]*)_\b|\[([^\]]+)\]\(([^)\s]+)\)|(https?:\/\/[^\s<>()]+[^\s<>().,;:!?'"])|\n/g;
  let last = 0;
  let n = 0;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    if (m.index > last) out.push(text.slice(last, m.index));
    last = m.index + m[0].length;
    const key = n++;
    if (m[2] != null) out.push(<code key={key}>{m[2]}</code>);
    else if (m[3] != null || m[4] != null) out.push(<strong key={key}>{inline(m[3] ?? m[4] ?? "", onLink)}</strong>);
    else if (m[5] != null) out.push(<s key={key}>{m[5]}</s>);
    else if (m[6] != null || m[7] != null) out.push(<em key={key}>{inline(m[6] ?? m[7] ?? "", onLink)}</em>);
    else if (m[8] != null) out.push(link(m[9] ?? "", m[8], key, onLink));
    else if (m[10] != null) out.push(link(m[10], m[10], key, onLink));
    else out.push(<br key={key} />);
  }
  if (last < text.length) out.push(text.slice(last));
  return out.map((x, i) => (typeof x === "string" ? <Fragment key={`t${i}`}>{x}</Fragment> : x));
}

function link(url: string, label: string, key: number, onLink: (url: string) => void): ReactNode {
  if (!SAFE_URL.test(url)) return <Fragment key={key}>{label}</Fragment>;
  return (
    <a
      key={key}
      href={url}
      rel="noopener noreferrer"
      target="_blank"
      onClick={(e) => {
        e.preventDefault();
        onLink(url);
      }}
    >
      {label}
    </a>
  );
}
