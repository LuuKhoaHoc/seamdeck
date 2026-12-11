import type { Check } from "@schema/Check";
import type { Insight } from "@schema/Insight";
import type { OpenItem } from "@schema/OpenItem";
import {
  BookOpen,
  ChevronDown,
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
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useHost } from "../host/context";
import { useT } from "../i18n";
import { Confirm, FilterMenu, MenuItem, MenuTitle, Popover, Tabs, useNotify } from "../kit/overlay";
import { DiagramCard } from "./Diagram";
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
const fmtDate = (iso?: string) => {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
};

/** Put text in the chat composer when the host has one, else copy it (BR-X04: never sends). */
export function useHand() {
  const host = useHost();
  const t = useT();
  const notify = useNotify();
  return useCallback(
    async (text: string) => {
      if (host.addToChat) {
        await host.addToChat(text);
        notify(t("drawer.added"));
      } else {
        await navigator.clipboard?.writeText(text);
        notify(t("ins.copiedPrompt"));
      }
    },
    [host, notify, t],
  );
}

export function StatusDot({ s, title }: { s: Shown; title?: string }) {
  const Icon = s === "pass" ? CircleCheck : s === "fail" ? CircleX : CircleDashed;
  return <Icon className={`sd-icon sd-ins-${s}`} aria-label={title} />;
}

export function useProject(): [string | null, (p: string | null) => void, string[]] {
  const host = useHost();
  // A desktop host has one open project; the web host only suggests one, the page may switch.
  const fixed = host.id === "web" ? null : host.project();
  const [recent, setRecent] = useState<string[]>(() => {
    let list: string[] = [];
    try {
      const v = JSON.parse(localStorage.getItem(PROJECT_KEY) ?? "[]");
      list = Array.isArray(v) ? v.filter((x) => typeof x === "string") : [];
    } catch {
      // a broken entry is ignored
    }
    const named = host.id === "web" ? host.project() : null;
    return named ? [named, ...list.filter((x) => x !== named)] : list;
  });
  const pick = useCallback((p: string | null) => {
    setRecent((r) => {
      const next = p ? [p, ...r.filter((x) => x !== p)].slice(0, 8) : r.slice(1);
      localStorage.setItem(PROJECT_KEY, JSON.stringify(next));
      return next;
    });
  }, []);
  return [fixed ?? recent[0] ?? null, pick, fixed ? [] : recent];
}

/** The Insight page: topics of one project, each as Brief, Checks, Open items, Decisions and Map. */
export function InsightPage(props: { params: URLSearchParams; setParams: (p: Record<string, string | null>, replace?: boolean) => void; lead: ReactNode; canDelete: boolean }) {
  const t = useT();
  const host = useHost();
  const [project, pickProject, recent] = useProject();
  const api = useMemo(() => (project ? insightApi(host, project) : null), [host, project]);
  const [res, setRes] = useState<ReadResult | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [stamp, setStamp] = useState("");
  const sig = useRef("");

  const tick = useCallback(async () => {
    if (!api) return;
    try {
      const r = await api.read();
      const s = signature(r);
      if (s !== sig.current) {
        sig.current = s;
        setRes(r);
        setStamp(String(Date.now()));
      }
      setErr(null);
    } catch (e) {
      setErr((e as Error).message);
    }
  }, [api]);

  useEffect(() => {
    sig.current = "";
    setRes(null);
    setErr(null);
    void tick();
    const h = setInterval(() => document.visibilityState === "visible" && void tick(), POLL);
    return () => clearInterval(h);
  }, [tick]);

  const topics = res?.topics ?? [];
  const slug = props.params.get("topic");
  const topic = topics.find((x) => x.dir === slug) ?? topics[0];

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
  } else if (!topic) {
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
        <BookOpen className="sd-icon sd-muted" />
        <h1 className="sd-ins-brand">{t("nav.insight")}</h1>
        {topic && topics.length ? (
          <>
            <span className="sd-muted">/</span>
            <Popover
              className="sd-viewpick"
              button={({ open, toggle }) => (
                <button type="button" className="sd-viewname" aria-expanded={open} aria-haspopup="menu" title={t("ins.switchTopic")} onClick={toggle}>
                  <span className="sd-ellipsis">{topicTitle(topic)}</span>
                  {topics.length > 1 ? <span className="sd-nav-count">{t("ins.nTopics", { n: topics.length })}</span> : null}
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
          <button type="button" className="sd-btn sd-btn-ghost sd-ins-project" title={project} onClick={() => props.setParams({ pick: "1" })} disabled={host.id !== "web" && !!host.project()}>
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

function ProjectPicker(props: { recent: string[]; current: string | null; onPick: (p: string) => void }) {
  const t = useT();
  const [v, setV] = useState(props.current ?? "");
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
        <p>{t("ins.pickHint")}</p>
        <div className="sd-ins-pick-row">
          <input className="sd-input sd-mono" value={v} placeholder="/home/me/code/app" aria-label={t("ins.projectPath")} onChange={(e) => setV(e.target.value)} autoFocus />
          <button type="submit" className="sd-btn sd-btn-primary" disabled={!v.trim().startsWith("/") && !/^[a-z]:\\/i.test(v.trim())}>
            {t("ins.open")}
          </button>
        </div>
        {props.recent.length ? (
          <ul className="sd-ins-recent">
            {props.recent.map((p) => (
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
  const tab: InsTab = isTab(tabParam) ? tabParam : "checks";
  const setTab = (x: InsTab, item?: string) => props.setParams({ tab: x, item: item ?? null }, true);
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

  return (
    <div className="sd-content">
    <div className="sd-ins">
      <header className="sd-ins-head">
        <div className="sd-ins-title">
          <h2>{topicTitle(topic)}</h2>
          <code className="sd-tag">{ins.topic}</code>
          {ins.refs.map((r) => (
            <span key={r} className="sd-tag sd-tag-ref">
              {r}
            </span>
          ))}
          <span className="sd-toolbar-gap" />
          {props.canDelete ? (
            <button type="button" className="sd-btn sd-btn-ghost sd-btn-icon" aria-label={t("ins.delete")} title={t("ins.delete")} onClick={() => setAsking(true)}>
              <Trash2 className="sd-icon" />
            </button>
          ) : null}
        </div>
        <p className="sd-ins-goal">{ins.brief.goal}</p>
        <div className="sd-ins-stats">
          <button type="button" onClick={() => setTab("checks")}>
            <b className="sd-num">{n.total}</b>
            {t("ins.tab.checks")}
            <em className={n.fail ? "sd-tone-bad" : undefined}>{t("ins.statsChecks", { pass: n.pass, fail: n.fail, nv: n.not_verified })}</em>
            <Bar n={n} />
          </button>
          <button type="button" onClick={() => setTab("open")}>
            <b className="sd-num">{openItems.length}</b>
            {t("ins.tab.open")}
            <em>{t("ins.statsOpen", { blockers: openItems.filter((o) => o.kind === "blocker").length })}</em>
          </button>
          <button type="button" onClick={() => setTab("decisions")}>
            <b className="sd-num">{ins.decisions.length}</b>
            {t("ins.tab.decisions")}
            <em>{t("ins.statsDecisions", { n: supersededBy(ins).size })}</em>
          </button>
          <button type="button" onClick={() => setTab("map")}>
            <b className="sd-num">{topic.diagrams.length}</b>
            {t("ins.tab.map")}
            <em>{t("ins.statsMap")}</em>
          </button>
        </div>
        <StaleBanner stale={stale} onShow={() => props.setParams({ tab: "checks", flag: "stale" }, true)} />
        {topic.warnings.length ? (
          <details className="sd-ins-warn">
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
        <ErrorCards res={props.res} />
      </header>
      <div className="sd-ins-tabs">
        <Tabs
          label={t("ins.sections")}
          value={tab}
          onChange={(x) => setTab(x)}
          options={[
            { value: "brief", label: t("ins.tab.brief") },
            { value: "checks", label: t("ins.tab.checks"), count: checks.length },
            { value: "open", label: t("ins.tab.open"), count: openItems.length },
            { value: "decisions", label: t("ins.tab.decisions"), count: ins.decisions.length },
            { value: "map", label: t("ins.tab.map"), count: topic.diagrams.length },
          ]}
        />
      </div>
      {tab === "brief" ? <BriefTab ins={ins} /> : null}
      {tab === "checks" ? (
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
      ) : null}
      {tab === "open" ? <OpenTab ins={ins} file={file} focus={focus} goCheck={(id) => setTab("checks", id)} /> : null}
      {tab === "decisions" ? <DecisionsTab ins={ins} focus={focus} goDecision={(id) => setTab("decisions", id)} /> : null}
      {tab === "map" ? <MapTab api={api} topic={topic} stamp={props.stamp} focus={focus} /> : null}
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

function Bar({ n }: { n: { total: number; pass: number; fail: number; not_verified: number } }) {
  if (!n.total) return <span className="sd-ins-bar" />;
  return (
    <span className="sd-ins-bar" aria-hidden="true">
      {(["pass", "fail", "not_verified"] as const).map((k) => (n[k] ? <i key={k} className={`sd-ins-seg-${k}`} style={{ flexGrow: n[k] }} /> : null))}
    </span>
  );
}

function StaleBanner({ stale, onShow }: { stale: StaleResult | null; onShow: () => void }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  if (!stale) return null;
  const rows = stale.checks.filter((r) => r.stale === true);
  if (!stale.head)
    return (
      <p className="sd-ins-fresh sd-muted">
        <GitCommitHorizontal className="sd-icon" />
        {t("ins.noGit")}
      </p>
    );
  if (!rows.length)
    return (
      <p className="sd-ins-fresh">
        <CircleCheck className="sd-icon sd-tone-ok" />
        {t("ins.fresh", { head: shortSha(stale.head) })}
      </p>
    );
  const files = [...new Set(rows.flatMap((r) => r.changed))];
  return (
    <div className="sd-ins-stale" role="status">
      <button type="button" className="sd-ins-stale-head" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <TriangleAlert className="sd-icon" />
        <span>
          <b>{t("ins.mayBeOld")}</b> · {t("ins.staleCount", { n: rows.length, head: shortSha(stale.head) })}
        </span>
        <ChevronRight className="sd-icon sd-icon-xs sd-caret" data-open={open} />
      </button>
      {open ? (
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
          <button type="button" className="sd-btn" onClick={onShow}>
            {t("ins.showStale")}
          </button>
        </div>
      ) : null}
    </div>
  );
}

// ── Brief ────────────────────────────────────────────────────────────────
function BriefTab({ ins }: { ins: Insight }) {
  const t = useT();
  const host = useHost();
  const b = ins.brief;
  const w = briefWords(ins);
  const list = (title: string, items?: string[]) =>
    items?.length ? (
      <section className="sd-ins-sec">
        <h3>{title}</h3>
        <ul>
          {items.map((x) => (
            <li key={x}>{x}</li>
          ))}
        </ul>
      </section>
    ) : null;
  return (
    <div className="sd-ins-pane">
      {w > BRIEF_WORDS ? (
        <p className="sd-notice sd-notice-warn">
          <TriangleAlert className="sd-icon" />
          {t("ins.briefLong", { n: w, max: BRIEF_WORDS })}
        </p>
      ) : null}
      <section className="sd-ins-sec">
        <h3>{t("ins.goal")}</h3>
        <p className="sd-ins-lead">{b.goal}</p>
      </section>
      <div className="sd-ins-cols">
        {list(t("ins.actors"), b.actors)}
        {list(t("ins.inScope"), b.in_scope)}
        {list(t("ins.outScope"), b.out_of_scope)}
      </div>
      {b.sources?.length ? (
        <section className="sd-ins-sec">
          <h3>{t("ins.sources")}</h3>
          <ul className="sd-ins-links">
            {b.sources.map((s) => (
              <li key={s}>
                <FileText className="sd-icon sd-muted" />
                {isUrl(s) ? (
                  <button type="button" className="sd-linkbtn" onClick={() => host.openUrl(s, true)}>
                    {s}
                  </button>
                ) : (
                  <code>{s}</code>
                )}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {ins.refs.length ? (
        <section className="sd-ins-sec">
          <h3>{t("ins.refs")}</h3>
          <p className="sd-ins-taglist">
            {ins.refs.map((r) => (
              <span key={r} className="sd-tag sd-tag-ref">
                {r}
              </span>
            ))}
          </p>
        </section>
      ) : null}
    </div>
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
      has(q, c.id, c.text, c.how, c.automated),
  );
  const groups = LAYERS.map((l) => [l, rows.filter((c) => c.layer === l)] as const).filter(([, cs]) => cs.length);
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
  const copy = (text: string) => navigator.clipboard?.writeText(text).then(() => notify(t("drawer.copied")));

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
        <span className="sd-ins-right">
        <span className="sd-muted sd-num sd-ins-count">{t("filter.nOfM", { n: rows.length, m: checks.length })}</span>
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
      {groups.map(([l, cs]) => {
        const n = count(cs);
        return (
          <section key={l} className="sd-ins-group" aria-label={l}>
            <h3 className="sd-ins-group-head">
              <span className="sd-tag">{l.toUpperCase()}</span>
              <span className="sd-muted sd-num">{t("ins.statsChecks", { pass: n.pass, fail: n.fail, nv: n.not_verified })}</span>
            </h3>
            <ul className="sd-ins-list">
              {cs.map((c) => (
                <CheckRow key={c.id} c={c} q={q} open={open.has(c.id)} focus={props.focus === c.id} onToggle={() => toggle(c.id)} stale={props.staleIds.get(c.id)} blockers={blocked.get(c.id) ?? []} goOpen={props.goOpen} />
              ))}
            </ul>
          </section>
        );
      })}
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
  return (
    <li id={`sd-chk-${c.id}`} className="sd-ins-item" data-open={props.open || undefined} data-focus={props.focus || undefined}>
      <button type="button" className="sd-ins-item-head" aria-expanded={props.open} onClick={props.onToggle}>
        <StatusDot s={s} title={t(`ins.st.${s}`)} />
        <code className="sd-ins-id">{c.id}</code>
        <span className="sd-ins-item-text">
          <Mark text={c.text} q={props.q ?? ""} />
        </span>
        <span className="sd-ins-meta">
          {missingEvidence(c) ? <span className="sd-tag sd-tag-warn">{t("ins.noEvidence")}</span> : null}
          {isStale ? <span className="sd-tag sd-tag-warn">{props.staleLabel ?? t("ins.recheck")}</span> : null}
          {props.blockers?.length ? <span className="sd-tag sd-tag-bad">{t("ins.blockedBy", { id: props.blockers[0]?.id ?? "" })}</span> : null}
          {c.how ? (
            <span className="sd-muted sd-ins-how sd-ellipsis" title={c.how}>
              {c.how}
            </span>
          ) : null}
        </span>
      </button>
      {props.open ? (
        <div className="sd-ins-item-body">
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
          </dl>
          {c.evidence.length ? (
            <div className="sd-ins-evidence">
              <span className="sd-muted">{t("ins.evidence")}</span>
              {c.evidence.map((e) =>
                isUrl(e) ? (
                  <button key={e} type="button" className="sd-linkbtn" onClick={() => host.openUrl(e, true)}>
                    {e}
                  </button>
                ) : (
                  <code key={e}>{e}</code>
                ),
              )}
            </div>
          ) : null}
          {isStale && props.stale?.changed.length ? (
            <p className="sd-muted">
              {t("ins.changedFiles")}: {props.stale.changed.slice(0, 8).join(", ")}
            </p>
          ) : null}
          {props.blockers?.length ? (
            <ul className="sd-ins-blockers">
              {props.blockers.map((o) => (
                <li key={o.id}>
                  <CircleAlert className="sd-icon sd-tone-bad" />
                  <button type="button" className="sd-linkbtn" onClick={() => props.goOpen?.(o.id)}>
                    {o.id}
                  </button>
                  <span>{o.text}</span>
                  <span className="sd-muted">· {o.owner}</span>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
    </li>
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
    if (focus) setStatus("all");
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
      <ul className="sd-ins-list">
        {items.map((o) => (
          <li key={o.id} id={`sd-oi-${o.id}`} className="sd-ins-card" data-focus={focus === o.id || undefined}>
            <div className="sd-ins-card-head">
              <span className={`sd-tag ${o.kind === "blocker" ? "sd-tag-bad" : o.kind === "risk" ? "sd-tag-warn" : ""}`}>{o.kind}</span>
              <code className="sd-ins-id">{o.id}</code>
              <span className="sd-ins-item-text">{o.text}</span>
              <span className="sd-muted">{o.owner}</span>
              {o.status === "resolved" ? <CircleCheck className="sd-icon sd-tone-ok" aria-label={t("ins.resolved")} /> : null}
            </div>
            {o.status === "resolved" ? (
              o.resolution ? (
                <p className="sd-ins-res">{o.resolution}</p>
              ) : (
                <p className="sd-tone-bad">{t("ins.noResolution")}</p>
              )
            ) : null}
            {o.blocks?.length ? (
              <p className="sd-ins-taglist">
                <span className="sd-muted">{t("ins.blocks")}</span>
                {o.blocks.map((id) => (
                  <button key={id} type="button" className="sd-tag sd-tag-link" onClick={() => goCheck(id)}>
                    {id}
                  </button>
                ))}
              </p>
            ) : null}
          </li>
        ))}
      </ul>
      {!items.length ? <p className="sd-muted sd-ins-none">{t("filter.emptyHint")}</p> : null}
    </div>
  );
}

// ── Decisions ────────────────────────────────────────────────────────────
function DecisionsTab({ ins, focus, goDecision }: { ins: Insight; focus: string | null; goDecision: (id: string) => void }) {
  const t = useT();
  const host = useHost();
  const by = useMemo(() => supersededBy(ins), [ins]);
  const list = [...ins.decisions].sort((a, b) => b.at.localeCompare(a.at));
  useEffect(() => {
    if (focus) document.getElementById(`sd-dec-${focus}`)?.scrollIntoView({ block: "center" });
  }, [focus]);
  if (!list.length) return <p className="sd-ins-pane sd-muted">{t("ins.noDecisions")}</p>;
  return (
    <div className="sd-ins-pane">
      <ol className="sd-ins-list sd-ins-timeline">
        {list.map((d) => {
          const next = by.get(d.id);
          return (
            <li key={d.id} id={`sd-dec-${d.id}`} className="sd-ins-card" data-old={next ? true : undefined} data-focus={focus === d.id || undefined}>
              <div className="sd-ins-card-head">
                <code className="sd-ins-id">{d.id}</code>
                <span className="sd-ins-item-text sd-ins-decision">{d.decision}</span>
                <time className="sd-muted" dateTime={d.at}>
                  {fmtDate(d.at)}
                </time>
              </div>
              <p className="sd-ins-why">{d.why}</p>
              <p className="sd-ins-taglist sd-muted">
                <span>{actorName(d.by)}</span>
                {d.supersedes ? (
                  <>
                    <span>· {t("ins.replaces")}</span>
                    <button type="button" className="sd-tag sd-tag-link" onClick={() => goDecision(d.supersedes as string)}>
                      {d.supersedes}
                    </button>
                  </>
                ) : null}
                {next ? (
                  <>
                    <span>· {t("ins.replacedBy")}</span>
                    <button type="button" className="sd-tag sd-tag-link" onClick={() => goDecision(next.id)}>
                      {next.id}
                    </button>
                  </>
                ) : null}
                {(d.sources ?? []).map((s) =>
                  isUrl(s) ? (
                    <button key={s} type="button" className="sd-linkbtn" onClick={() => host.openUrl(s, true)}>
                      {t("ins.source")}
                    </button>
                  ) : (
                    <code key={s}>{s}</code>
                  ),
                )}
              </p>
            </li>
          );
        })}
      </ol>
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
