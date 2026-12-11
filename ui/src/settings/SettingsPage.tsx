import type { HostSettings } from "@schema/HostSettings";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { type ConnectionCheck, type CoreApi, type Pong, type WorkDraft, coreApi } from "../core/api";
import { useHost } from "../host/context";
import { CoreError } from "../host/port";
import { useT } from "../i18n";
import { Button, Notice } from "../kit/kit";
import { ConnectionsSection } from "./ConnectionsSection";
import { HostsSection } from "./HostsSection";
import { ViewsSection } from "./ViewsSection";

type Tab = "connections" | "views" | "hosts" | "about";
const TABS: Tab[] = ["connections", "views", "hosts", "about"];

interface Loaded {
  saved: WorkDraft;
  hosts: Record<string, HostSettings>;
  pong: Pong;
}

const same = (a: WorkDraft, b: WorkDraft) => JSON.stringify(a) === JSON.stringify(b);

/**
 * One page for everything seamdeck keeps in work.json. Connections and views are a draft saved
 * together; problems come from core while typing (dry run), so the rules exist only in core.
 */
export function SettingsPage({ initialTab = "connections" }: { initialTab?: Tab }) {
  const t = useT();
  const host = useHost();
  const api: CoreApi = useMemo(() => coreApi(host), [host]);
  const [tab, setTab] = useState<Tab>(initialTab);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [draft, setDraft] = useState<WorkDraft | null>(null);
  const [problems, setProblems] = useState<string[]>([]);
  const [checks, setChecks] = useState<Map<string, ConnectionCheck>>(new Map());
  const [error, setError] = useState<{ text: string; unauthorized: boolean } | null>(null);
  const [status, setStatus] = useState<"idle" | "saving" | "saved">("idle");

  const fail = useCallback(
    (key: "settings.loadFailed" | "settings.saveFailed") => (e: unknown) =>
      setError({
        text: t(key, { message: (e as Error).message }),
        unauthorized: e instanceof CoreError && e.kind === "Unauthorized",
      }),
    [t],
  );

  const load = useCallback(async () => {
    setError(null);
    try {
      const [cfg, pong] = await Promise.all([api.getConfig(), api.ping()]);
      const saved: WorkDraft = { connections: cfg.connections, views: cfg.views, active: cfg.active ?? null };
      setLoaded({ saved, hosts: cfg.hosts, pong });
      setDraft(saved);
      setProblems([]);
      api.check().then((rows) => setChecks(new Map(rows.map((r) => [r.id, r]))), () => setChecks(new Map()));
    } catch (e) {
      fail("settings.loadFailed")(e);
    }
  }, [api, fail]);

  useEffect(() => {
    void load();
  }, [load]);

  // Ask core for problems shortly after the user stops typing.
  const ticket = useRef(0);
  useEffect(() => {
    if (!draft || !loaded || same(draft, loaded.saved)) {
      setProblems([]);
      return;
    }
    const mine = ++ticket.current;
    const timer = setTimeout(() => {
      api.problems(draft).then(
        (p) => mine === ticket.current && setProblems(p),
        () => undefined,
      );
    }, 250);
    return () => clearTimeout(timer);
  }, [api, draft, loaded]);

  if (error && !loaded) {
    return (
      <main className="sd-page">
        <Notice kind="error">{error.unauthorized ? t("error.unauthorized") : error.text}</Notice>
        <Button onClick={() => void load()}>{t("common.retry")}</Button>
      </main>
    );
  }
  if (!loaded || !draft) {
    return <main className="sd-page sd-muted">{t("common.loading")}</main>;
  }

  const dirty = !same(draft, loaded.saved);
  const save = async () => {
    setStatus("saving");
    setError(null);
    try {
      await api.save(draft);
      setStatus("saved");
      await load();
    } catch (e) {
      setStatus("idle");
      fail("settings.saveFailed")(e);
    }
  };
  const edit = (patch: Partial<WorkDraft>) => {
    setStatus("idle");
    setDraft({ ...draft, ...patch });
  };

  return (
    <main className="sd-page">
      <header className="sd-header">
        <h1>{t("settings.title")}</h1>
        <nav className="sd-tabs" role="tablist">
          {TABS.map((k) => (
            <button
              key={k}
              type="button"
              role="tab"
              aria-selected={tab === k}
              className={tab === k ? "sd-tab sd-tab-on" : "sd-tab"}
              onClick={() => setTab(k)}
            >
              {t(`settings.tabs.${k}`)}
            </button>
          ))}
        </nav>
      </header>

      {error ? <Notice kind="error">{error.text}</Notice> : null}

      <div role="tabpanel">
        {tab === "connections" ? (
          <ConnectionsSection connections={draft.connections} checks={checks} onChange={(connections) => edit({ connections })} />
        ) : null}
        {tab === "views" ? (
          <ViewsSection
            views={draft.views}
            connections={draft.connections}
            active={draft.active}
            onChange={(views) => edit({ views, active: views.some((v) => v.id === draft.active) ? draft.active : null })}
            onActive={(active) => edit({ active })}
          />
        ) : null}
        {tab === "hosts" ? <HostsSection api={api} hosts={loaded.hosts} onChanged={() => void load()} /> : null}
        {tab === "about" ? <About pong={loaded.pong} /> : null}
      </div>

      {tab === "connections" || tab === "views" ? (
        <footer className="sd-savebar">
          {problems.length > 0 ? (
            <Notice kind="warn">
              <strong>{t("settings.problems")}</strong>
              <ul>
                {problems.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
            </Notice>
          ) : null}
          <div className="sd-row-end">
            <span className="sd-muted" aria-live="polite">
              {dirty ? t("common.unsaved") : status === "saved" ? t("common.saved") : ""}
            </span>
            <Button disabled={!dirty} onClick={() => setDraft(loaded.saved)}>
              {t("common.revert")}
            </Button>
            <Button kind="primary" disabled={!dirty || problems.length > 0 || status === "saving"} onClick={() => void save()}>
              {t("common.save")}
            </Button>
          </div>
        </footer>
      ) : null}
    </main>
  );
}

function About({ pong }: { pong: Pong }) {
  const t = useT();
  const rows: Array<[string, string]> = [
    [t("about.core"), pong.seamdeck],
    [t("about.contract"), pong.version],
    [t("about.host"), pong.host],
    [t("about.transport"), pong.transport],
    [t("about.features"), pong.features.join(", ")],
  ];
  return (
    <dl className="sd-about">
      {rows.map(([k, v]) => (
        <div key={k}>
          <dt>{k}</dt>
          <dd className="sd-mono">{v}</dd>
        </div>
      ))}
    </dl>
  );
}
