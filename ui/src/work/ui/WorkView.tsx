import type { View } from "@schema/View";
import { CircleAlert, Columns3, GanttChart, List, RefreshCw, Search, Settings2, User, X, Tag } from "lucide-react";
import { type ReactNode, useCallback, useEffect, useMemo, useState } from "react";
import { useHost } from "../../host/context";
import { CoreError } from "../../host/port";
import { useT } from "../../i18n";
import { ChoiceMenu, useNotify } from "../../kit/overlay";
import { Avatar, Label } from "../../kit/visual";
import { NOBODY, applyFilter, columnMeta, counts } from "../board";
import type { Zoom } from "../gantt";
import { ConflictError, type Ticket, issueClient } from "../issues";
import { type Mr, type Pipeline, reviewClient } from "../review";
import { type Target, runner } from "../transport";
import { IssueDrawer } from "./IssueDrawer";
import { MrDrawer, PipelineDrawer } from "./ReviewDrawers";
import { errText } from "./drawer";
import { IssueBoard, IssueList, IssueTimeline, MrList, PipelineList } from "./layouts";

type Layout = "board" | "list" | "timeline";
type Data =
  | { kind: "issues"; items: Ticket[]; columns: string[] }
  | { kind: "mrs"; items: Mr[] }
  | { kind: "pipelines"; items: Pipeline[] };

/** URL params the view keeps: layout, zoom, q, who, label, closed, open. */
export interface ViewParams {
  get(k: string): string | null;
}

const ZOOMS: Zoom[] = ["day", "week", "month"];

/**
 * One saved view: issues as board, list or timeline; merge requests or pipelines as lists. Filters
 * and the open item live in the URL. Write controls render only when this host may write (AC-W02).
 */
export function WorkView(props: {
  view: View;
  target: Target;
  write: boolean;
  params: ViewParams;
  setParams: (patch: Record<string, string | null>, replace?: boolean) => void;
  onEditView: () => void;
}) {
  const t = useT();
  const host = useHost();
  const notify = useNotify();
  const { view, target, params, setParams } = props;
  const run = useMemo(() => runner(host), [host]);
  const issues = useMemo(() => issueClient(target, run), [target, run]);
  const review = useMemo(() => reviewClient(target, run), [target, run]);
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<{ text: string; unauthorized: boolean } | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState<Set<string>>(new Set());
  const [todayTick, setTodayTick] = useState(0);

  const groupPipelines = view.kind === "pipelines" && view.scope === "group";

  const load = useCallback(async () => {
    if (groupPipelines) return;
    setLoading(true);
    setError(null);
    try {
      if (view.kind === "issues") {
        const items = await issues.list();
        setData({ kind: "issues", items, columns: issues.columns() });
      } else if (view.kind === "mrs") setData({ kind: "mrs", items: await review.mrs() });
      else setData({ kind: "pipelines", items: await review.pipelines() });
    } catch (e) {
      setError({ text: errText(e), unauthorized: e instanceof CoreError && e.kind === "Unauthorized" });
    } finally {
      setLoading(false);
    }
  }, [view.kind, issues, review, groupPipelines]);

  useEffect(() => {
    setData(null);
    void load();
  }, [load]);

  // ── filters from the URL ──
  const layout: Layout = view.kind === "issues" ? ((params.get("layout") as Layout | null) ?? "board") : "list";
  const zoom: Zoom = ZOOMS.includes(params.get("zoom") as Zoom) ? (params.get("zoom") as Zoom) : "week";
  const filter = {
    q: params.get("q") ?? "",
    person: params.get("who"),
    label: params.get("label"),
    closed: params.get("closed") === "1" || layout === "board" || layout === "timeline",
  };
  const openId = params.get("open");
  const [q, setQ] = useState(filter.q);
  useEffect(() => setQ(params.get("q") ?? ""), [view.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const h = setTimeout(() => q !== filter.q && setParams({ q: q || null }, true), 200);
    return () => clearTimeout(h);
  }, [q]); // eslint-disable-line react-hooks/exhaustive-deps

  const people = useCallback(
    (x: Ticket | Mr | Pipeline): string[] =>
      "assignees" in x ? x.assignees : "reviewers" in x ? [x.author] : x.user ? [x.user] : [],
    [],
  );
  const columns = data?.kind === "issues" ? data.columns : [];
  const all: Array<Ticket | Mr | Pipeline> = data?.items ?? [];
  const shown = useMemo(
    () =>
      applyFilter(
        all.map((x) => ({ ...x, labels: "labels" in x ? x.labels : [], title: "title" in x ? x.title : x.ref })),
        filter,
        people,
      ),
    [all, filter.q, filter.person, filter.label, filter.closed, people], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const personChoices = useMemo(() => {
    const c = counts(all.map(people));
    return [
      ...(view.kind === "issues" ? [{ value: NOBODY, label: t("filter.nobody") }] : []),
      ...c.map(([v, n]) => ({ value: v, label: v, count: n, icon: <Avatar name={v} /> })),
    ];
  }, [all, people, view.kind, t]);
  const labelChoices = useMemo(
    () => counts(all.map((x) => ("labels" in x ? x.labels : [])), columns).map(([v, n]) => ({ value: v, label: v, count: n, icon: <Label name={v} /> })),
    [all, columns],
  );
  const filtered = !!(filter.q || filter.person || filter.label);

  // ── item updates ──
  type Item = Ticket | Mr | Pipeline;
  const replace = (x: Item) =>
    setData((d) => (d ? ({ ...d, items: (d.items as Item[]).map((y) => (y.id === x.id ? x : y)) } as unknown as Data) : d));

  const move = async (x: Ticket, column: string) => {
    setBusy((b) => new Set(b).add(x.id));
    try {
      const moved = await issues.move(x, column);
      replace(moved);
      notify(t("board.moved", { key: x.key, column: columnMeta(column).label }));
    } catch (e) {
      if (e instanceof ConflictError) replace(e.latest);
      notify(t("board.moveFailed", { key: x.key, message: e instanceof ConflictError ? t("drawer.conflict") : errText(e) }), "error");
    } finally {
      setBusy((b) => {
        const n = new Set(b);
        n.delete(x.id);
        return n;
      });
    }
  };

  const open = (id: string | null) => setParams({ open: id });
  const opened = openId ? all.find((x) => x.id === openId) : undefined;

  // ── header ──
  const toolbar = (
    <div className="sd-toolbar">
      <label className="sd-search">
        <Search className="sd-icon" />
        <span className="sd-visually-hidden">{t("filter.search")}</span>
        <input type="search" value={q} placeholder={t("filter.search")} onChange={(e) => setQ(e.target.value)} />
      </label>
      <ChoiceMenu
        triggerClass={filter.person ? "sd-chip sd-chip-on" : "sd-chip"}
        triggerLabel={view.kind === "issues" ? t("filter.assignee") : t("filter.author")}
        trigger={
          <>
            <User className="sd-icon" />
            <span className="sd-chip-text">
              {filter.person === NOBODY ? t("filter.nobody") : (filter.person ?? (view.kind === "issues" ? t("filter.assignee") : t("filter.author")))}
            </span>
          </>
        }
        choices={personChoices}
        selected={filter.person}
        searchPlaceholder={t("filter.find")}
        emptyText={t("filter.none")}
        onPick={(v) => setParams({ who: v === filter.person ? null : v })}
      />
      {view.kind !== "pipelines" ? (
        <ChoiceMenu
          triggerClass={filter.label ? "sd-chip sd-chip-on" : "sd-chip"}
          triggerLabel={t("filter.label")}
          trigger={
            <>
              <Tag className="sd-icon" />
              <span className="sd-chip-text">{filter.label ?? t("filter.label")}</span>
            </>
          }
          choices={labelChoices}
          selected={filter.label}
          searchPlaceholder={t("filter.find")}
          emptyText={t("filter.none")}
          onPick={(v) => setParams({ label: v === filter.label ? null : v })}
        />
      ) : null}
      {view.kind === "issues" && layout === "list" ? (
        <label className="sd-inline">
          <span className="sd-toggle">
            <input type="checkbox" checked={filter.closed} onChange={(e) => setParams({ closed: e.target.checked ? "1" : null })} />
            <span />
          </span>
          {t("filter.closed")}
        </label>
      ) : null}
      {filtered ? (
        <button type="button" className="sd-btn sd-btn-ghost" onClick={() => (setQ(""), setParams({ q: null, who: null, label: null }))}>
          <X className="sd-icon" />
          {t("filter.clear")}
        </button>
      ) : null}
      <span className="sd-toolbar-gap" />
      <button
        type="button"
        className="sd-btn sd-btn-ghost sd-btn-icon"
        title={t("view.refresh")}
        aria-label={t("view.refresh")}
        disabled={loading}
        onClick={() => void load()}
      >
        <RefreshCw className={loading ? "sd-icon sd-spin" : "sd-icon"} />
      </button>
      {layout === "timeline" ? (
        <>
          <button type="button" className="sd-btn" onClick={() => setTodayTick((n) => n + 1)}>
            {t("tl.today")}
          </button>
          <div className="sd-seg" role="group" aria-label={t("layout.timeline")}>
            {ZOOMS.map((z) => (
              <button key={z} type="button" aria-pressed={zoom === z} onClick={() => setParams({ zoom: z === "week" ? null : z }, true)}>
                {t(`tl.zoom.${z}`)}
              </button>
            ))}
          </div>
        </>
      ) : null}
      {view.kind === "issues" ? (
        <div className="sd-seg" role="group" aria-label={t("layout.label")}>
          {(
            [
              ["board", Columns3],
              ["list", List],
              ["timeline", GanttChart],
            ] as const
          ).map(([l, Icon]) => (
            <button
              key={l}
              type="button"
              aria-pressed={layout === l}
              title={t(`layout.${l}`)}
              onClick={() => setParams({ layout: l === "board" ? null : l }, true)}
            >
              <Icon className="sd-icon" />
              <span className="sd-hide-narrow">{t(`layout.${l}`)}</span>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );

  let body: ReactNode;
  if (groupPipelines) {
    body = (
      <State icon={<CircleAlert className="sd-icon" />} title={view.name} text={t("view.problem.pipelinesGroup")}>
        <button type="button" className="sd-btn" onClick={props.onEditView}>
          <Settings2 className="sd-icon" />
          {t("view.edit")}
        </button>
      </State>
    );
  } else if (error && !data) {
    body = (
      <State icon={<CircleAlert className="sd-icon sd-tone-bad" />} title={t("view.loadFailed", { name: view.name })} text={error.unauthorized ? t("error.unauthorized") : error.text}>
        <button type="button" className="sd-btn" onClick={() => void load()}>
          {t("common.retry")}
        </button>
      </State>
    );
  } else if (!data) {
    body = <Skeleton layout={layout} />;
  } else if (shown.length === 0) {
    body = filtered ? (
      <State icon={<Search className="sd-icon" />} title={t("filter.empty")}>
        <button type="button" className="sd-btn" onClick={() => (setQ(""), setParams({ q: null, who: null, label: null }))}>
          {t("filter.clear")}
        </button>
      </State>
    ) : layout === "board" ? (
      <IssueBoard tickets={[]} columns={columns} write={props.write} selected={null} busy={busy} onOpen={() => undefined} onMove={() => undefined} />
    ) : (
      <State icon={<List className="sd-icon" />} title={t(`list.empty.${view.kind}`)} />
    );
  } else if (data.kind === "issues") {
    const items = shown as Ticket[];
    body =
      layout === "board" ? (
        <IssueBoard tickets={items} columns={columns} write={props.write} selected={openId} busy={busy} onOpen={(x) => open(x.id)} onMove={(x, c) => void move(x, c)} />
      ) : layout === "timeline" ? (
        <IssueTimeline tickets={items} columns={columns} zoom={zoom} todayTick={todayTick} onOpen={(x) => open(x.id)} />
      ) : (
        <IssueList tickets={items} columns={columns} selected={openId} onOpen={(x) => open(x.id)} />
      );
  } else if (data.kind === "mrs") {
    body = <MrList mrs={shown as Mr[]} selected={openId} onOpen={(m) => open(m.id)} />;
  } else {
    body = <PipelineList pipelines={shown as Pipeline[]} selected={openId} onOpen={(p) => open(p.id)} />;
  }

  return (
    <>
      {toolbar}
      {error && data ? (
        <div className="sd-notice sd-notice-error sd-notice-row sd-inset" role="alert">
          <p>{t("view.loadFailed", { name: view.name })}: {error.text}</p>
          <button type="button" className="sd-btn" onClick={() => void load()}>
            {t("common.retry")}
          </button>
        </div>
      ) : null}
      <div className="sd-content" aria-busy={loading}>
        {body}
      </div>

      {opened && data?.kind === "issues" ? (
        <IssueDrawer
          ticket={opened as Ticket}
          client={issues}
          write={props.write}
          columns={columns}
          knownLabels={labelChoices.map((c) => c.value)}
          canEditLabels={target.platform !== "linear"}
          onChange={replace}
          onMove={(x, c) => move(x, c)}
          onClose={() => open(null)}
        />
      ) : null}
      {opened && data?.kind === "mrs" ? (
        <MrDrawer mr={opened as Mr} client={review} write={props.write} onChange={replace} onClose={() => open(null)} />
      ) : null}
      {opened && data?.kind === "pipelines" ? (
        <PipelineDrawer pipeline={opened as Pipeline} client={review} write={props.write} onChange={replace} onClose={() => open(null)} />
      ) : null}
    </>
  );
}

export function State(props: { icon: ReactNode; title: string; text?: string; children?: ReactNode }) {
  return (
    <div className="sd-state">
      <span className="sd-state-icon">{props.icon}</span>
      <h2>{props.title}</h2>
      {props.text ? <p>{props.text}</p> : null}
      {props.children}
    </div>
  );
}

function Skeleton({ layout }: { layout: Layout }) {
  if (layout === "board")
    return (
      <div className="sd-board" aria-hidden="true">
        {[0, 1, 2, 3].map((c) => (
          <div key={c} className="sd-col">
            <div className="sd-col-head">
              <span className="sd-skeleton" style={{ width: 90, height: 12 }} />
            </div>
            <div className="sd-col-list">
              {Array.from({ length: 4 - (c % 3) }, (_, i) => (
                <div key={i} className="sd-skeleton" style={{ height: 76 }} />
              ))}
            </div>
          </div>
        ))}
      </div>
    );
  return (
    <div className="sd-list" aria-hidden="true">
      {Array.from({ length: 8 }, (_, i) => (
        <div key={i} className="sd-row">
          <span className="sd-skeleton" style={{ width: 14, height: 14, borderRadius: 7 }} />
          <span className="sd-row-main">
            <span className="sd-skeleton" style={{ width: `${40 + ((i * 17) % 40)}%`, height: 12 }} />
            <span className="sd-skeleton" style={{ width: 140, height: 10 }} />
          </span>
          <span />
        </div>
      ))}
    </div>
  );
}
