import type { Connection } from "@schema/Connection";
import type { Platform } from "@schema/Platform";
import type { Scope } from "@schema/Scope";
import type { View } from "@schema/View";
import type { ViewKind } from "@schema/ViewKind";
import type { Via } from "@schema/Via";
import { CircleCheck, CircleX, X } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { ComboField, PeopleField } from "../../kit/Combobox";
import { type CoreApi, type WorkDraft, coreApi } from "../../core/api";
import { useHost } from "../../host/context";
import { useT } from "../../i18n";
import { SelectField, TextField } from "../../kit/kit";
import { blankConnection } from "../../settings/ConnectionsSection";
import { blankView } from "../../settings/ViewsSection";
import { labelColors, people, places, whoami } from "../extra";
import { PLATFORMS, type Who, fitView, kindKey } from "../platforms";
import { ColumnsPicker } from "./ColumnsPicker";
import { resolve, runner } from "../transport";
import { errText } from "./drawer";

export type EditTarget = { type: "view" | "conn"; id: string | null };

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
          options={(["gitlab", "github", "linear"] as const).map((p) => ({ value: p, label: PLATFORMS[p].label }))}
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
  const run = useMemo(() => runner(host), [host]);
  const conn = conns.find((c) => c.id === view.connId);
  const platform = conn?.platform ?? "gitlab";
  const spec = PLATFORMS[platform];
  // Every change goes through fitView: a choice the tracker cannot load never stays selected.
  const set = (p: Partial<View>) => {
    const next = { ...view, ...p };
    const c = conns.find((x) => x.id === next.connId);
    onChange(c ? fitView(next, c.platform) : next);
  };
  const scopes = spec.scopes(view.kind);
  const whos = spec.whos(view.kind);
  const connKey = conn ? JSON.stringify([conn.platform, conn.host, conn.via, conn.tokenEnv]) : "";

  // Projects, groups, repositories or teams this connection reaches: suggestions, never required.
  const loadPlaces = useMemo(
    () => (conn ? (q: string) => places(conn, view.scope, run, q) : null),
    [connKey, view.scope, run], // eslint-disable-line react-hooks/exhaustive-deps
  );

  // People of the chosen place, for the team list.
  const target = conn && (spec.place === "team" ? view.team : view.project) ? resolve(view, conns) : null;
  const peopleKey = target ? JSON.stringify([connKey, target.scope, target.project, target.team]) : "";
  const loadPeople = useMemo(
    () => (target ? (q: string) => people(target, run, q) : null),
    [peopleKey, run], // eslint-disable-line react-hooks/exhaustive-deps
  );

  // The tracker's labels for the place picked above: board columns are chosen from them.
  const [labels, setLabels] = useState<Map<string, string> | null>(null);
  const [labelsFailed, setLabelsFailed] = useState(false);
  const labelTarget = view.kind === "issues" && view.project && target ? target : null;
  const targetKey = labelTarget ? peopleKey : "";
  useEffect(() => {
    setLabels(null);
    setLabelsFailed(false);
    if (!labelTarget) return;
    let live = true;
    // Typing the path fires once it settles, not per key.
    const timer = setTimeout(() => {
      labelColors(labelTarget, run).then(
        (m) => live && (setLabels(m), setLabelsFailed(m.size === 0)),
        () => live && (setLabels(new Map()), setLabelsFailed(true)),
      );
    }, 400);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [targetKey, run]); // eslint-disable-line react-hooks/exhaustive-deps

  const placeField =
    spec.place === "team" ? (
      <ComboField label={t("view.team")} value={view.team} mono placeholder="ENG" load={loadPlaces} loadKey={`${connKey}|teams`} onChange={(team) => set({ team })} />
    ) : (
      <ComboField
        label={t(spec.place === "repo" ? "view.repo" : view.scope === "group" ? "view.group" : "view.project")}
        value={view.project}
        mono
        placeholder={spec.place === "repo" ? "owner/name" : view.scope === "group" ? "group" : "group/project"}
        load={loadPlaces}
        loadKey={`${connKey}|${view.scope}`}
        onChange={(project) => set({ project })}
      />
    );
  const placeName = t(spec.place === "team" ? "view.of.team" : spec.place === "repo" ? "view.of.repo" : `view.of.${view.scope}`);

  return (
    <>
      <TextField label={t("view.name")} value={view.name} autoFocus placeholder={t("view.name.placeholder")} onChange={(name) => set({ name })} />
      <div className="sd-field-row">
        <SelectField
          label={t("view.connection")}
          value={view.connId}
          options={[...(conn ? [] : [{ value: view.connId, label: "—" }]), ...conns.map((c) => ({ value: c.id, label: connLabel(c) }))]}
          onChange={(connId) => set({ connId })}
        />
        <SelectField<ViewKind>
          label={t("view.kind")}
          value={view.kind}
          options={spec.kinds.map((k) => ({ value: k, label: t(kindKey(k, platform)) }))}
          disabled={spec.kinds.length < 2}
          {...(spec.kinds.length < 2 ? { hint: t("view.kind.only", { platform: spec.label }) } : {})}
          onChange={(kind) => set({ kind, ...(kind === "pipelines" ? { scope: "project" as Scope } : {}) })}
        />
      </div>
      {scopes.length > 1 ? (
        <div className="sd-field-row">
          <SelectField<Scope> label={t("view.scope")} value={view.scope} options={scopes.map((s) => ({ value: s, label: t(`view.scope.${s}`) }))} onChange={(scope) => set({ scope })} />
          {placeField}
        </div>
      ) : (
        placeField
      )}
      {whos.length ? (
        <SelectField<Who>
          label={t("view.who")}
          value={view.who as Who}
          options={whos.map((w) => ({ value: w, label: t(`view.who.${w}`) }))}
          hint={t(whoHint(view.who, view.kind))}
          onChange={(who) => set({ who })}
        />
      ) : (
        <TextField label={t("view.branch")} value={view.branch} mono placeholder="main" hint={t("view.branch.hint")} onChange={(branch) => set({ branch: branch.trim() })} />
      )}
      {view.who === "team" && whos.includes("team") ? (
        <PeopleField
          label={t("view.members")}
          value={view.members}
          load={loadPeople}
          loadKey={peopleKey}
          idle={t("view.members.idle", { place: placeName })}
          hint={t("view.members.hintPick", { place: placeName })}
          onChange={(members) => set({ members })}
        />
      ) : null}
      {view.kind === "issues" && platform !== "linear" ? (
        <ColumnsPicker value={view.columns} onChange={(columns) => set({ columns })} labels={labels} failed={labelsFailed} />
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
  // A blank form is not an error yet: problems show once the user has typed something.
  const [touched, setTouched] = useState(false);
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
          {isView && view && base ? (
            <ViewForm
              view={view}
              conns={base.connections}
              onChange={(v) => {
                setTouched(true);
                setView(v);
              }}
            />
          ) : null}
          {!isView && conn ? (
            <ConnForm
              conn={conn}
              onChange={(c) => {
                setTouched(true);
                setConn(c);
              }}
            />
          ) : null}
          {problems.length && (touched || existing) ? (
            <ul className="sd-problems" aria-live="polite">
              {problems.map((p) => (
                <li key={p}>{problemText(t, p)}</li>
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
          {/* A plain button: the OpenChamber panel is a sandboxed frame without allow-forms, so a submit button never fires onSubmit. */}
          <button
            type="button"
            className="sd-btn sd-btn-primary"
            disabled={!next || problems.length > 0 || busy}
            onClick={() => {
              if (next && !problems.length) void write(next, isView ? (view?.id ?? null) : null);
            }}
          >
            {t("common.save")}
          </button>
        </footer>
      </form>
    </dialog>
  );
}

/** Core's problems are English; the common ones read in the user's language (AC-X08). */
function problemText(t: ReturnType<typeof useT>, p: string): string {
  if (p === "a connection needs a name") return t("conn.needsName");
  if (p === "a view needs a name") return t("view.needsName");
  return p;
}

/** What "whose" means for this kind, in a line under the select. */
function whoHint(who: string, kind: ViewKind) {
  if (who === "review") return "view.whoHint.review" as const;
  const k = kind === "mrs" ? "mrs" : "issues";
  if (who === "mine") return `view.whoHint.mine.${k}` as const;
  if (who === "team") return `view.whoHint.team.${k}` as const;
  return `view.whoHint.all.${k}` as const;
}

/** "Work GitLab", or "Acme · GitHub" when the name does not say which tracker it is. */
function connLabel(c: Connection): string {
  const p = PLATFORMS[c.platform].label;
  if (!c.name) return p;
  return c.name.toLowerCase().includes(p.toLowerCase()) ? c.name : `${c.name} · ${p}`;
}
