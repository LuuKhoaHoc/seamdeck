import type { Connection } from "@schema/Connection";
import type { View } from "@schema/View";
import { BookOpen, Layers, Menu, Plus, Settings } from "lucide-react";
import { type ReactNode, useCallback, useEffect, useMemo, useState } from "react";
import { type Pong, coreApi } from "../core/api";
import { useHost } from "../host/context";
import { CoreError } from "../host/port";
import { useT } from "../i18n";
import { ToastProvider } from "../kit/overlay";
import { PipeGlyph } from "../kit/visual";
import { whoami } from "../work/extra";
import { useBadge } from "../work/load";
import { EditDialog, type EditTarget } from "../work/ui/EditDialog";
import { SettingsPage, type Tab } from "../settings/SettingsPage";
import { resolve, runner } from "../work/transport";
import { KIND_ICON, State, WorkView } from "../work/ui/WorkView";
import { InsightPage } from "../insight/InsightPage";
import { type Route, useRoute, viewHref } from "./route";


interface Loaded {
  views: View[];
  connections: Connection[];
  active: string | null;
  pong: Pong;
}

/**
 * The whole app: a sidebar of saved views (Linear), the open view, and Settings. The route lives in
 * the URL hash so reloads and links keep the view, its layout and filters.
 */
export function App() {
  const t = useT();
  return (
    <ToastProvider closeLabel={t("common.close")}>
      <Shell />
    </ToastProvider>
  );
}

function Shell() {
  const t = useT();
  const host = useHost();
  const api = useMemo(() => coreApi(host), [host]);
  const [route, go] = useRoute();
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [error, setError] = useState<{ text: string; unauthorized: boolean } | null>(null);
  const [navOpen, setNavOpen] = useState(false);
  const [dialog, setDialog] = useState<EditTarget | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      // First run in a host that kept views before seamdeck: core imports them once (AC-W07).
      const legacy = host.legacyWork ? await host.legacyWork().catch(() => null) : null;
      if (legacy) await api.importLegacy(legacy).catch(() => undefined);
      const [cfg, pong] = await Promise.all([api.getConfig(), api.ping()]);
      setLoaded({ views: cfg.views, connections: cfg.connections, active: cfg.active ?? null, pong });
    } catch (e) {
      setError({ text: (e as Error).message, unauthorized: e instanceof CoreError && e.kind === "Unauthorized" });
    }
  }, [api, host]);
  useEffect(() => {
    void load();
  }, [load]);

  // Home opens the view marked "open first", else the first one.
  useEffect(() => {
    if (route.page !== "home" || !loaded) return;
    const first = loaded.views.find((v) => v.id === loaded.active) ?? loaded.views[0];
    if (first) go(viewHref(first.id), true);
  }, [route.page, loaded, go]);

  useEffect(() => setNavOpen(false), [route]);

  if (error && !loaded)
    return (
      <main className="sd-page">
        <div className="sd-notice sd-notice-error" role="alert">
          <p>{error.unauthorized ? t("error.unauthorized") : t("settings.loadFailed", { message: error.text })}</p>
        </div>
        <button type="button" className="sd-btn" onClick={() => void load()}>
          {t("common.retry")}
        </button>
      </main>
    );
  if (!loaded) return <main className="sd-page sd-muted">{t("common.loading")}</main>;

  const write = loaded.pong.capabilities.write;
  const current = route.page === "view" ? loaded.views.find((v) => v.id === route.id) : undefined;
  const byKind = (["issues", "mrs", "pipelines"] as const).map((k) => [k, loaded.views.filter((v) => v.kind === k)] as const).filter(([, vs]) => vs.length);
  const edit = (type: EditTarget["type"], id: string | null) => setDialog({ type, id });

  const menuBtn = (
    <button type="button" className="sd-btn sd-btn-ghost sd-btn-icon sd-menu-btn" aria-label={t("nav.menu")} onClick={() => setNavOpen(true)}>
      <Menu className="sd-icon" />
    </button>
  );

  return (
    <div className="sd-app" data-nav={navOpen ? "open" : "closed"}>
      <nav className="sd-side" aria-label={t("nav.views")}>
        <div className="sd-brand">
          <span className="sd-brand-mark">
            <Layers className="sd-icon" />
          </span>
          <span className="sd-nav-text">seamdeck</span>
          <button
            type="button"
            className="sd-btn sd-btn-ghost sd-btn-icon"
            title={loaded.connections.length ? t("view.new") : t("conn.add")}
            aria-label={loaded.connections.length ? t("view.new") : t("conn.add")}
            onClick={() => edit(loaded.connections.length ? "view" : "conn", null)}
          >
            <Plus className="sd-icon" />
          </button>
        </div>
        <div className="sd-side-scroll">
          <div className="sd-side-group">
            <a className="sd-nav" href="#/insight" aria-current={route.page === "insight" ? "page" : undefined}>
              <BookOpen className="sd-icon" />
              <span className="sd-nav-text">{t("nav.insight")}</span>
            </a>
          </div>
          {loaded.views.length === 0 ? <p className="sd-side-label">{t("nav.noViews")}</p> : null}
          {byKind.map(([kind, views]) => (
            <div key={kind} className="sd-side-group">
              <div className="sd-side-label">{t(`view.kind.${kind}`)}</div>
              {views.map((v) => (
                <SideItem key={v.id} view={v} current={current?.id === v.id} />
              ))}
            </div>
          ))}
          <div className="sd-side-group">
            <div className="sd-side-label">{t("settings.tabs.connections")}</div>
            {loaded.connections.map((c) => (
              <ConnRow key={c.id} conn={c} onEdit={() => edit("conn", c.id)} />
            ))}
            <button type="button" className="sd-nav" onClick={() => edit("conn", null)}>
              <Plus className="sd-icon" />
              <span className="sd-nav-text">{t("conn.add")}</span>
            </button>
          </div>
        </div>
        <div className="sd-side-foot">
          <a className="sd-nav" href="#/settings" aria-current={route.page === "settings" ? "page" : undefined}>
            <Settings className="sd-icon" />
            <span className="sd-nav-text">{t("nav.settings")}</span>
          </a>
          <div className="sd-mode" title={loaded.pong.host}>
            <span className={write ? "sd-dot sd-dot-ok" : "sd-dot"} />
            {`${write ? t("nav.canWrite") : t("nav.readOnly")} · ${loaded.pong.host}`}
          </div>
        </div>
      </nav>
      <div className="sd-scrim" onClick={() => setNavOpen(false)} />

      <main className="sd-main">
        {current || route.page === "insight" ? null : (
          <header className="sd-topbar">
            {menuBtn}
            <Crumbs route={route} />
          </header>
        )}
        <Page route={route} loaded={loaded} write={write} go={go} onSaved={() => void load()} onEdit={edit} lead={menuBtn} />
      </main>
      {dialog ? (
        <EditDialog
          key={`${dialog.type}:${dialog.id ?? "new"}`}
          target={dialog}
          onClose={() => setDialog(null)}
          onSaved={(viewId) => {
            setDialog(null);
            void load();
            if (viewId) go(viewHref(viewId));
          }}
        />
      ) : null}
    </div>
  );
}

/** A view in the sidebar: open issues or MRs as a count, a pipeline view as its last run's status. */
function SideItem({ view, current }: { view: View; current: boolean }) {
  const b = useBadge(view.id);
  const Icon = KIND_ICON[view.kind];
  return (
    <a className="sd-nav" href={viewHref(view.id)} aria-current={current ? "page" : undefined} title={view.project || view.team || view.name}>
      <Icon className="sd-icon" />
      <span className="sd-nav-text">{view.name}</span>
      {b?.status ? <PipeGlyph status={b.status} tone={(b.tone ?? "idle") as "idle"} /> : b?.count != null ? <span className="sd-nav-count">{b.count}</span> : null}
    </a>
  );
}

/** A connection and who it signs in as; a failed sign-in shows here before any view breaks. */
function ConnRow({ conn, onEdit }: { conn: Connection; onEdit: () => void }) {
  const t = useT();
  const host = useHost();
  const [me, setMe] = useState<{ user?: string; error?: string } | null>(null);
  useEffect(() => {
    let live = true;
    setMe(null);
    whoami(conn, runner(host)).then(
      (user) => live && setMe({ user }),
      (e) => live && setMe({ error: (e as Error).message }),
    );
    return () => {
      live = false;
    };
  }, [conn.platform, conn.via, conn.host, conn.tokenEnv, host]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <button type="button" className="sd-nav sd-conn" onClick={onEdit} title={me?.error ?? t("conn.editTitle")}>
      <span className={`sd-dot ${me?.error ? "sd-dot-bad" : me?.user ? "sd-dot-ok" : ""}`} />
      <span className="sd-nav-text">{conn.name || conn.platform}</span>
      <span className="sd-nav-count sd-ellipsis">{me?.error ? t("conn.signInFailed") : me?.user ? `@${me.user}` : "…"}</span>
    </button>
  );
}

function Crumbs({ route }: { route: Route }) {
  const t = useT();
  if (route.page === "settings")
    return (
      <div className="sd-crumbs">
        <Settings className="sd-icon" />
        <h1>{t("settings.title")}</h1>
      </div>
    );
  return <div className="sd-crumbs" />;
}

function Page(props: {
  route: Route;
  loaded: Loaded;
  write: boolean;
  go: (href: string, replace?: boolean) => void;
  onSaved: () => void;
  onEdit: (type: EditTarget["type"], id: string | null) => void;
  lead: ReactNode;
}) {
  const t = useT();
  const { route, loaded, go } = props;

  if (route.page === "settings")
    return (
      <div className="sd-content">
        <SettingsPage tab={(route.tab as Tab | null) ?? "connections"} onTab={(k) => go(`#/settings/${k}`, true)} onSaved={props.onSaved} />
      </div>
    );

  if (route.page === "insight") {
    const params = route.params;
    const setInsParams = (patch: Record<string, string | null>, replace = false) => {
      const next = new URLSearchParams(params);
      for (const [k, v] of Object.entries(patch)) if (v == null || v === "") next.delete(k);
      else next.set(k, v);
      const s = next.toString();
      go(`#/insight${s ? `?${s}` : ""}`, replace);
    };
    return <InsightPage params={params} setParams={setInsParams} lead={props.lead} canDelete={loaded.pong.capabilities.insightDelete} />;
  }

  if (route.page === "home" || loaded.views.length === 0) {
    const hasConn = loaded.connections.length > 0;
    return (
      <State icon={<Layers className="sd-icon" />} title={hasConn ? t("home.titleView") : t("home.title")} text={hasConn ? t("home.bodyView") : t("home.body")}>
        <button type="button" className="sd-btn sd-btn-primary" onClick={() => props.onEdit(hasConn ? "view" : "conn", null)}>
          {hasConn ? t("view.new") : t("conn.add")}
        </button>
      </State>
    );
  }

  const view = loaded.views.find((v) => v.id === route.id);
  const target = resolve(view, loaded.connections);
  if (!view || !target)
    return (
      <>
        <header className="sd-topbar">{props.lead}</header>
        <State icon={<Layers className="sd-icon" />} title={view ? view.name : t("view.missing")} text={view ? t("view.noConnection") : undefined}>
          {view ? (
            <button type="button" className="sd-btn" onClick={() => props.onEdit("view", view.id)}>
              {t("view.edit")}
            </button>
          ) : null}
        </State>
      </>
    );

  const setParams = (patch: Record<string, string | null>, replace = false) => {
    const next = new URLSearchParams(route.params);
    for (const [k, v] of Object.entries(patch)) if (v == null || v === "") next.delete(k);
    else next.set(k, v);
    go(viewHref(view.id, next), replace);
  };

  return (
    <WorkView
      key={view.id}
      view={view}
      views={loaded.views}
      connections={loaded.connections}
      target={target}
      write={props.write}
      params={route.params}
      setParams={setParams}
      lead={props.lead}
      go={go}
      onEditView={(id) => props.onEdit("view", id)}
    />
  );
}
