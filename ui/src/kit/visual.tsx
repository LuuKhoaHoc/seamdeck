import {
  CircleCheck,
  CircleDashed,
  CirclePause,
  CircleSlash,
  CircleX,
  GitMerge,
  GitPullRequest,
  GitPullRequestClosed,
  GitPullRequestDraft,
  LoaderCircle,
  type LucideIcon,
} from "lucide-react";
import { createContext, useContext } from "react";
import type { ColumnTone } from "../work/board";
import type { Priority, StatusKind } from "../work/model";
import type { Tone } from "../work/review";

/** Twelve hues far enough apart to tell label dots and avatars apart; a name always maps to the same one. */
const HUES = [212, 152, 32, 280, 348, 186, 56, 246, 12, 122, 312, 84];
export function hue(s: string): number {
  let h = 0;
  for (const c of s) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return HUES[h % HUES.length] ?? 212;
}

export function Avatar({ name }: { name: string }) {
  const parts = name.replace(/[^\p{L}\p{N}\s._-]/gu, "").split(/[\s._-]+/).filter(Boolean);
  const initials = ((parts[0]?.[0] ?? "?") + (parts[1]?.[0] ?? "")).slice(0, 2);
  return (
    <span className="sd-avatar" title={name} style={{ background: `oklch(0.5 0.11 ${hue(name)})` }}>
      {initials}
    </span>
  );
}

export function Avatars({ names, max = 3 }: { names: string[]; max?: number }) {
  if (!names.length) return null;
  return (
    <span className="sd-avatars" title={names.join(", ")}>
      {names.slice(0, max).map((n) => (
        <Avatar key={n} name={n} />
      ))}
    </span>
  );
}

/** Label name → colour the tracker gave it; empty when the tracker has none or was not asked. */
export const LabelColors = createContext<Map<string, string>>(new Map());

export function Label({ name, text, onRemove, removeLabel }: { name: string; text?: string; onRemove?: () => void; removeLabel?: string }) {
  const color = useContext(LabelColors).get(name);
  return (
    <span className="sd-label" title={name}>
      <span className="sd-label-dot" style={{ background: color ?? `oklch(0.66 0.15 ${hue(name)})` }} />
      <span>{text ?? name}</span>
      {onRemove ? (
        <button type="button" className="sd-label-x" aria-label={`${removeLabel ?? "Remove"} ${name}`} onClick={onRemove}>
          <CircleX className="sd-icon" />
        </button>
      ) : null}
    </span>
  );
}

/** A dot in the label's colour: group headings by label scope. */
export function LabelDot({ name }: { name: string }) {
  const color = useContext(LabelColors).get(name);
  return <span className="sd-label-dot" style={{ background: color ?? `oklch(0.66 0.15 ${hue(name)})` }} />;
}

/** How much of the ring a status fills, Linear-style. */
const KIND_FILL: Record<StatusKind, number> = { backlog: 0, todo: 0, progress: 0.5, rework: 0.35, review: 0.75, blocked: 0, paused: 0, done: 1, cancelled: 1 };
const KIND_TONE: Record<StatusKind, string> = {
  backlog: "idle",
  todo: "idle",
  progress: "warn",
  rework: "bad",
  review: "ok",
  blocked: "bad",
  paused: "idle",
  done: "merged",
  cancelled: "idle",
};

/** Issue status as a ring: dashed (backlog), empty (todo), partly filled (doing, review), struck (blocked), check (done), cross (cancelled). */
export function StatusIcon({ kind, title, size = 14 }: { kind: StatusKind; title?: string; size?: number }) {
  const fill = KIND_FILL[kind];
  const r = 3.75;
  const a = fill * 2 * Math.PI;
  const x = 7 + r * Math.sin(a);
  const y = 7 - r * Math.cos(a);
  return (
    <svg className={`sd-glyph sd-tone-${KIND_TONE[kind]}`} width={size} height={size} viewBox="0 0 14 14" role={title ? "img" : undefined} aria-label={title} aria-hidden={title ? undefined : true}>
      {title ? <title>{title}</title> : null}
      {kind === "done" || kind === "cancelled" ? (
        <>
          <circle cx="7" cy="7" r="6.25" fill="currentColor" />
          {kind === "done" ? (
            <path d="M4.3 7.2l1.8 1.8 3.6-3.8" fill="none" stroke="var(--sd-bg)" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
          ) : (
            <path d="M5 5l4 4M9 5l-4 4" stroke="var(--sd-bg)" strokeWidth="1.5" strokeLinecap="round" />
          )}
        </>
      ) : (
        <>
          <circle cx="7" cy="7" r="5.75" fill="none" stroke="currentColor" strokeWidth="1.5" strokeDasharray={kind === "backlog" ? "2 2" : undefined} />
          {fill > 0 && fill < 1 ? <path d={`M7 7V${7 - r}A${r} ${r} 0 ${fill > 0.5 ? 1 : 0} 1 ${x.toFixed(2)} ${y.toFixed(2)}z`} fill="currentColor" /> : null}
          {kind === "blocked" ? <path d="M4.6 9.4l4.8-4.8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" /> : null}
          {kind === "paused" ? <path d="M5.75 5v4M8.25 5v4" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" /> : null}
        </>
      )}
    </svg>
  );
}

/** Priority as bars (Linear): urgent is a filled square with "!", none is three dashes. */
export function PriorityIcon({ level, title }: { level: Priority; title?: string }) {
  return (
    <svg className={level === 0 ? "sd-glyph sd-prio sd-tone-bad" : "sd-glyph sd-prio"} width="14" height="14" viewBox="0 0 14 14" role={title ? "img" : undefined} aria-label={title} aria-hidden={title ? undefined : true}>
      {title ? <title>{title}</title> : null}
      {level === 0 ? (
        <>
          <rect x="1" y="1" width="12" height="12" rx="3" fill="currentColor" />
          <path d="M7 4v3.6M7 9.6v.2" stroke="var(--sd-bg)" strokeWidth="1.6" strokeLinecap="round" />
        </>
      ) : level === 4 ? (
        <path d="M2.5 7h2M6 7h2M9.5 7h2" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" opacity="0.6" />
      ) : (
        [0, 1, 2].map((i) => (
          <rect key={i} x={2 + i * 3.6} y={9 - i * 2.5} width="2.4" height={3 + i * 2.5} rx="0.6" fill="currentColor" opacity={i < 4 - level ? 1 : 0.28} />
        ))
      )}
    </svg>
  );
}

const GLYPH_TONE: Record<ColumnTone, string> = { idle: "idle", active: "warn", review: "ok", blocked: "bad", done: "merged" };

/** Linear-style issue status: empty ring, half (doing), three quarters (review), struck (blocked), check (done). */
export function IssueGlyph({ tone, size = 14 }: { tone: ColumnTone; size?: number }) {
  const cls = `sd-glyph sd-tone-${GLYPH_TONE[tone]}`;
  return (
    <svg className={cls} width={size} height={size} viewBox="0 0 14 14" aria-hidden="true">
      {tone === "done" ? (
        <>
          <circle cx="7" cy="7" r="6.25" fill="currentColor" />
          <path d="M4.3 7.2l1.8 1.8 3.6-3.8" fill="none" stroke="var(--sd-bg)" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </>
      ) : (
        <>
          <circle cx="7" cy="7" r="5.75" fill="none" stroke="currentColor" strokeWidth="1.5" />
          {tone === "active" ? <path d="M7 3.25a3.75 3.75 0 0 1 0 7.5z" fill="currentColor" /> : null}
          {tone === "review" ? <path d="M7 3.25a3.75 3.75 0 1 1 -3.75 3.75H7z" fill="currentColor" /> : null}
          {tone === "blocked" ? <path d="M4.6 9.4l4.8-4.8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" /> : null}
        </>
      )}
    </svg>
  );
}

const toneClass = (t: Tone) => `sd-tone-${t}`;

/** GitHub-style MR state icon. */
export function MrGlyph({ state, draft, tone }: { state: string; draft: boolean; tone: Tone }) {
  const [Icon, cls]: [LucideIcon, string] =
    state === "merged"
      ? [GitMerge, "sd-tone-merged"]
      : state === "closed"
        ? [GitPullRequestClosed, "sd-tone-bad"]
        : draft
          ? [GitPullRequestDraft, "sd-tone-idle"]
          : [GitPullRequest, tone === "bad" ? "sd-tone-bad" : "sd-tone-ok"];
  return <Icon className={`sd-icon ${cls}`} aria-hidden="true" />;
}

export function PipeGlyph({ status, tone }: { status: string; tone: Tone }) {
  const Icon: LucideIcon =
    status === "success"
      ? CircleCheck
      : status === "failed"
        ? CircleX
        : status === "running"
          ? LoaderCircle
          : status === "manual"
            ? CirclePause
            : status === "canceled" || status === "skipped"
              ? CircleSlash
              : CircleDashed;
  return <Icon className={`sd-icon ${toneClass(tone)}`} aria-label={status} />;
}
