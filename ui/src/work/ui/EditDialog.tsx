import type { Connection } from "@schema/Connection";
import type { Platform } from "@schema/Platform";
import type { Scope } from "@schema/Scope";
import type { View } from "@schema/View";
import type { ViewKind } from "@schema/ViewKind";
import type { Via } from "@schema/Via";
import { CircleCheck, CircleX, X } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { type CoreApi, type WorkDraft, coreApi } from "../../core/api";
import { useHost } from "../../host/context";
import { useT } from "../../i18n";
import { SelectField, TextField } from "../../kit/kit";
import { blankConnection } from "../../settings/ConnectionsSection";
import { blankView } from "../../settings/ViewsSection";
import { type Place, places, whoami } from "../extra";
import { runner } from "../transport";
import { errText } from "./drawer";

export type EditTarget = { type: "view" | "conn"; id: string | null };

const PLATFORM_LABEL: Record<Platform, string> = { gitlab: "GitLab", github: "GitHub", linear: "Linear" };
const DEFAULT_HOST: Record<Platform, string> = { gitlab: "gitlab.com", github: "github.com", linear: "api.linear.app" };

type Test = { busy: true } | { ok: string } | { err: string } | null;

function SignInTest({ conn }: { conn: Omit<Connection, "id" | "name"> }) {
  const t = useT();
  const host = useHost();
  const [test, setTest] = useState<Test>(null);
  const key = `${conn.platform}:${conn.via}:${conn.host}:${conn.tokenEnv}`;
  useEffect(() => setTest(null), [key]);
  const run = async () => {
    setTest({ busy: true });
    try {
      const who = await whoami(conn, runner(host));
      setTest({ ok: t("conn.signedInAs", { user: who || "?" }) });
    } catch (e) {
      setTest({ err: errText(e) });
    }
  };
  return (
    <div className="sd-test" aria-live="polite">
      <button type="button" className="sd-btn" disabled={!!test && "busy" in test} onClick={() => void run()}>
        {test && "busy" in test ? t("conn.checking") : t("conn.test")}
      </button>
      {test && "ok" in test ? (
        <span className="sd-tone-ok sd-inline">
          <CircleCheck className="sd-icon" />
          {test.ok}
        </span>
      ) : null}
      {test && "err" in test ? (
        <span className="sd-tone-bad sd-inline">
          <CircleX className="sd-icon" />
          <span className="sd-ellipsis" title={test.err}>
            {test.err}
          </span>
        </span>
      ) : null}
    </div>
  );
}

function ConnForm({ conn, onChange }: { conn: Connection; onChange: (c: Connection) => void }) {
  const t = useT();
  const set = (p: Partial<Connection>) => onChange({ ...conn, ...p });
  const vias: Via[] = conn.platform === "linear" ? ["token"] : ["cli", "token"];
  return (
    <>
      <TextField label={t("conn.name")} value={conn.name} autoFocus placeholder={t("conn.name.placeholder")} onChange={(name) => set({ name })} />
      <div className="sd-field-row">
        <SelectField<Platform>
          label={t("conn.platform")}
          value={conn.platform}
          options={(["gitlab", "github", "linear"] as const).map((p) => ({ value: p, label: PLATFORM_LABEL[p] }))}
          onChange={(platform) => set(platform === "linear" ? { platform, via: "token", host: "" } : { platform })}
        />
        <SelectField<Via>
          label={t("conn.via")}
          value={conn.via}
          options={vias.map((v) => ({ value: v, label: t(v === "cli" ? "conn.via.cli" : "conn.via.token") }))}
          onChange={(via) => set(via === "cli" ? { via, tokenEnv: "" } : { via })}
        />
      </div>
      {conn.platform !== "linear" ? (
        <TextField
          label={t("conn.host")}
          value={conn.host}
          mono
          placeholder={DEFAULT_HOST[conn.platform]}
          hint={t("conn.host.hint", { default: DEFAULT_HOST[conn.platform] })}
          onChange={(h) => set({ host: h.trim() })}
        />
      ) : null}
      {conn.via === "token" ? (
        <TextField
          label={t("conn.tokenEnv")}
          value={conn.tokenEnv}
          mono
          placeholder={conn.platform === "linear" ? "LINEAR_API_KEY" : "GITLAB_TOKEN"}
          hint={t("conn.tokenEnv.hint")}
          onChange={(v) => set({ tokenEnv: v.trim() })}
        />
      ) : null}
      <SignInTest conn={conn} />
    </>
  );
}

function ViewForm({ view, conns, onChange }: { view: View; conns: Connection[]; onChange: (v: View) => void }) {
  const t = useT();
  const host = useHost();
  const listId = useId();
  const conn = conns.find((c) => c.id === view.connId);
  const platform = conn?.platform ?? "gitlab";
  const set = (p: Partial<View>) => onChange({ ...view, ...p });
  const kinds: ViewKind[] = platform === "gitlab" ? ["issues", "mrs", "pipelines"] : ["issues"];
  const whos = view.kind === "mrs" ? ["mine", "review", "team", "all"] : ["mine", "team", "all"];

  // Projects, groups, repositories or teams this connection reaches: suggestions, never required.
  const [choices, setChoices] = useState<Place[]>([]);
  useEffect(() => {
    setChoices([]);
    if (!conn) return;
    let live = true;
    places(conn, view.scope, runner(host)).then(
      (p) => live && setChoices(p),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [conn?.id, conn?.via, conn?.host, conn?.tokenEnv, view.scope, host]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <>
      <TextField label={t("view.name")} value={view.name} autoFocus placeholder={t("view.name.placeholder")} onChange={(name) => set({ name })} />
      <div className="sd-field-row">
        <SelectField
          label={t("view.connection")}
          value={view.connId}
          options={[...(conn ? [] : [{ value: view.connId, label: "—" }]), ...conns.map((c) => ({ value: c.id, label: c.name || PLATFORM_LABEL[c.platform] }))]}
          onChange={(connId) => set({ connId })}
        />
        <SelectField<ViewKind>
          label={t("view.kind")}
          value={view.kind}
          options={kinds.map((k) => ({ value: k, label: t(`view.kind.${k}`) }))}
          onChange={(kind) => set({ kind, who: "all", ...(kind === "pipelines" ? { scope: "project" as Scope } : {}) })}
        />
      </div>
      {platform === "linear" ? (
        <TextField label={t("view.team")} value={view.team} mono list={listId} placeholder="ENG" onChange={(team) => set({ team: team.trim() })} />
      ) : (
        <div className="sd-field-row">
          {platform === "gitlab" && view.kind !== "pipelines" ? (
            <SelectField<Scope>
              label={t("view.scope")}
              value={view.scope}
              options={(["project", "group"] as const).map((s) => ({ value: s, label: t(`view.scope.${s}`) }))}
              onChange={(scope) => set({ scope })}
            />
          ) : null}
          <TextField
            label={t(platform === "github" ? "view.repo" : view.scope === "group" ? "view.group" : "view.project")}
            value={view.project}
            mono
            list={listId}
            placeholder={platform === "github" ? "owner/name" : view.scope === "group" ? "group" : "group/project"}
            onChange={(project) => set({ project: project.trim() })}
          />
        </div>
      )}
      <datalist id={listId}>
        {choices.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </datalist>
      {view.kind !== "pipelines" ? (
        <SelectField label={t("view.who")} value={whos.includes(view.who) ? view.who : "all"} options={whos.map((w) => ({ value: w, label: t(`view.who.${w as "mine"}`) }))} onChange={(who) => set({ who })} />
      ) : (
        <TextField label={t("view.branch")} value={view.branch} mono placeholder="main" hint={t("view.branch.hint")} onChange={(branch) => set({ branch: branch.trim() })} />
      )}
      {view.who === "team" && platform !== "linear" ? (
        <TextField label={t("view.members")} value={view.members} mono placeholder="ana, bao, chi" hint={t("view.members.hint")} onChange={(members) => set({ members })} />
      ) : null}
      {view.kind === "issues" && platform !== "linear" ? (
        <TextField label={t("view.columns")} value={view.columns} mono hint={t("view.columns.hint")} onChange={(columns) => set({ columns })} />
      ) : null}
    </>
  );
}

/**
 * Edit or add one view or connection without leaving the list (the plugin's dialog). Saves through
 * core: it re-reads work.json, applies this one change, asks core for problems, then writes.
 */
export function EditDialog(props: { target: EditTarget; onSaved: (viewId: string | null) => void; onClose: () => void }) {
  const t = useT();
  const host = useHost();
  const api: CoreApi = useMemo(() => coreApi(host), [host]);
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const isView = props.target.type === "view";
  const [base, setBase] = useState<WorkDraft | null>(null);
  const [view, setView] = useState<View | null>(null);
  const [conn, setConn] = useState<Connection | null>(null);
  const [problems, setProblems] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [asked, setAsked] = useState(false);
  const existing = !!props.target.id;

  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) typeof d.showModal === "function" ? d.showModal() : d.setAttribute("open", "");
  }, []);

  useEffect(() => {
    api.getConfig().then(
      (cfg) => {
        const draft: WorkDraft = { connections: cfg.connections, views: cfg.views, active: cfg.active ?? null };
        setBase(draft);
        if (isView) setView(cfg.views.find((v) => v.id === props.target.id) ?? blankView(cfg.connections[0]?.id ?? ""));
        else setConn(cfg.connections.find((c) => c.id === props.target.id) ?? blankConnection());
      },
      (e) => setError(errText(e)),
    );
  }, [api, isView, props.target.id]);

  const next = useMemo<WorkDraft | null>(() => {
    if (!base) return null;
    if (isView && view) {
      const views = base.views.some((v) => v.id === view.id) ? base.views.map((v) => (v.id === view.id ? view : v)) : [...base.views, view];
      return { ...base, views };
    }
    if (!isView && conn) {
      const connections = base.connections.some((c) => c.id === conn.id) ? base.connections.map((c) => (c.id === conn.id ? conn : c)) : [...base.connections, conn];
      return { ...base, connections };
    }
    return null;
  }, [base, view, conn, isView]);

  // Problems come from core (dry run), so the rules live in one place.
  useEffect(() => {
    if (!next) return;
    let live = true;
    const h = setTimeout(() => {
      api.problems(next).then(
        (p) => live && setProblems(p),
        () => undefined,
      );
    }, 200);
    return () => {
      live = false;
      clearTimeout(h);
    };
  }, [api, next]);

  const write = async (draft: WorkDraft, viewId: string | null) => {
    setBusy(true);
    setError(null);
    try {
      await api.save(draft);
      props.onSaved(viewId);
    } catch (e) {
      setError(errText(e));
    } finally {
      setBusy(false);
    }
  };

  const orphaned = !isView && existing && base && conn ? base.views.filter((v) => v.connId === conn.id).length : 0;
  const remove = () => {
    if (!asked) return setAsked(true);
    if (!base) return;
    if (isView && view) {
      const views = base.views.filter((v) => v.id !== view.id);
      void write({ ...base, views, active: base.active === view.id ? null : base.active }, null);
    } else if (conn) {
      const views = base.views.filter((v) => v.connId !== conn.id);
      void write({ connections: base.connections.filter((c) => c.id !== conn.id), views, active: views.some((v) => v.id === base.active) ? base.active : null }, null);
    }
  };

  const title = existing ? (isView ? t("view.editTitle") : t("conn.editTitle")) : isView ? t("view.new") : t("conn.add");
  return (
    <dialog
      ref={ref}
      className="sd-dialog sd-dialog-form"
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        props.onClose();
      }}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (next && !problems.length) void write(next, isView ? (view?.id ?? null) : null);
        }}
      >
        <header className="sd-dialog-head">
          <h2 id={titleId}>{title}</h2>
          <button type="button" className="sd-btn sd-btn-ghost sd-btn-icon" aria-label={t("common.close")} onClick={props.onClose}>
            <X className="sd-icon" />
          </button>
        </header>
        <div className="sd-dialog-body sd-form">
          {!base && !error ? <div className="sd-skeleton sd-skeleton-block" /> : null}
          {isView && view && base ? <ViewForm view={view} conns={base.connections} onChange={setView} /> : null}
          {!isView && conn ? <ConnForm conn={conn} onChange={setConn} /> : null}
          {problems.length ? (
            <ul className="sd-problems" aria-live="polite">
              {problems.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          ) : null}
          {error ? (
            <div className="sd-notice sd-notice-error" role="alert">
              <p>{error}</p>
            </div>
          ) : null}
        </div>
        <footer className="sd-row-end">
          {existing ? (
            <button type="button" className="sd-btn sd-btn-danger" disabled={busy} onClick={remove}>
              {asked ? (orphaned ? t("conn.removeWithViews", { n: orphaned }) : t("common.reallyRemove")) : t("common.remove")}
            </button>
          ) : null}
          <span className="sd-toolbar-gap" />
          <button type="button" className="sd-btn" onClick={props.onClose}>
            {t("common.cancel")}
          </button>
          <button type="submit" className="sd-btn sd-btn-primary" disabled={!next || problems.length > 0 || busy}>
            {t("common.save")}
          </button>
        </footer>
      </form>
    </dialog>
  );
}
