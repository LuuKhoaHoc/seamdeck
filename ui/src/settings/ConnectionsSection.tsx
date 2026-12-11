import type { Connection } from "@schema/Connection";
import type { Platform } from "@schema/Platform";
import type { Via } from "@schema/Via";
import type { ConnectionCheck } from "../core/api";
import { useT } from "../i18n";
import { Button, Notice, SelectField, TextField, newId } from "../kit/kit";

const DEFAULT_HOST: Record<Platform, string> = {
  gitlab: "gitlab.com",
  github: "github.com",
  linear: "api.linear.app",
};

const PLATFORM_LABEL: Record<Platform, string> = { gitlab: "GitLab", github: "GitHub", linear: "Linear" };

export function blankConnection(): Connection {
  return { id: newId("c"), name: "", platform: "gitlab", via: "cli", host: "", tokenEnv: "" };
}

export function ConnectionsSection(props: {
  connections: Connection[];
  checks: Map<string, ConnectionCheck>;
  onChange: (next: Connection[]) => void;
}) {
  const t = useT();
  const { connections, onChange } = props;
  const update = (i: number, patch: Partial<Connection>) =>
    onChange(connections.map((c, j) => (j === i ? { ...c, ...patch } : c)));

  return (
    <section aria-labelledby="sd-conn-h">
      <h2 id="sd-conn-h" className="sd-visually-hidden">
        {t("settings.tabs.connections")}
      </h2>
      {connections.length === 0 ? <p className="sd-empty">{t("conn.empty")}</p> : null}
      {connections.map((c, i) => {
        const check = props.checks.get(c.id);
        // Linear has no CLI: core refuses it, so the form does not offer it.
        const vias: Via[] = c.platform === "linear" ? ["token"] : ["cli", "token"];
        return (
          <section key={c.id} className="sd-card" aria-label={c.name || PLATFORM_LABEL[c.platform]}>
            <header className="sd-card-head">
              <span>{c.name || PLATFORM_LABEL[c.platform]}</span>
              <span className={`sd-badge ${check ? (check.ready ? "sd-ok" : "sd-bad") : ""}`} title={check?.problem ?? ""}>
                {check ? (check.ready ? t("conn.ready") : t("conn.notReady")) : t("conn.unchecked")}
              </span>
            </header>
            {check && !check.ready && check.problem ? <Notice kind="warn">{check.problem}</Notice> : null}
            <div className="sd-grid">
              <TextField label={t("conn.name")} value={c.name} onChange={(name) => update(i, { name })} />
              <SelectField<Platform>
                label={t("conn.platform")}
                value={c.platform}
                options={(["gitlab", "github", "linear"] as const).map((p) => ({ value: p, label: PLATFORM_LABEL[p] }))}
                onChange={(platform) =>
                  update(i, platform === "linear" ? { platform, via: "token", host: "" } : { platform })
                }
              />
              <SelectField<Via>
                label={t("conn.via")}
                value={c.via}
                options={vias.map((v) => ({ value: v, label: t(v === "cli" ? "conn.via.cli" : "conn.via.token") }))}
                onChange={(via) => update(i, via === "cli" ? { via, tokenEnv: "" } : { via })}
              />
              {c.platform !== "linear" ? (
                <TextField
                  label={t("conn.host")}
                  value={c.host}
                  mono
                  placeholder={DEFAULT_HOST[c.platform]}
                  hint={t("conn.host.hint", { default: DEFAULT_HOST[c.platform] })}
                  onChange={(host) => update(i, { host: host.trim() })}
                />
              ) : null}
              {c.via === "token" ? (
                <TextField
                  label={t("conn.tokenEnv")}
                  value={c.tokenEnv}
                  mono
                  placeholder={c.platform === "linear" ? "LINEAR_API_KEY" : "GITLAB_TOKEN"}
                  hint={t("conn.tokenEnv.hint")}
                  onChange={(tokenEnv) => update(i, { tokenEnv: tokenEnv.trim() })}
                />
              ) : null}
            </div>
            <div className="sd-row-end">
              <Button kind="danger" onClick={() => onChange(connections.filter((_, j) => j !== i))}>
                {t("common.remove")}
              </Button>
            </div>
          </section>
        );
      })}
      <Button onClick={() => onChange([...connections, blankConnection()])}>{t("conn.add")}</Button>
    </section>
  );
}
