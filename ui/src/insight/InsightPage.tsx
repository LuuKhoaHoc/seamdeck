import type { Check } from "@schema/Check";
import type { Decision } from "@schema/Decision";
import type { Insight } from "@schema/Insight";
import type { OpenItem } from "@schema/OpenItem";
import {
  BookOpen,
  Bot,
  CircleHelp,
  ExternalLink,
  Files,
  Info,
  Link2,
  Lock,
  Play,
  User,
  ChevronDown,
  ChevronUp,
  ChevronRight,
  CircleAlert,
  CircleCheck,
  CircleDashed,
  CircleX,
  Download,
  FileText,
  FolderOpen,
  GitCommitHorizontal,
  Layers3,
  ListChecks,
  MessageSquarePlus,
  MoreHorizontal,
  Network,
  RefreshCw,
  Scale,
  Search,
  Server,
  Trash2,
  TriangleAlert,
} from "lucide-react";
import { type CSSProperties, type KeyboardEvent, type ReactNode, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { type FoundProject, coreApi } from "../core/api";
import { copyThen } from "../host/clipboard";
import { useHost } from "../host/context";
import { useHand } from "../kit/hand";
import { useT, uiLocale } from "../i18n";
import { Confirm, FilterMenu, MenuItem, MenuTitle, Popover, Tabs, useNotify } from "../kit/overlay";
import { ago } from "../work/board";
import { DiagramCard } from "./Diagram";
import { type TopicSummary, lastWrite, refreshOverview, useOverview } from "./overview";
import {
  BRIEF_WORDS,
  type Env,
  LAYERS,
  type ReadResult,
  type Shown,
  type StaleResult,
  type TopicFile,
  actorName,
  blockers,
  briefWords,
  checklist,
  count,
  has,
  insightApi,
  live,
  loadEnvs,
  missingEvidence,
  openItemsPrompt,
  reportCsv,
  reportMarkdown,
  saveEnvs,
  shortSha,
  shown,
  signature,
  supersededBy,
  verifyPrompt,
  writeChecksPrompt,
} from "./model";

/** AC-I09: a file the agent writes shows up in at most 5 s. */
const POLL = 4000;
const PROJECT_KEY = "seamdeck.insight.projects";

export type InsTab = "brief" | "checks" | "open" | "decisions" | "map";
const TABS: InsTab[] = ["brief", "checks", "open", "decisions", "map"];
const isTab = (s: string | null): s is InsTab => !!s && (TABS as string[]).includes(s);

export const topicTitle = (t: TopicFile): string => {
  const slug = t.dir.split("/").pop() ?? t.dir;
  const s = slug.replace(/[-_]+/g, " ").trim();
  return s ? s[0]?.toUpperCase() + s.slice(1) : t.insight.topic;
};

const isUrl = (s: string) => /^https?:\/\//i.test(s);
const fmtDay = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString(uiLocale(), { day: "numeric", month: "short" });
};
const fmtDate = (iso?: string) => {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString(uiLocale(), { dateStyle: "medium", timeStyle: "short" });
};

const ignoreProjectChanges = () => () => undefined;

export function useProject(): [string | null, (p: string | null) => void, string[]] {
  const host = useHost();
  const getProject = useCallback(() => host.project(), [host]);
  const openProject = useSyncExternalStore(host.onProjectChange ?? ignoreProjectChanges, getProject);
  // A desktop host has one open project; the web and MCP App hosts only suggest one, the page may switch.
  const fixed = host.capabilities.projectPicker ? null : openProject;
  const [recent, setRecent] = useState<string[]>(() => {
    let list: string[] = [];
    try {
      const v = JSON.parse(localStorage.getItem(PROJECT_KEY) ?? "[]");
      list = Array.isArray(v) ? v.filter((x) => typeof x === "string") : [];
    } catch {
      // a broken entry is ignored
    }
    const named = host.capabilities.projectPicker ? host.project() : null;
    return named ? [named, ...list.filter((x) => x !== named)] : list;
  });
  const pick = useCallback((p: string | null) => {
    setRecent((r) => {
      const next = p ? [p, ...r.filter((x) => x !== p)].slice(0, 8) : r.slice(1);
      localStorage.setItem(PROJECT_KEY, JSON.stringify(next));
      return next;
    });
  }, []);
  // A host that follows the agent (MCP App `cwd`) moves the page to the repository it now names.
  useEffect(() => {
    if (host.capabilities.projectPicker && openProject) pick(openProject);
  }, [host, openProject, pick]);
  return [fixed ?? recent[0] ?? null, pick, fixed ? [] : recent];
}

/** The last read per project, kept across page switches. */
const lastRead = new Map<string, ReadResult>();
export const resetInsightCache = () => lastRead.clear();

/** The Insight page: topics of one project, each as Brief, Checks, Open items, Decisions and Map. */
export function InsightPage(props: { params: URLSearchParams; setParams: (p: Record<string, string | null>, replace?: boolean) => void; lead: ReactNode; canDelete: boolean }) {
  const t = useT();
  const host = useHost();
  const [project, pickProject, recent] = useProject();
  const api = useMemo(() => (project ? insightApi(host, project) : null), [host, project]);
  const [res, setRes] = useState<ReadResult | null>(() => (project ? (lastRead.get(project) ?? null) : null));
  const [err, setErr] = useState<string | null>(null);
  const [stamp, setStamp] = useState("");
  const sig = useRef(res ? signature(res) : "");

  const tick = useCallback(async () => {
    if (!api) return;
    try {
      const r = await api.read();
      if (project) void refreshOverview(host, project, r).catch(() => undefined);
      const s = signature(r);
      if (project) lastRead.set(project, r);
      if (s !== sig.current) {
        sig.current = s;
        setRes(r);
        setStamp(String(Date.now()));
      }
      setErr(null);
    } catch (e) {
      setErr((e as Error).message);
    }
  }, [api, host, project]);

  // Back to Insight: the last read shows at once while a fresh one runs.
  useEffect(() => {
    const last = project ? lastRead.get(project) : undefined;
    sig.current = last ? signature(last) : "";
    setRes(last ?? null);
    setErr(null);
    void tick();
    const h = setInterval(() => document.visibilityState === "visible" && void tick(), POLL);
    return () => clearInterval(h);
  }, [tick]);

  const topics = res?.topics ?? [];
  const slug = props.params.get("topic");
  const topic = slug ? topics.find((x) => x.dir === slug) : undefined;
  const attn = props.params.get("attn") === "1";

  let body: ReactNode;
  if (!project || props.params.get("pick") === "1") {
    body = <ProjectPicker recent={recent} current={project} onPick={(p) => (pickProject(p), props.setParams({ pick: null, topic: null }))} />;
  } else if (!res) {
    body = err ? (
      <div className="sd-content">
        <div className="sd-state">
          <span className="sd-state-icon">
            <CircleAlert className="sd-icon sd-tone-bad" />
          </span>
          <h2>{t("ins.loadFailed")}</h2>
          <p>{err}</p>
          <button type="button" className="sd-btn" onClick={() => props.setParams({ pick: "1" })}>
            {t("ins.pickProject")}
          </button>
        </div>
      </div>
    ) : (
      <div className="sd-content">
        <div className="sd-skeleton sd-skeleton-block" />
      </div>
    );
  } else if (!topics.length && !res.errors.length) {
    body = (
      <div className="sd-content">
        <div className="sd-state">
          <span className="sd-state-icon">
            <BookOpen className="sd-icon" />
          </span>
          <h2>{t("ins.none")}</h2>
          <p>{t("ins.noneHint", { dir: res.root })}</p>
          <ErrorCards res={res} />
        </div>
      </div>
    );
  } else if (!topic) {
    body = <TopicsList attn={attn} open={(dir) => props.setParams({ topic: dir, attn: null, tab: null, q: null })} />;
  } else if (api) {
    body = (
      <Dossier
        key={topic.dir}
        api={api}
        project={project}
        topic={topic}
        res={res}
        stamp={stamp}
        params={props.params}
        setParams={props.setParams}
        canDelete={props.canDelete}
        onDeleted={() => void tick()}
      />
    );
  }

  return (
    <>
      <header className="sd-topbar sd-viewhead">
        {props.lead}
        <div className="sd-crumbs">
          <span className="sd-muted">{t("nav.insight")}</span>
          <ChevronRight className="sd-icon sd-icon-xs sd-muted" />
          {topic ? (
            <button type="button" className="sd-crumb-link" onClick={() => props.setParams({ topic: null, tab: null, item: null, q: null, st: null, flag: null })}>
              {t("nav.topics")}
            </button>
          ) : (
            <h1>{attn ? t("nav.attention") : t("nav.topics")}</h1>
          )}
          {topic ? <ChevronRight className="sd-icon sd-icon-xs sd-muted" /> : null}
        </div>
        {topic && topics.length ? (
          <>
            <Popover
              className="sd-viewpick"
              button={({ open, toggle }) => (
                <button type="button" className="sd-viewname" aria-expanded={open} aria-haspopup="menu" title={t("ins.switchTopic")} onClick={toggle}>
                  <span className="sd-ellipsis">{topicTitle(topic)}</span>
                  <ChevronDown className="sd-icon sd-icon-xs sd-muted" />
                </button>
              )}
            >
              {(close) => (
                <>
                  <MenuTitle>{t("ins.topicsHere")}</MenuTitle>
                  {topics.map((x) => {
                    const n = count(live(x.insight));
                    return (
                      <MenuItem key={x.dir} checked={x.dir === topic.dir} hint={`${n.pass}/${n.total}`} onClick={() => (close(), props.setParams({ topic: x.dir, tab: null, q: null }))}>
                        {topicTitle(x)}
                      </MenuItem>
                    );
                  })}
                </>
              )}
            </Popover>
          </>
        ) : null}
        <span className="sd-toolbar-gap" />
        {project ? (
          <button type="button" className="sd-btn sd-btn-ghost sd-ins-project" title={project} onClick={() => props.setParams({ pick: "1" })} disabled={!host.capabilities.projectPicker && !!host.project()}>
            <FolderOpen className="sd-icon" />
            <span className="sd-ellipsis">{project.split("/").filter(Boolean).pop()}</span>
          </button>
        ) : null}
        <button type="button" className="sd-btn sd-btn-ghost sd-btn-icon" aria-label={t("view.refresh")} title={t("view.refresh")} onClick={() => ((sig.current = ""), void tick())}>
          <RefreshCw className="sd-icon" />
        </button>
      </header>
      {res && err ? (
        <div className="sd-notice sd-notice-error sd-inset" role="alert">
          <p>{err}</p>
        </div>
      ) : null}
      {body}
    </>
  );
}

/** Rows shown before "show more": the path box below stays on screen. */
const PICKER_ROWS = 6;
const SOURCE_LABEL: Record<string, string> = { antigravity: "Antigravity", "claude-code": "Claude Code", codex: "Codex" };

function ProjectPicker(props: { recent: string[]; current: string | null; onPick: (p: string) => void }) {
  const t = useT();
  const host = useHost();
  const [v, setV] = useState(props.current ?? "");
  // `undefined` while asking, `[]` when no harness knows a repository (or the host cannot say).
  const [found, setFound] = useState<FoundProject[] | undefined>(undefined);
  useEffect(() => {
    let live = true;
    coreApi(host)
      .projects()
      .then((r) => live && setFound(r))
      .catch(() => live && setFound([]));
    return () => {
      live = false;
    };
  }, [host]);
  const [all, setAll] = useState(false);
  const shown = all ? (found ?? []) : (found ?? []).slice(0, PICKER_ROWS);
  const known = new Set((found ?? []).map((f) => f.path));
  const recent = props.recent.filter((p) => !known.has(p));
  return (
    <div className="sd-content">
      <form
        className="sd-state sd-ins-pick"
        onSubmit={(e) => {
          e.preventDefault();
          if (v.trim()) props.onPick(v.trim());
        }}
      >
        <span className="sd-state-icon">
          <FolderOpen className="sd-icon" />
        </span>
        <h2>{t("ins.pickProject")}</h2>
        <div className="sd-ins-pick-row">
          <input className="sd-input sd-mono" value={v} placeholder="/home/me/code/app" aria-label={t("ins.projectPath")} onChange={(e) => setV(e.target.value)} autoFocus={!found?.length} />
          <button type="submit" className="sd-btn sd-btn-primary" disabled={!v.trim().startsWith("/") && !/^[a-z]:\\/i.test(v.trim())}>
            {t("ins.open")}
          </button>
        </div>
        {found?.length ? (
          <>
            <p className="sd-ins-other">{t("ins.pickFound")}</p>
            <ul className="sd-ins-found" aria-label={t("ins.pickFound")}>
              {shown.map((f) => (
                <li key={f.path}>
                  <button type="button" className="sd-ins-found-row" aria-current={f.path === props.current ? "true" : undefined} onClick={() => props.onPick(f.path)}>
                    <span className="sd-ins-found-name">{f.worktree ? `${f.name} (${t("ins.worktree")})` : f.name}</span>
                    <span className={f.topics ? "sd-ins-found-topics is-on" : "sd-ins-found-topics"}>
                      {!f.topics ? t("ins.noTopics") : t(f.topics === 1 ? "ins.topicOne" : "ins.topicMany", { n: f.topics })}
                    </span>
                    <span className="sd-ins-found-path sd-mono" title={f.path}>
                      {f.path}
                    </span>
                    <span className="sd-ins-found-src">{f.sources.map((s) => SOURCE_LABEL[s] ?? s).join(" · ")}</span>
                  </button>
                </li>
              ))}
            </ul>
            {found.length > shown.length ? (
              <button type="button" className="sd-linkbtn" onClick={() => setAll(true)}>
                {t("ins.showMore", { n: found.length - shown.length })}
              </button>
            ) : null}
          </>
        ) : (
          <p className="sd-ins-other">{found === undefined ? t("ins.pickLooking") : t("ins.pickHint")}</p>
        )}
        {recent.length ? (
          <ul className="sd-ins-recent">
            {recent.map((p) => (
              <li key={p}>
                <button type="button" className="sd-linkbtn sd-mono" onClick={() => props.onPick(p)}>
                  {p}
                </button>
              </li>
            ))}
          </ul>
        ) : null}
      </form>
    </div>
  );
}

/** Entry to Insight: one row per topic, worst first; "Needs attention" keeps only those with work. */
function TopicsList({ attn, open }: { attn: boolean; open: (dir: string) => void }) {
  const t = useT();
  const host = useHost();
  const hand = useHand();
  const [project] = useProject();
  const ov = useOverview(host, project);
  const [q, setQ] = useState("");
  if (!ov)
    return (
      <div className="sd-content">
        <div className="sd-skeleton sd-skeleton-block" />
      </div>
    );
  const needle = q.trim().toLowerCase();
  const rows = ov.topics.filter((x) => (!attn || x.attention) && (!needle || `${x.id} ${x.dir} ${x.refs.join(" ")}`.toLowerCase().includes(needle)));
  const title = (x: TopicSummary) => topicTitle({ dir: x.dir, insight: { topic: x.id } } as TopicFile);
  const prompt = (x: TopicSummary) =>
    t("ins.topicPrompt", { id: x.id, file: `${ov.root}/${x.file}`, pass: x.counts.pass, total: x.counts.total, fail: x.fail, recheck: x.recheck ?? 0, blockers: x.blockers });
  return (
    <div className="sd-content">
      <div className="sd-pagehead">
        <div>
          <h2>{attn ? t("nav.attention") : t("nav.topics")}</h2>
          <p>{attn ? t("ins.attnIntro") : t("ins.topicsIntro", { dir: ov.root })}</p>
        </div>
        <label className="sd-search">
          <Search className="sd-icon" />
          <input type="search" value={q} placeholder={t("ins.filterTopics")} aria-label={t("ins.filterTopics")} onChange={(e) => setQ(e.target.value)} />
        </label>
      </div>
      <div className="sd-toolbar sd-topics-bar">
        <span className="sd-toolbar-gap" />
        <span className="sd-hint">{t("ins.topicsSorted", { n: rows.length })}</span>
      </div>
      <div className="sd-pad sd-topics">
        {ov.errors.length && !attn ? <ErrorCards res={{ root: ov.root, topics: [], errors: ov.errors }} /> : null}
        {rows.length ? (
          <div className="sd-ct">
            <table className="sd-dt">
              <thead>
                <tr>
                  <th>ID</th>
                  <th>{t("ins.col.topic")}</th>
                  <th>{t("ins.col.proof")}</th>
                  <th className="sd-hide-narrow">{t("ins.col.failing")}</th>
                  <th className="sd-hide-narrow">{t("ins.col.recheck")}</th>
                  <th className="sd-hide-narrow">{t("ins.col.blockers")}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {rows.map((x) => (
                  <tr key={x.dir} className="sd-topic-row" onClick={() => open(x.dir)}>
                    <td>
                      <span className="sd-tag sd-mono">{x.id}</span>
                    </td>
                    <td>
                      <div className="sd-dt-cell">
                        <button type="button" className="sd-topic-open" onClick={(e) => (e.stopPropagation(), open(x.dir))}>
                          {title(x)}
                        </button>
                        <span className="sd-muted">{[x.refs.join(" · ") || t("ins.noRefs"), x.last ? ago(x.last.at) : ""].filter(Boolean).join(" · ")}</span>
                      </div>
                    </td>
                    <td>
                      <div className="sd-topic-proof">
                        <ProofBar n={x.counts} small />
                        <span className="sd-muted">{t("ins.nOfPass", { n: x.counts.pass, m: x.counts.total })}</span>
                      </div>
                    </td>
                    <td className="sd-hide-narrow">{x.fail ? (
                        <span className="sd-tag sd-tag-bad">
                          <CircleX className="sd-icon" />
                          {t("ins.nFailing", { n: x.fail })}
                        </span>
                      ) : <span className="sd-faint">0</span>}</td>
                    <td className="sd-hide-narrow">
                      {x.recheck ? (
                        <span className="sd-tag sd-tag-warn">
                          <RefreshCw className="sd-icon" />
                          {t("ins.nRecheck", { n: x.recheck })}
                        </span>
                      ) : (
                        <span className="sd-faint">{x.recheck === null ? "?" : 0}</span>
                      )}
                    </td>
                    <td className="sd-hide-narrow">
                      {x.blockers ? (
                        <span className="sd-tag sd-tag-warn">
                          <Lock className="sd-icon" />
                          {t("ins.nBlockers", { n: x.blockers })}
                        </span>
                      ) : (
                        <span className="sd-faint">0</span>
                      )}
                    </td>
                    <td className="sd-r">
                      <button
                        type="button"
                        className="sd-btn sd-btn-ghost sd-btn-icon"
                        aria-label={t("drawer.addToChat")}
                        title={t("drawer.addToChat")}
                        onClick={(e) => {
                          e.stopPropagation();
                          void hand(prompt(x));
                        }}
                      >
                        <MessageSquarePlus className="sd-icon" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="sd-state">
            <span className="sd-state-icon">
              <CircleCheck className="sd-icon" />
            </span>
            <h2>{attn ? t("ins.attnNone") : t("filter.emptyHint")}</h2>
          </div>
        )}
      </div>
    </div>
  );
}

function ErrorCards({ res }: { res: ReadResult }) {
  const t = useT();
  if (!res.errors.length) return null;
  return (
    <details className="sd-ins-errors">
      <summary>
        <TriangleAlert className="sd-icon sd-tone-bad" />
        <span>{t("ins.badFiles", { n: res.errors.length })}</span>
        <ChevronRight className="sd-icon sd-icon-xs sd-caret" />
      </summary>
      <ul>
        {res.errors.map((e) => (
          <li key={e.file}>
            <code>{e.file}</code>
            <ul>
              {e.diagnostics.map((d) => (
                <li key={`${d.pointer}${d.message}`}>
                  <span className="sd-muted">{d.pointer || d.rule}</span> {d.message}
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
    </details>
  );
}

// ── One topic ────────────────────────────────────────────────────────────
function Dossier(props: {
  api: ReturnType<typeof insightApi>;
  project: string;
  topic: TopicFile;
  res: ReadResult;
  stamp: string;
  params: URLSearchParams;
  setParams: (p: Record<string, string | null>, replace?: boolean) => void;
  canDelete: boolean;
  onDeleted: () => void;
}) {
  const t = useT();
  const notify = useNotify();
  const { topic, api } = props;
  const ins = topic.insight;
  const checks = useMemo(() => live(ins), [ins]);
  const n = count(checks);
  const openItems = ins.open_items.filter((o) => o.status === "open");
  const tabParam = props.params.get("tab");
  const tab: InsTab = isTab(tabParam) && tabParam !== "brief" ? tabParam : "checks";
  const setTab = (x: InsTab, item?: string) => props.setParams({ tab: x === "checks" ? null : x, item: item ?? null }, true);
  const focus = props.params.get("item");

  const [stale, setStale] = useState<StaleResult | null>(null);
  useEffect(() => {
    let alive = true;
    api.stale(ins.topic).then(
      (s) => alive && setStale(s),
      () => alive && setStale(null),
    );
    return () => {
      alive = false;
    };
  }, [api, ins.topic, props.stamp]);
  const staleIds = useMemo(() => new Map((stale?.checks ?? []).map((r) => [r.id, r])), [stale]);

  const [envs, setEnvs] = useState(() => loadEnvs(props.project));
  const env = envs.list.find((e) => e.name === envs.pick) ?? null;
  const updateEnvs = (v: { list: Env[]; pick: string }) => {
    saveEnvs(props.project, v);
    setEnvs(loadEnvs(props.project));
  };
  const file = `${props.res.root}/${topic.file}`;
  const [asking, setAsking] = useState(false);
  const last = lastWrite(ins);
  const st = props.params.get("st")?.split(",").filter(Boolean) ?? [];
  const pickSt = (k: Shown) => props.setParams({ tab: null, st: st.length === 1 && st[0] === k ? null : k }, true);
  const retired = ins.checks.length - checks.length;
  const hints: Record<InsTab, string> = { brief: "", checks: t("ins.hint.checks"), open: t("ins.hint.open"), decisions: t("ins.hint.decisions"), map: t("ins.hint.map") };

  return (
    <div className="sd-content">
      <div className="sd-ins sd-topic">
        <header className="sd-thead">
          <div className="sd-thead-main">
            <div className="sd-thead-meta sd-thead-refs">
              <code className="sd-tag">{ins.topic}</code>
              {ins.refs.map((r) => (
                <span key={r} className="sd-chk-link">
                  {r}
                </span>
              ))}
            </div>
            <h2>{topicTitle(topic)}</h2>
            <div className="sd-thead-meta">
              {last ? (
                <span className="sd-who-line" title={fmtDate(last.at)}>
                  {last.agent ? <Bot className="sd-icon sd-icon-xs" /> : <User className="sd-icon sd-icon-xs" />}
                  {t("ins.lastBy", { who: last.who, when: ago(last.at) })}
                </span>
              ) : null}
              {stale?.head ? (
                <span>
                  HEAD <span className="sd-id">{shortSha(stale.head)}</span>
                </span>
              ) : stale ? (
                <span>{t("ins.noGit")}</span>
              ) : null}
            </div>
          </div>
          <div className="sd-thead-actions">
            {props.canDelete ? (
              <button type="button" className="sd-btn sd-btn-ghost sd-btn-icon" aria-label={t("ins.delete")} title={t("ins.delete")} onClick={() => setAsking(true)}>
                <Trash2 className="sd-icon" />
              </button>
            ) : null}
          </div>
        </header>
        <div className="sd-proofrow">
          <ProofBar n={n} />
          <div className="sd-legend">
            {(["pass", "fail", "not_verified"] as const).map((k) =>
              n[k] ? (
                <button key={k} type="button" className={st.includes(k) ? "sd-lg is-on" : "sd-lg"} aria-pressed={st.includes(k)} onClick={() => pickSt(k)}>
                  <CheckGlyph s={k} label={t(`ins.st.${k}`)} />
                  <span>{t(`ins.st.${k}`)}</span>
                  <b>{n[k]}</b>
                </button>
              ) : null,
            )}
            {retired ? <span className="sd-count">{t("ins.retiredN", { n: retired })}</span> : null}
          </div>
        </div>
        <Attention
          fail={n.fail}
          stale={stale}
          blockers={openItems.filter((o) => o.kind === "blocker").length}
          onShow={() => props.setParams({ tab: null, flag: "attn", st: null }, true)}
          onStale={() => props.setParams({ tab: null, flag: "stale", st: null }, true)}
        />
        {topic.warnings.length ? (
          <details className="sd-ins-warn sd-inset">
            <summary>
              <TriangleAlert className="sd-icon sd-tone-warn" />
              <span>{t("ins.warnings", { n: topic.warnings.length })}</span>
              <ChevronRight className="sd-icon sd-icon-xs sd-caret" />
            </summary>
            <ul>
              {topic.warnings.map((w) => (
                <li key={`${w.pointer}${w.message}`}>
                  <span className="sd-muted">{w.rule}</span> {w.message}
                  {w.pointer ? <code className="sd-muted"> {w.pointer}</code> : null}
                </li>
              ))}
            </ul>
          </details>
        ) : null}
        <div className="sd-inset">
          <ErrorCards res={props.res} />
        </div>
        <div className="sd-lensbar">
          <div className="sd-lens" role="tablist" aria-label={t("ins.sections")}>
            {(
              [
                ["checks", t("ins.tab.checks"), checks.length, <ListChecks key="i" className="sd-icon" />],
                ["open", t("ins.tab.open"), openItems.length, <CircleAlert key="i" className="sd-icon" />],
                ["decisions", t("ins.tab.decisions"), ins.decisions.length, <Scale key="i" className="sd-icon" />],
                ["map", t("ins.tab.map"), topic.diagrams.length, <Network key="i" className="sd-icon" />],
              ] as const
            ).map(([k, label, c, icon]) => (
              <button key={k} type="button" role="tab" aria-selected={tab === k} aria-pressed={tab === k} onClick={() => setTab(k)}>
                {icon}
                {label}
                <span className="sd-count">{c}</span>
              </button>
            ))}
          </div>
          <span className="sd-hint">{hints[tab]}</span>
        </div>
        {tab === "checks" ? (
          <div className="sd-cols">
            <div className="sd-col-main">
              <BriefCard ins={ins} />
              <ChecksTab
                ins={ins}
                checks={checks}
                staleIds={staleIds}
                head={stale?.head ?? null}
                file={file}
                env={env}
                envs={envs}
                setEnvs={updateEnvs}
                focus={focus}
                params={props.params}
                setParams={props.setParams}
                goOpen={(id) => setTab("open", id)}
              />
            </div>
            <aside className="sd-rail" aria-label={t("ins.rail")}>
              <RailOpen ins={ins} goOpen={(id) => setTab("open", id)} goCheck={(id) => props.setParams({ tab: null, item: id, q: null, st: null, flag: null }, true)} />
              <RailDecisions ins={ins} goDecision={(id) => setTab("decisions", id)} />
              <RailMap topic={topic} goMap={(f) => setTab("map", f)} />
            </aside>
          </div>
        ) : (
          <div className="sd-pad">
            {tab === "open" ? <OpenTab ins={ins} file={file} focus={focus} goCheck={(id) => props.setParams({ tab: null, item: id }, true)} /> : null}
            {tab === "decisions" ? <DecisionsTab ins={ins} focus={focus} goDecision={(id) => setTab("decisions", id)} /> : null}
            {tab === "map" ? <MapTab api={api} topic={topic} stamp={props.stamp} focus={focus} /> : null}
          </div>
        )}
        <Confirm
          open={asking}
          title={t("ins.deleteTitle", { topic: topicTitle(topic) })}
          confirmLabel={t("common.remove")}
          cancelLabel={t("common.cancel")}
          kind="danger"
          onCancel={() => setAsking(false)}
          onConfirm={() => {
            setAsking(false);
            api.remove(topic.file).then(
              () => {
                notify(t("ins.deleted", { file: topic.file }));
                props.setParams({ topic: null, tab: null });
                props.onDeleted();
              },
              (e) => notify((e as Error).message, "error"),
            );
          }}
        >
          <p>{t("ins.deleteBody", { file: topic.file })}</p>
        </Confirm>
      </div>
    </div>
  );
}


// ── Check glyphs: the shape says the state, not only the colour (from the wireframes) ──
const CS: Record<Shown | "retired", { cls: string; svg: ReactNode }> = {
  pass: {
    cls: "cs-ok",
    svg: (
      <>
        <circle cx="8" cy="8" r="7" fill="currentColor" />
        <path d="m4.9 8.2 2 2 4.1-4.5" fill="none" stroke="var(--sd-bg)" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
      </>
    ),
  },
  fail: {
    cls: "cs-fail",
    svg: (
      <>
        <rect x="2.2" y="2.2" width="11.6" height="11.6" rx="2.6" fill="none" stroke="currentColor" strokeWidth="1.5" />
        <path d="m5.8 5.8 4.4 4.4M10.2 5.8l-4.4 4.4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      </>
    ),
  },
  not_verified: { cls: "cs-nv", svg: <circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" strokeWidth="1.5" strokeDasharray="2.1 2.1" /> },
  retired: {
    cls: "cs-nv",
    svg: (
      <>
        <circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" strokeWidth="1.5" />
        <path d="M4 12 12 4" stroke="currentColor" strokeWidth="1.5" />
      </>
    ),
  },
};
export function CheckGlyph({ s, label }: { s: Shown | "retired"; label: string }) {
  return (
    <span className={`sd-cs ${CS[s].cls}`} role="img" aria-label={label} title={label}>
      <svg viewBox="0 0 16 16" aria-hidden="true">
        {CS[s].svg}
      </svg>
    </span>
  );
}
/** Kept for callers outside the page (MR and issue drawers). */
export const StatusDot = ({ s, title }: { s: Shown; title?: string }) => <CheckGlyph s={s} label={title ?? s} />;

function ProofBar({ n, small }: { n: { total: number; pass: number; fail: number; not_verified: number }; small?: boolean }) {
  const t = useT();
  const parts = [
    ["pass", "p-ok"],
    ["fail", "p-fail"],
    ["not_verified", "p-nv"],
  ] as const;
  return (
    <div className={small ? "sd-prog sd-prog-sm" : "sd-prog"} role="img" aria-label={t("ins.statsChecks", { pass: n.pass, fail: n.fail, nv: n.not_verified })}>
      {parts.map(([k, cls]) => (n[k] ? <i key={k} className={cls} style={{ "--n": n[k] } as CSSProperties} /> : null))}
    </div>
  );
}

/** One line for what needs a look: failures, checks older than the code, blockers. */
function Attention(props: { fail: number; stale: StaleResult | null; blockers: number; onShow: () => void; onStale: () => void }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const rows = props.stale?.checks.filter((r) => r.stale === true) ?? [];
  if (!props.fail && !rows.length && !props.blockers) return null;
  const files = [...new Set(rows.flatMap((r) => r.changed))];
  const parts: ReactNode[] = [];
  if (props.fail) parts.push(<span key="f">{t("ins.attnFail", { n: props.fail })}</span>);
  if (rows.length)
    parts.push(
      <button key="s" type="button" className="sd-linkbtn" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        {t("ins.attnStale", { n: rows.length })}
      </button>,
    );
  if (props.blockers) parts.push(<span key="b">{t("ins.attnBlock", { n: props.blockers })}</span>);
  return (
    <div className="sd-inset sd-attn">
      <div className="sd-banner sd-banner-warn" role="status">
        <TriangleAlert className="sd-icon" />
        <p>
          {parts.flatMap((p, i) => (i ? [" · ", p] : [p]))}
          {rows.length && props.stale?.head ? <span className="sd-muted"> {t("ins.nowAt", { head: shortSha(props.stale.head) })}</span> : null}
        </p>
        <button type="button" className="sd-btn" onClick={props.onShow}>
          {t("ins.showThese")}
        </button>
      </div>
      {open && rows.length ? (
        <div className="sd-ins-stale-body">
          <ul>
            {rows.map((r) => (
              <li key={r.id}>
                <code>{r.id}</code> <span className="sd-muted">{r.reason}</span>
              </li>
            ))}
          </ul>
          {files.length ? (
            <p className="sd-muted">
              {t("ins.changedFiles")}: {files.slice(0, 12).join(", ")}
              {files.length > 12 ? ` +${files.length - 12}` : ""}
            </p>
          ) : null}
          <button type="button" className="sd-btn" onClick={props.onStale}>
            {t("ins.showStale")}
          </button>
        </div>
      ) : null}
    </div>
  );
}

// ── Brief ────────────────────────────────────────────────────────────────
function BriefCard({ ins }: { ins: Insight }) {
  const t = useT();
  const host = useHost();
  const [open, setOpen] = useState(true);
  const b = ins.brief;
  const w = briefWords(ins);
  const list = (title: string, items?: string[]) =>
    items?.length ? (
      <div>
        <div className="sd-hint">{title}</div>
        <ul className="sd-bullets">
          {items.map((x) => (
            <li key={x}>{x}</li>
          ))}
        </ul>
      </div>
    ) : null;
  return (
    <section className="sd-card sd-brief" aria-label={t("ins.tab.brief")}>
      <div className="sd-card-head">
        <span>{t("ins.tab.brief")}</span>
        <span className="sd-hint">{t("ins.briefHint")}</span>
        <button type="button" className="sd-btn sd-btn-ghost sd-btn-icon" aria-expanded={open} aria-label={open ? t("ins.collapse") : t("ins.expand")} onClick={() => setOpen((o) => !o)}>
          {open ? <ChevronUp className="sd-icon" /> : <ChevronDown className="sd-icon" />}
        </button>
      </div>
      <p className="sd-ins-lead">{b.goal}</p>
      {open ? (
        <>
          {w > BRIEF_WORDS ? <p className="sd-notice sd-notice-warn">{t("ins.briefLong", { n: w, max: BRIEF_WORDS })}</p> : null}
          <div className="sd-brief-grid">
            {b.actors?.length || b.sources?.length ? (
              <dl className="sd-kvs">
                {b.actors?.length ? (
                  <>
                    <dt>{t("ins.actors")}</dt>
                    <dd className="sd-brief-tags">
                      {b.actors.map((a) => (
                        <span key={a} className="sd-tag">
                          {a}
                        </span>
                      ))}
                    </dd>
                  </>
                ) : null}
                {b.sources?.length ? (
                  <>
                    <dt>{t("ins.sources")}</dt>
                    <dd>
                      {b.sources.map((x) =>
                        isUrl(x) ? (
                          <button key={x} type="button" className="sd-ev sd-linkbtn" onClick={() => host.openUrl(x, true)}>
                            <ExternalLink className="sd-icon" />
                            {x.replace(/^https?:\/\//, "")}
                          </button>
                        ) : (
                          <code key={x}>{x}</code>
                        ),
                      )}
                    </dd>
                  </>
                ) : null}
              </dl>
            ) : null}
            {list(t("ins.inScope"), b.in_scope)}
            {list(t("ins.outScope"), b.out_of_scope)}
          </div>
        </>
      ) : null}
    </section>
  );
}

// ── Rail: what blocks, what was decided, the pictures ─────────────────────
const KIND_ICON: Record<string, typeof Lock> = { blocker: Lock, question: CircleHelp, assumption: Info, risk: TriangleAlert };
export function OiRow({ o, goCheck, onOpen, focus }: { o: OpenItem; goCheck?: (id: string) => void; onOpen?: () => void; focus?: boolean }) {
  const t = useT();
  const done = o.status === "resolved";
  const Icon = done ? CircleCheck : (KIND_ICON[o.kind] ?? CircleHelp);
  return (
    <div id={`sd-oi-${o.id}`} className={done ? "sd-oi is-resolved" : "sd-oi"} data-focus={focus || undefined}>
      <span className={`sd-cs ${done ? "cs-ok" : o.kind === "blocker" ? "cs-blk" : "cs-nv"}`}>
        <Icon className="sd-icon" aria-label={done ? t("ins.resolved") : o.kind} />
      </span>
      <div className="sd-oi-text">
        {onOpen ? (
          <button type="button" className="sd-oi-title" onClick={onOpen}>
            {o.text}
          </button>
        ) : (
          <span>{o.text}</span>
        )}
        <div className="sd-oi-meta">
          <span className="sd-id">{o.id}</span>
          <span className="sd-tag">{o.kind}</span>
          {!done && o.blocks?.length ? (
            <>
              <span>{t("ins.blocks").toLowerCase()}</span>
              {o.blocks.map((id) => (
                <button key={id} type="button" className="sd-chk-link" onClick={() => goCheck?.(id)}>
                  {id}
                </button>
              ))}
            </>
          ) : null}
        </div>
        {done ? (
          o.resolution ? (
            <span className="sd-oi-res">
              <ChevronRight className="sd-icon sd-icon-xs" /> {o.resolution}
            </span>
          ) : (
            <span className="sd-tone-bad">{t("ins.noResolution")}</span>
          )
        ) : null}
      </div>
      <span className="sd-owner">{o.owner}</span>
    </div>
  );
}

function RailOpen({ ins, goOpen, goCheck }: { ins: Insight; goOpen: (id: string) => void; goCheck: (id: string) => void }) {
  const t = useT();
  const open = ins.open_items.filter((o) => o.status === "open");
  const done = ins.open_items.length - open.length;
  const shown = [...open].sort((a, b) => Number(b.kind === "blocker") - Number(a.kind === "blocker")).slice(0, 4);
  return (
    <section aria-label={t("ins.tab.open")}>
      <h3 className="sd-h">
        {t("ins.tab.open")}
        <span className="sd-count">{t("ins.openCount", { open: open.length, done })}</span>
        <span className="sd-spacer" />
        {ins.open_items.length ? (
          <button type="button" className="sd-linkbtn" onClick={() => goOpen("")}>
            {t("ins.seeAll")}
          </button>
        ) : null}
      </h3>
      {shown.length ? (
        <div className="sd-card sd-card-flush">
          {shown.map((o) => (
            <OiRow key={o.id} o={o} goCheck={goCheck} onOpen={() => goOpen(o.id)} />
          ))}
        </div>
      ) : (
        <p className="sd-hint">{t("ins.noOpen")}</p>
      )}
    </section>
  );
}

export function DecRow({ d, next, goDecision, focus }: { d: Decision; next?: Decision; goDecision: (id: string) => void; focus?: boolean }) {
  const t = useT();
  const host = useHost();
  return (
    <div id={`sd-dec-${d.id}`} className={next ? "sd-dec is-superseded" : "sd-dec"} data-old={next ? true : undefined} data-focus={focus || undefined}>
      <span className="sd-dec-id">{d.id}</span>
      <div className="sd-dec-main">
        <span>{d.decision}</span>
        <span className="sd-dec-why">{d.why}</span>
        <div className="sd-dec-meta">
          <span className="sd-who-line">
            {d.by?.kind === "agent" ? <Bot className="sd-icon sd-icon-xs" /> : <User className="sd-icon sd-icon-xs" />}
            {actorName(d.by)}
          </span>
          <time dateTime={d.at} title={fmtDate(d.at)}>
            {fmtDay(d.at)}
          </time>
          {d.supersedes ? (
            <button type="button" className="sd-tag sd-tag-link" onClick={() => goDecision(d.supersedes as string)}>
              <RefreshCw className="sd-icon" />
              {t("ins.replaces")} {d.supersedes}
            </button>
          ) : null}
          {next ? (
            <button type="button" className="sd-tag sd-tag-link" onClick={() => goDecision(next.id)}>
              <ChevronRight className="sd-icon" />
              {t("ins.replacedBy")} {next.id}
            </button>
          ) : null}
          {(d.sources ?? []).map((x) =>
            isUrl(x) ? (
              <button key={x} type="button" className="sd-ev sd-linkbtn" onClick={() => host.openUrl(x, true)}>
                <Link2 className="sd-icon" />
                {t("ins.source")}
              </button>
            ) : (
              <code key={x}>{x}</code>
            ),
          )}
        </div>
      </div>
    </div>
  );
}

function RailDecisions({ ins, goDecision }: { ins: Insight; goDecision: (id: string) => void }) {
  const t = useT();
  const by = useMemo(() => supersededBy(ins), [ins]);
  const list = [...ins.decisions].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 3);
  return (
    <section aria-label={t("ins.tab.decisions")}>
      <h3 className="sd-h">
        {t("ins.tab.decisions")}
        <span className="sd-count">{ins.decisions.length}</span>
        <span className="sd-spacer" />
        {ins.decisions.length > list.length ? (
          <button type="button" className="sd-linkbtn" onClick={() => goDecision("")}>
            {t("ins.seeAll")}
          </button>
        ) : null}
      </h3>
      {list.length ? (
        <div className="sd-card sd-card-flush">
          {list.map((d) => (
            <DecRow key={d.id} d={d} next={by.get(d.id)} goDecision={goDecision} />
          ))}
        </div>
      ) : (
        <p className="sd-hint">{t("ins.noDecisions")}</p>
      )}
    </section>
  );
}

function RailMap({ topic, goMap }: { topic: TopicFile; goMap: (f: string) => void }) {
  const t = useT();
  if (!topic.diagrams.length) return null;
  return (
    <section aria-label={t("ins.tab.map")}>
      <h3 className="sd-h">
        {t("ins.tab.map")}
        <span className="sd-count">{topic.diagrams.length}</span>
      </h3>
      <div className="sd-card sd-card-flush sd-maplist">
        {topic.diagrams.slice(0, 6).map((f) => (
          <button key={f} type="button" onClick={() => goMap(f)}>
            <Network className="sd-icon sd-muted" />
            <span className="sd-ellipsis">{f.replace(/\.[^.]+$/, "")}</span>
            <span className="sd-muted">{f.match(/\.[^.]+$/)?.[0] ?? ""}</span>
          </button>
        ))}
      </div>
    </section>
  );
}

// ── Checks ───────────────────────────────────────────────────────────────
function EnvPicker(props: { envs: { list: Env[]; pick: string }; setEnvs: (v: { list: Env[]; pick: string }) => void }) {
  const t = useT();
  const [form, setForm] = useState<Env | null>(null);
  const cur = props.envs.list.find((e) => e.name === props.envs.pick);
  return (
    <Popover
      align="end"
      button={({ open, toggle }) => (
        <button type="button" className={cur ? "sd-chip sd-chip-on" : "sd-chip"} aria-expanded={open} title={t("ins.envHint")} onClick={toggle}>
          <Server className="sd-icon" />
          <span className="sd-chip-text">{cur ? cur.name : t("ins.env")}</span>
        </button>
      )}
    >
      {(close) => (
        <>
          <MenuTitle>{t("ins.envTitle")}</MenuTitle>
          <MenuItem checked={!cur} onClick={() => (props.setEnvs({ ...props.envs, pick: "" }), close())}>
            {t("ins.envNone")}
          </MenuItem>
          {props.envs.list.map((e) => (
            <MenuItem key={e.name} checked={cur?.name === e.name} hint={e.url} onClick={() => (props.setEnvs({ ...props.envs, pick: e.name }), close())}>
              {e.name}
            </MenuItem>
          ))}
          {form ? (
            <form
              className="sd-ins-envform"
              onSubmit={(ev) => {
                ev.preventDefault();
                if (!form.name.trim()) return;
                const e = { name: form.name.trim(), url: form.url?.trim(), account: form.account?.trim() };
                props.setEnvs({ list: [...props.envs.list.filter((x) => x.name !== e.name), e], pick: e.name });
                setForm(null);
                close();
              }}
            >
              <input className="sd-input" required autoFocus placeholder={t("ins.envName")} aria-label={t("ins.envName")} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
              <input className="sd-input sd-mono" placeholder="https://" aria-label={t("ins.envUrl")} value={form.url ?? ""} onChange={(e) => setForm({ ...form, url: e.target.value })} />
              <input className="sd-input" placeholder={t("ins.envAccount")} aria-label={t("ins.envAccount")} value={form.account ?? ""} onChange={(e) => setForm({ ...form, account: e.target.value })} />
              <p className="sd-muted">{t("ins.envNote")}</p>
              <div className="sd-row-end">
                <button type="button" className="sd-btn" onClick={() => setForm(null)}>
                  {t("common.cancel")}
                </button>
                <button type="submit" className="sd-btn sd-btn-primary">
                  {t("common.save")}
                </button>
              </div>
            </form>
          ) : (
            <div className="sd-menu-foot">
              <button type="button" className="sd-pop-item" onClick={() => setForm({ name: "", url: "", account: "" })}>
                <span className="sd-nav-text">{t("ins.envAdd")}</span>
              </button>
              {cur ? (
                <button type="button" className="sd-pop-item" onClick={() => (props.setEnvs({ list: props.envs.list.filter((x) => x.name !== cur.name), pick: "" }), close())}>
                  <span className="sd-nav-text">{t("ins.envRemove", { name: cur.name })}</span>
                </button>
              ) : null}
            </div>
          )}
        </>
      )}
    </Popover>
  );
}

function download(name: string, text: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function MoreMenu({ items }: { items: Array<{ icon: ReactNode; label: string; run: () => void } | false> }) {
  const t = useT();
  return (
    <Popover
      align="end"
      button={({ open, toggle }) => (
        <button type="button" className="sd-btn sd-btn-icon" aria-expanded={open} aria-label={t("ins.more")} title={t("ins.more")} onClick={toggle}>
          <MoreHorizontal className="sd-icon" />
        </button>
      )}
    >
      {(close) =>
        items.filter(Boolean).map((it) =>
          it ? (
            <MenuItem key={it.label} icon={it.icon} onClick={() => (close(), it.run())}>
              {it.label}
            </MenuItem>
          ) : null,
        )
      }
    </Popover>
  );
}

function ChecksTab(props: {
  ins: Insight;
  checks: Check[];
  staleIds: Map<string, { stale: boolean | null; reason: string; changed: string[] }>;
  head: string | null;
  file: string;
  env: Env | null;
  envs: { list: Env[]; pick: string };
  setEnvs: (v: { list: Env[]; pick: string }) => void;
  focus: string | null;
  params: URLSearchParams;
  setParams: (p: Record<string, string | null>, replace?: boolean) => void;
  goOpen: (id: string) => void;
}) {
  const t = useT();
  const notify = useNotify();
  const hand = useHand();
  const { ins, checks, params, setParams } = props;
  const q = (params.get("q") ?? "").trim().toLowerCase();
  const list = (k: string) => params.get(k)?.split(",").filter(Boolean) ?? [];
  const st = list("st");
  const layer = list("layer");
  const flag = params.get("flag");
  const blocked = useMemo(() => blockers(ins), [ins]);
  const isStale = (c: Check) => props.staleIds.get(c.id)?.stale === true;
  const nStale = checks.filter(isStale).length;
  const nMissing = checks.filter(missingEvidence).length;
  const nBlocked = checks.filter((c) => blocked.has(c.id)).length;
  const rows = checks.filter(
    (c) =>
      (!st.length || st.includes(shown(c))) &&
      (!layer.length || layer.includes(c.layer)) &&
      (flag !== "stale" || isStale(c)) &&
      (flag !== "missing" || missingEvidence(c)) &&
      (flag !== "blocked" || blocked.has(c.id)) &&
      (flag !== "attn" || shown(c) === "fail" || isStale(c) || blocked.has(c.id)) &&
      has(q, c.id, c.text, c.how, c.automated),
  );
  // Worst first, as in the wireframes: what failed, what is blocked, what is older than the code.
  const rank = (c: Check) => (shown(c) === "fail" ? 0 : blocked.has(c.id) ? 1 : isStale(c) ? 2 : shown(c) === "not_verified" ? 3 : 4);
  const sorted = [...rows].sort((a, b) => rank(a) - rank(b) || LAYERS.indexOf(a.layer) - LAYERS.indexOf(b.layer));
  const [open, setOpen] = useState<Set<string>>(() => new Set(props.focus ? [props.focus] : []));
  useEffect(() => {
    if (props.focus) {
      setOpen((s) => new Set(s).add(props.focus as string));
      setTimeout(() => document.getElementById(`sd-chk-${props.focus}`)?.scrollIntoView({ block: "center" }), 0);
    }
  }, [props.focus]);
  const toggle = (id: string) =>
    setOpen((s) => {
      const n = new Set(s);
      n.has(id) ? n.delete(id) : n.add(id);
      return n;
    });
  const opts = (vals: string[], label: (v: string) => string) => [...new Set(vals)].map((v) => ({ value: v, label: label(v), count: vals.filter((x) => x === v).length }));
  const setList = (k: string) => (v: string[]) => setParams({ [k]: v.length ? v.join(",") : null }, true);
  const flagChip = (k: string, n: number, icon: ReactNode, label: string) =>
    n > 0 || flag === k ? (
      <button type="button" className={flag === k ? "sd-chip sd-chip-on" : "sd-chip"} aria-pressed={flag === k} onClick={() => setParams({ flag: flag === k ? null : k }, true)}>
        {icon}
        <span className="sd-chip-text">{label}</span>
        <span className="sd-seg-count">{n}</span>
      </button>
    ) : null;
  const toVerify = rows.filter((c) => shown(c) !== "pass" || isStale(c));
  const o = { file: props.file, env: props.env };
  const copy = (text: string) => copyThen(text, () => notify(t("drawer.copied")), (message) => notify(t("drawer.failed", { message }), "error"));

  if (!checks.length)
    return (
      <div className="sd-ins-pane">
        <p className="sd-muted">{t("ins.noChecks")}</p>
        <button type="button" className="sd-btn" onClick={() => void hand(writeChecksPrompt(ins.topic, ins, o))}>
          <MessageSquarePlus className="sd-icon" />
          {t("ins.askWrite")}
        </button>
      </div>
    );

  return (
    <div className="sd-ins-pane">
      <div className="sd-checkhead">
        <h3 className="sd-h">
          {t("ins.tab.checks")}
          <span className="sd-count">{t("filter.nOfM", { n: rows.length, m: checks.length })}</span>
        </h3>
        <span className="sd-ins-right">
        <EnvPicker envs={props.envs} setEnvs={props.setEnvs} />
        {toVerify.length ? (
          <button type="button" className="sd-btn sd-btn-primary" title={t("ins.handHint")} onClick={() => void hand(verifyPrompt(ins.topic, toVerify, o))}>
            <MessageSquarePlus className="sd-icon" />
            {t("ins.askVerify", { n: toVerify.length })}
          </button>
        ) : null}
        <MoreMenu
          items={[
            { icon: <ListChecks className="sd-icon" />, label: t("ins.copyChecklist", { n: rows.length }), run: () => void copy(checklist(ins.topic, rows)) },
            { icon: <FileText className="sd-icon" />, label: t("ins.copyReport", { n: rows.length }), run: () => void copy(reportMarkdown(ins.topic, rows, { commit: props.head, env: props.env?.name })) },
            { icon: <Download className="sd-icon" />, label: t("ins.downloadCsv"), run: () => download(`${ins.topic}-checks.csv`, reportCsv(rows), "text/csv;charset=utf-8") },
            { icon: <MessageSquarePlus className="sd-icon" />, label: t("ins.askWrite"), run: () => void hand(writeChecksPrompt(ins.topic, ins, o)) },
          ]}
        />
        </span>
      </div>
      <div className="sd-ins-filters">
        <label className="sd-search">
          <Search className="sd-icon" />
          <input type="search" value={params.get("q") ?? ""} placeholder={t("ins.searchChecks")} aria-label={t("ins.searchChecks")} onChange={(e) => setParams({ q: e.target.value || null }, true)} />
        </label>
        <FilterMenu
          icon={<CircleDashed className="sd-icon" />}
          label={t("ins.status")}
          options={opts(checks.map(shown), (v) => t(`ins.st.${v as Shown}`))}
          selected={st}
          onChange={setList("st")}
          findPlaceholder={t("filter.find")}
          emptyText={t("filter.none")}
          clearLabel={t("filter.clearOne")}
        />
        <FilterMenu
          icon={<Layers3 className="sd-icon" />}
          label={t("ins.layer")}
          options={opts(
            checks.map((c) => c.layer),
            (v) => v.toUpperCase(),
          )}
          selected={layer}
          onChange={setList("layer")}
          findPlaceholder={t("filter.find")}
          emptyText={t("filter.none")}
          clearLabel={t("filter.clearOne")}
        />
        {flagChip("stale", nStale, <GitCommitHorizontal className="sd-icon" />, t("ins.flag.stale"))}
        {flagChip("missing", nMissing, <TriangleAlert className="sd-icon" />, t("ins.flag.missing"))}
        {flagChip("blocked", nBlocked, <CircleAlert className="sd-icon" />, t("ins.flag.blocked"))}
        {flag === "attn" ? flagChip("attn", rows.length, <TriangleAlert className="sd-icon" />, t("ins.flag.attn")) : null}
      </div>
      {rows.length ? (
        <div className="sd-ct sd-ct-noqc" role="table" aria-label={t("ins.tab.checks")}>
          <div className="sd-cr sd-ch" role="row">
            <span className="sd-c-glyph" role="columnheader" aria-label={t("ins.status")} />
            <span className="sd-c-id" role="columnheader">
              ID
            </span>
            <span role="columnheader">{t("ins.col.check")}</span>
            <span className="sd-c-layer" role="columnheader">
              {t("ins.layer")}
            </span>
            <span className="sd-c-how" role="columnheader">
              {t("ins.col.how")}
            </span>
            <span className="sd-c-dev" role="columnheader">
              {t("ins.col.by")}
            </span>
            <span className="sd-c-ev" role="columnheader">
              {t("ins.evidence")}
            </span>
          </div>
          {sorted.map((c) => (
            <CheckRow key={c.id} c={c} q={q} open={open.has(c.id)} focus={props.focus === c.id} onToggle={() => toggle(c.id)} stale={props.staleIds.get(c.id)} blockers={blocked.get(c.id) ?? []} goOpen={props.goOpen} />
          ))}
        </div>
      ) : null}
      {!rows.length ? <p className="sd-muted sd-ins-none">{t("filter.emptyHint")}</p> : null}
    </div>
  );
}

function Mark({ text, q }: { text: string; q: string }) {
  if (!q) return <>{text}</>;
  const parts = text.split(new RegExp(`(${q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")})`, "ig"));
  return <>{parts.map((p, i) => (i % 2 ? <mark key={`${i}${p}`}>{p}</mark> : p))}</>;
}

export function CheckRow(props: {
  c: Check;
  q?: string;
  open: boolean;
  focus?: boolean;
  onToggle: () => void;
  stale?: { stale: boolean | null; reason: string; changed: string[] };
  staleLabel?: string;
  blockers?: OpenItem[];
  goOpen?: (id: string) => void;
}) {
  const t = useT();
  const host = useHost();
  const { c } = props;
  const s = shown(c);
  const isStale = props.stale?.stale === true;
  const agent = c.by?.kind === "agent";
  const verdict = s === "not_verified" ? null : t(`ins.by.${agent ? "agent" : "dev"}.${s}`);
  const toggleKey = (e: KeyboardEvent) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      props.onToggle();
    }
  };
  return (
    <>
      <div
        id={`sd-chk-${c.id}`}
        className="sd-cr"
        role="row"
        tabIndex={0}
        aria-expanded={props.open}
        aria-label={`${c.id} ${c.text}`}
        aria-current={props.focus || undefined}
        data-open={props.open || undefined}
        onClick={props.onToggle}
        onKeyDown={toggleKey}
      >
        <span className="sd-c-glyph" role="cell">
          <CheckGlyph s={s} label={t(`ins.st.${s}`)} />
        </span>
        <span className="sd-c-id sd-id" role="cell">
          {c.id}
        </span>
        <div className="sd-cr-text" role="cell">
          <span>
            <Mark text={c.text} q={props.q ?? ""} />
          </span>
          <span className="sd-cr-sub">
            <span className="sd-id sd-only-narrow">{c.id}</span>
            {props.blockers?.length ? (
              <span className="sd-tag sd-tag-warn">
                <Lock className="sd-icon" />
                {t("ins.blockedBy", { id: props.blockers[0]?.id ?? "" })}
              </span>
            ) : null}
            {c.automated ? (
              <span className="sd-tag" title={c.automated}>
                <Play className="sd-icon" />
                {c.automated.split("/").pop()}
              </span>
            ) : null}
            {c.covers?.length ? (
              <span className="sd-tag sd-tag-dash" title={c.covers.join(", ")}>
                <Files className="sd-icon" />
                {t("ins.coversShort", { glob: c.covers[0] ?? "" })}
                {c.covers.length > 1 ? ` +${c.covers.length - 1}` : ""}
              </span>
            ) : null}
          </span>
        </div>
        <span className="sd-c-layer" role="cell">
          <span className="sd-tag">{c.layer}</span>
        </span>
        <span className="sd-c-how sd-muted" role="cell" title={c.how}>
          {c.how}
        </span>
        <div className="sd-vd sd-c-dev" role="cell">
          {verdict ? (
            <span className="sd-vd-top" title={c.by ? actorName(c.by) : undefined}>
              {agent ? <Bot className="sd-icon sd-icon-xs sd-who" /> : <User className="sd-icon sd-icon-xs sd-who" />}
              {verdict}
            </span>
          ) : (
            <span className="sd-vd-top sd-vd-none">{t("ins.st.not_verified")}</span>
          )}
          {c.commit || c.checked_at ? (
            <span className="sd-vd-sub">
              {[c.commit ? shortSha(c.commit) : "", c.checked_at ? ago(c.checked_at) : ""].filter(Boolean).join(" · ")}
            </span>
          ) : null}
          {isStale ? (
            <span className="sd-stale" title={props.stale?.reason}>
              <RefreshCw className="sd-icon" />
              {props.staleLabel ?? t("ins.recheck")}
            </span>
          ) : null}
        </div>
        <span className="sd-c-ev" role="cell">
          {c.evidence.length ? (
            <span className="sd-ev">
              <Link2 className="sd-icon" />
              {c.evidence.length}
            </span>
          ) : missingEvidence(c) ? (
            <span className="sd-tag sd-tag-warn">{t("ins.noEvidence")}</span>
          ) : (
            <span className="sd-vd-none">—</span>
          )}
        </span>
      </div>
      {props.open ? (
        <div className="sd-cr-body" role="row">
          <dl className="sd-ins-dl">
            <dt>{t("ins.status")}</dt>
            <dd>
              {t(`ins.st.${s}`)}
              {missingEvidence(c) ? <span className="sd-tone-warn"> · {t("ins.missingWhy")}</span> : null}
            </dd>
            {c.checked_at ? (
              <>
                <dt>{t("ins.checkedAt")}</dt>
                <dd>
                  {fmtDate(c.checked_at)}
                  {c.by ? ` · ${actorName(c.by)}${c.by.kind === "agent" ? ` (${t("ins.agent")})` : ""}` : ""}
                </dd>
              </>
            ) : null}
            {c.commit ? (
              <>
                <dt>{t("ins.commit")}</dt>
                <dd>
                  <code>{shortSha(c.commit)}</code>
                  {props.stale?.reason ? <span className={isStale ? "sd-tone-warn" : "sd-muted"}> · {props.stale.reason}</span> : null}
                </dd>
              </>
            ) : null}
            {c.covers?.length ? (
              <>
                <dt>{t("ins.covers")}</dt>
                <dd className="sd-mono">{c.covers.join(", ")}</dd>
              </>
            ) : null}
            {c.automated ? (
              <>
                <dt>{t("ins.automated")}</dt>
                <dd>
                  <code>{c.automated}</code>
                </dd>
              </>
            ) : null}
            {c.evidence.length ? (
              <>
                <dt>{t("ins.evidence")}</dt>
                <dd className="sd-ins-evidence">
                  {c.evidence.map((e) =>
                    isUrl(e) ? (
                      <button key={e} type="button" className="sd-linkbtn" onClick={() => host.openUrl(e, true)}>
                        {e}
                      </button>
                    ) : (
                      <code key={e}>{e}</code>
                    ),
                  )}
                </dd>
              </>
            ) : null}
          </dl>
          {isStale && props.stale?.changed.length ? (
            <p className="sd-muted">
              {t("ins.changedFiles")}: {props.stale.changed.slice(0, 8).join(", ")}
            </p>
          ) : null}
          {props.blockers?.length ? (
            <div className="sd-card sd-card-flush">
              {props.blockers.map((o) => (
                <OiRow key={o.id} o={o} onOpen={() => props.goOpen?.(o.id)} />
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
    </>
  );
}

// ── Open items ───────────────────────────────────────────────────────────
function OpenTab({ ins, file, focus, goCheck }: { ins: Insight; file: string; focus: string | null; goCheck: (id: string) => void }) {
  const t = useT();
  const hand = useHand();
  const [status, setStatus] = useState<"open" | "resolved" | "all">("open");
  const [kind, setKind] = useState<string[]>([]);
  const [owner, setOwner] = useState<string[]>([]);
  useEffect(() => {
    if (focus) {
      setStatus("all");
      setTimeout(() => document.getElementById(`sd-oi-${focus}`)?.scrollIntoView({ block: "center" }), 0);
    }
  }, [focus]);
  const items = ins.open_items.filter((o) => (status === "all" || o.status === status) && (!kind.length || kind.includes(o.kind)) && (!owner.length || owner.includes(o.owner)));
  const opts = (vals: string[]) => [...new Set(vals)].map((v) => ({ value: v, label: v, count: vals.filter((x) => x === v).length }));
  const nOpen = ins.open_items.filter((o) => o.status === "open").length;
  const openNow = items.filter((o) => o.status === "open");
  if (!ins.open_items.length) return <p className="sd-ins-pane sd-muted">{t("ins.noOpen")}</p>;
  return (
    <div className="sd-ins-pane">
      <div className="sd-ins-filters">
        <Tabs
          label={t("filter.state")}
          value={status}
          onChange={setStatus}
          options={[
            { value: "open", label: t("filter.open"), count: nOpen },
            { value: "resolved", label: t("ins.resolved"), count: ins.open_items.length - nOpen },
            { value: "all", label: t("filter.all"), count: ins.open_items.length },
          ]}
        />
        <FilterMenu icon={<CircleAlert className="sd-icon" />} label={t("ins.kind")} options={opts(ins.open_items.map((o) => o.kind))} selected={kind} onChange={setKind} findPlaceholder={t("filter.find")} emptyText={t("filter.none")} clearLabel={t("filter.clearOne")} />
        <FilterMenu icon={<Scale className="sd-icon" />} label={t("ins.owner")} options={opts(ins.open_items.map((o) => o.owner))} selected={owner} onChange={setOwner} findPlaceholder={t("filter.find")} emptyText={t("filter.none")} clearLabel={t("filter.clearOne")} />
        <span className="sd-toolbar-gap" />
        {openNow.length ? (
          <button type="button" className="sd-btn" title={t("ins.handHint")} onClick={() => void hand(openItemsPrompt(ins.topic, openNow, { file }))}>
            <MessageSquarePlus className="sd-icon" />
            {t("ins.askOpen", { n: openNow.length })}
          </button>
        ) : null}
      </div>
      {items.length ? (
        <div className="sd-card sd-card-flush">
          {items.map((o) => (
            <OiRow key={o.id} o={o} goCheck={goCheck} focus={focus === o.id} />
          ))}
        </div>
      ) : null}
      {!items.length ? <p className="sd-muted sd-ins-none">{t("filter.emptyHint")}</p> : null}
    </div>
  );
}

// ── Decisions ────────────────────────────────────────────────────────────
function DecisionsTab({ ins, focus, goDecision }: { ins: Insight; focus: string | null; goDecision: (id: string) => void }) {
  const t = useT();
  const by = useMemo(() => supersededBy(ins), [ins]);
  const list = [...ins.decisions].sort((a, b) => b.at.localeCompare(a.at));
  useEffect(() => {
    if (focus) document.getElementById(`sd-dec-${focus}`)?.scrollIntoView({ block: "center" });
  }, [focus]);
  if (!list.length) return <p className="sd-ins-pane sd-muted">{t("ins.noDecisions")}</p>;
  return (
    <div className="sd-ins-pane">
      <div className="sd-card sd-card-flush">
        {list.map((d) => (
          <DecRow key={d.id} d={d} next={by.get(d.id)} goDecision={goDecision} focus={focus === d.id} />
        ))}
      </div>
    </div>
  );
}

// ── Map ──────────────────────────────────────────────────────────────────
function MapTab({ api, topic, stamp, focus }: { api: ReturnType<typeof insightApi>; topic: TopicFile; stamp: string; focus: string | null }) {
  const t = useT();
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<Set<string>>(() => new Set(focus ? [focus] : topic.diagrams.slice(0, 1)));
  const needle = q.trim().toLowerCase();
  const shown = topic.diagrams.filter((f) => has(needle, f));
  const allOpen = shown.length > 0 && shown.every((f) => open.has(f));
  if (!topic.diagrams.length)
    return (
      <div className="sd-ins-pane">
        <p className="sd-muted">
          <Network className="sd-icon" /> {t("ins.noDiagrams", { dir: `${topic.dir}/diagrams/` })}
        </p>
      </div>
    );
  return (
    <div className="sd-ins-pane">
      <div className="sd-ins-filters">
        {topic.diagrams.length > 1 ? (
          <label className="sd-search">
            <Search className="sd-icon" />
            <input type="search" value={q} placeholder={t("ins.searchDiagrams", { n: topic.diagrams.length })} aria-label={t("ins.searchDiagrams", { n: topic.diagrams.length })} onChange={(e) => setQ(e.target.value)} />
          </label>
        ) : null}
        <span className="sd-toolbar-gap" />
        <button type="button" className="sd-btn" onClick={() => setOpen(allOpen ? new Set() : new Set(shown))}>
          {allOpen ? t("ins.collapseAll") : t("ins.expandAll")}
        </button>
      </div>
      {topic.diagramsOmitted ? <p className="sd-notice sd-notice-warn">{t("ins.diagramsOmitted", { n: topic.diagramsOmitted })}</p> : null}
      {shown.map((f) => (
        <DiagramCard
          key={f}
          api={api}
          path={`${topic.dir}/diagrams/${f}`}
          stamp={stamp}
          open={open.has(f)}
          onToggle={() =>
            setOpen((s) => {
              const n = new Set(s);
              n.has(f) ? n.delete(f) : n.add(f);
              return n;
            })
          }
        />
      ))}
      {!shown.length ? <p className="sd-muted sd-ins-none">{t("filter.emptyHint")}</p> : null}
    </div>
  );
}
