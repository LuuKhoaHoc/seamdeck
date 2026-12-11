import type { HostSettings } from "@schema/HostSettings";
import { useCallback, useEffect, useState } from "react";
import type { AuditEntry, CoreApi } from "../core/api";
import { useHost } from "../host/context";
import { useT } from "../i18n";
import { Button, Notice, Toggle } from "../kit/kit";

/** Hosts seamdeck ships adapters for; any other id already in work.json is listed too. */
export const KNOWN_HOSTS = ["omp", "codex", "hermes", "mcp", "web", "cli"];

type Flag = keyof HostSettings;
const OFF: HostSettings = { write: false, insightDelete: false };

/**
 * Capabilities change right away, one switch at a time, through `work.host.set` (audited in
 * core). Turning one on asks first; turning off never does.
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

  const apply = async (host: string, flag: Flag, value: boolean) => {
    setPending(null);
    setError(null);
    try {
      const r = await api.setHost(host, { [flag]: value });
      setHosts((h) => ({ ...h, [host]: { write: r.write, insightDelete: r.insightDelete } }));
      loadAudit();
      onChanged();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const ids = [...new Set([...KNOWN_HOSTS, ...Object.keys(hosts)])];
  const label = (id: string) => (id === me ? `${id} (${t("hosts.this")})` : id);

  return (
    <section aria-labelledby="sd-hosts-h">
      <h2 id="sd-hosts-h" className="sd-visually-hidden">
        {t("settings.tabs.hosts")}
      </h2>
      <p className="sd-muted">{t("hosts.intro")}</p>
      {error ? <Notice kind="error">{error}</Notice> : null}
      <table className="sd-table">
        <thead>
          <tr>
            <th scope="col">{t("hosts.host")}</th>
            <th scope="col" title={t("hosts.write.hint")}>
              {t("hosts.write")}
            </th>
            <th scope="col">{t("hosts.insightDelete")}</th>
          </tr>
        </thead>
        <tbody>
          {ids.map((id) => {
            const h = hosts[id] ?? OFF;
            return (
              <tr key={id}>
                <th scope="row">{label(id)}</th>
                {(["write", "insightDelete"] as const).map((flag) => (
                  <td key={flag}>
                    <Toggle
                      label={`${id}: ${t(flag === "write" ? "hosts.write" : "hosts.insightDelete")}`}
                      checked={h[flag]}
                      onChange={(v) => (v ? setPending({ host: id, flag }) : void apply(id, flag, false))}
                    />
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
      {pending ? (
        <Notice kind="warn">
          <p>{t(pending.flag === "write" ? "hosts.confirm.write" : "hosts.confirm.insightDelete", { host: label(pending.host) })}</p>
          <div className="sd-row-end">
            <Button onClick={() => setPending(null)}>{t("common.cancel")}</Button>
            <Button kind="danger" onClick={() => void apply(pending.host, pending.flag, true)}>
              {t("hosts.turnOn")}
            </Button>
          </div>
        </Notice>
      ) : null}
      <h3>{t("hosts.audit")}</h3>
      {audit && audit.length === 0 ? <p className="sd-muted">{t("hosts.audit.empty")}</p> : null}
      <ul className="sd-audit">
        {(audit ?? [])
          .slice()
          .reverse()
          .map((a, i) => (
            <li key={`${a.at}-${i}`}>
              {t("hosts.audit.line", {
                when: new Date(a.at * 1000).toLocaleString(host.locale()),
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
