import type { HostSettings } from "@schema/HostSettings";
import { MonitorSmartphone } from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import type { AuditEntry, CoreApi } from "../core/api";
import { useHost } from "../host/context";
import { type MessageKey, useT, uiLocale } from "../i18n";
import { Notice, Toggle } from "../kit/kit";

/** Hosts seamdeck ships adapters for; any other id already in work.json is listed too. */
export const KNOWN_HOSTS = ["omp", "codex", "hermes", "antigravity", "claude-desktop", "mcp", "web", "cli"];

/** How each host runs seamdeck and where it shows it (wireframes, Settings › Hosts). */
const META: Record<string, { name: string; via: MessageKey; surfaces: MessageKey[] }> = {
  omp: { name: "omp", via: "hosts.via.omp", surfaces: ["hosts.surface.page", "hosts.surface.pane"] },
  codex: { name: "Codex desktop", via: "hosts.via.codex", surfaces: ["hosts.surface.page", "hosts.surface.pane"] },
  hermes: { name: "Hermes desktop", via: "hosts.via.hermes", surfaces: ["hosts.surface.route", "hosts.surface.sidebar", "hosts.surface.pane"] },
  antigravity: { name: "Antigravity desktop", via: "hosts.via.antigravity", surfaces: ["hosts.surface.page"] },
  "claude-desktop": { name: "Claude Desktop", via: "hosts.via.claude-desktop", surfaces: ["hosts.surface.page"] },
  mcp: { name: "MCP", via: "hosts.via.mcp", surfaces: ["hosts.surface.tools"] },
  web: { name: "Web", via: "hosts.via.web", surfaces: ["hosts.surface.page"] },
  cli: { name: "CLI", via: "hosts.via.cli", surfaces: ["hosts.surface.terminal"] },
};

type Flag = keyof HostSettings;
const OFF: HostSettings = { write: false, insightDelete: false };

/**
 * One card per host with the same two switches (wireframes). They change right away through
 * `work.host.set` (audited in core). Turning one on asks first; turning off never does.
 */
export function HostsSection(props: { api: CoreApi; hosts: Record<string, HostSettings>; onChanged: () => void }) {
  const t = useT();
  const host = useHost();
  const me = host.id;
  const [hosts, setHosts] = useState(props.hosts);
  const [pending, setPending] = useState<{ host: string; flag: Flag } | null>(null);
  const [audit, setAudit] = useState<AuditEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { api, onChanged } = props;

  const loadAudit = useCallback(() => {
    api.audit(10).then(setAudit, (e: Error) => setError(e.message));
  }, [api]);
  useEffect(() => setHosts(props.hosts), [props.hosts]);
  useEffect(loadAudit, [loadAudit]);

  const apply = async (id: string, flag: Flag, value: boolean) => {
    setPending(null);
    setError(null);
    try {
      const r = await api.setHost(id, { [flag]: value });
      setHosts((h) => ({ ...h, [id]: { write: r.write, insightDelete: r.insightDelete } }));
      loadAudit();
      onChanged();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const ids = [...new Set([me, ...KNOWN_HOSTS, ...Object.keys(hosts)])];
  const label = (id: string) => (id === me ? `${id} (${t("hosts.this")})` : id);
  const nameOf = (id: string) => META[id]?.name ?? id;

  return (
    <section aria-labelledby="sd-hosts-h">
      <h2 id="sd-hosts-h" className="sd-visually-hidden">
        {t("settings.tabs.hosts")}
      </h2>
      <p className="sd-lead">{t("hosts.intro")}</p>
      {error ? <Notice kind="error">{error}</Notice> : null}
      {ids.map((id) => {
        const h = hosts[id] ?? OFF;
        const m = META[id];
        return (
          <section key={id} className="sd-card sd-host-card" aria-label={label(id)}>
            <header className="sd-card-head">
              <span className="sd-inline">
                <MonitorSmartphone className="sd-icon sd-muted" />
                {nameOf(id)}
                {id === me ? <span className="sd-tag sd-tag-ok">{t("hosts.this")}</span> : null}
              </span>
              {m ? <span className="sd-hint sd-host-via">{t(m.via)}</span> : null}
            </header>
            {(["write", "insightDelete"] as const).map((flag) => (
              <div key={flag} className="sd-sw-row">
                <div title={id === me ? undefined : t(flag === "write" ? "hosts.write.long" : "hosts.insightDelete.long")}>
                  <b>{t(flag === "write" ? "hosts.write" : "hosts.insightDelete")}</b>
                  {/* Said once, on this app's card; the others carry it as a tooltip. */}
                  {id === me ? <p className="sd-hint">{t(flag === "write" ? "hosts.write.long" : "hosts.insightDelete.long")}</p> : null}
                </div>
                <Toggle
                  label={`${id}: ${t(flag === "write" ? "hosts.write" : "hosts.insightDelete")}`}
                  checked={h[flag]}
                  onChange={(v) => (v ? setPending({ host: id, flag }) : void apply(id, flag, false))}
                />
              </div>
            ))}
            {m ? (
              <div className="sd-host-surfaces">
                <span className="sd-hint">{t("hosts.surfaces")}</span>
                {m.surfaces.map((s) => (
                  <span key={s} className="sd-tag sd-tag-dash">
                    {t(s)}
                  </span>
                ))}
              </div>
            ) : null}
          </section>
        );
      })}
      {pending ? (
        <ConfirmOn
          title={t(pending.flag === "write" ? "hosts.confirm.writeTitle" : "hosts.confirm.deleteTitle", { host: nameOf(pending.host) })}
          text={t(pending.flag === "write" ? "hosts.confirm.write" : "hosts.confirm.insightDelete", { host: label(pending.host) })}
          onCancel={() => setPending(null)}
          onConfirm={() => void apply(pending.host, pending.flag, true)}
        />
      ) : null}
      <h3 className="sd-h">{t("hosts.audit")}</h3>
      {audit && audit.length === 0 ? <p className="sd-muted">{t("hosts.audit.empty")}</p> : null}
      <ul className="sd-audit">
        {(audit ?? [])
          .slice()
          .reverse()
          .map((a, i) => (
            <li key={`${a.at}-${i}`}>
              {t("hosts.audit.line", {
                when: new Date(a.at * 1000).toLocaleString(uiLocale()),
                by: a.by,
                host: a.host,
                write: t(a.write ? "common.on" : "common.off"),
                insightDelete: t(a.insightDelete ? "common.on" : "common.off"),
              })}
            </li>
          ))}
      </ul>
    </section>
  );
}

/** Turning a permission on is the one change here that asks; focus starts on Cancel. */
function ConfirmOn(props: { title: string; text: string; onCancel: () => void; onConfirm: () => void }) {
  const t = useT();
  const ref = useRef<HTMLDialogElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) typeof d.showModal === "function" ? d.showModal() : d.setAttribute("open", "");
    cancel.current?.focus();
  }, []);
  return (
    <dialog
      ref={ref}
      className="sd-dialog"
      role="alertdialog"
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        props.onCancel();
      }}
    >
      <div className="sd-dialog-body">
        <h2 id={titleId}>{props.title}</h2>
        <p>{props.text}</p>
      </div>
      <footer className="sd-row-end">
        <button ref={cancel} type="button" className="sd-btn" onClick={props.onCancel}>
          {t("common.cancel")}
        </button>
        <button type="button" className="sd-btn sd-btn-primary" onClick={props.onConfirm}>
          {t("hosts.turnOn")}
        </button>
      </footer>
    </dialog>
  );
}
