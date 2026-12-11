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
import type { ColumnTone } from "../work/board";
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

export function Label({ name, onRemove, removeLabel }: { name: string; onRemove?: () => void; removeLabel?: string }) {
  return (
    <span className="sd-label" title={name}>
      <span className="sd-label-dot" style={{ background: `oklch(0.66 0.15 ${hue(name)})` }} />
      <span>{name}</span>
      {onRemove ? (
        <button type="button" className="sd-label-x" aria-label={`${removeLabel ?? "Remove"} ${name}`} onClick={onRemove}>
          <CircleX className="sd-icon" />
        </button>
      ) : null}
    </span>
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
