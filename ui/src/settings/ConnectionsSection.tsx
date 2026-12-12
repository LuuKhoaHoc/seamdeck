import type { Connection } from "@schema/Connection";
import type { Platform } from "@schema/Platform";
import { CircleAlert, CircleCheck, GitMerge, LoaderCircle, Pencil, Plus, RefreshCw } from "lucide-react";
import type { ConnectionCheck } from "../core/api";
import { useT } from "../i18n";
import { newId } from "../kit/kit";
import { useWhoami } from "../work/ui/useWhoami";

const DEFAULT_HOST: Record<Platform, string> = {
  gitlab: "gitlab.com",
  github: "github.com",
  linear: "api.linear.app",
};

export const PLATFORM_LABEL: Record<Platform, string> = { gitlab: "GitLab", github: "GitHub", linear: "Linear" };

export function blankConnection(): Connection {
  return { id: newId("c"), name: "", platform: "gitlab", via: "cli", host: "", tokenEnv: "" };
}

/**
 * Connections as cards (wireframes): who each one signs in as, live from the tracker, and how it
 * signs in, in words. Editing happens in the same dialog as the sidebar's; it saves on its own.
 */
export function ConnectionsSection(props: {
  connections: Connection[];
  checks: Map<string, ConnectionCheck>;
  usage: Map<string, number>;
  onEdit: (id: string | null) => void;
}) {
  const t = useT();
  return (
    <section aria-labelledby="sd-conn-h">
      <h2 id="sd-conn-h" className="sd-visually-hidden">
        {t("settings.tabs.connections")}
      </h2>
      <p className="sd-lead">{t("conn.intro")}</p>
      {props.connections.length === 0 ? <p className="sd-empty">{t("conn.empty")}</p> : null}
      {props.connections.map((c) => (
        <ConnCard key={c.id} conn={c} check={props.checks.get(c.id)} views={props.usage.get(c.id) ?? 0} onEdit={() => props.onEdit(c.id)} />
      ))}
      <div className="sd-row-start">
        <button type="button" className="sd-btn" onClick={() => props.onEdit(null)}>
          <Plus className="sd-icon" />
          {t("conn.add")}
        </button>
      </div>
    </section>
  );
}

function ConnCard({ conn, check, views, onEdit }: { conn: Connection; check: ConnectionCheck | undefined; views: number; onEdit: () => void }) {
  const t = useT();
  const { who, retry } = useWhoami(conn);
  const cli = conn.platform === "github" ? "gh" : "glab";
  const notReady = check ? !check.ready : false;
  const bad = !!who?.error || notReady;
  const problem = (notReady ? check?.problem : null) ?? who?.error ?? null;
  const name = conn.name || PLATFORM_LABEL[conn.platform];
  return (
    <section className="sd-card sd-conn-card" aria-label={name}>
      <header className="sd-card-head">
        <span className="sd-inline">
          <GitMerge className="sd-icon sd-muted" />
          {name}
        </span>
        {who?.user && !notReady ? (
          <span className="sd-tag sd-tag-ok">
            <CircleCheck className="sd-icon" />
            {t("conn.signedInAs", { user: who.user })}
          </span>
        ) : bad ? (
          <span className="sd-tag sd-tag-bad">
            <CircleAlert className="sd-icon" />
            {t("conn.signInFailed")}
          </span>
        ) : (
          <span className="sd-tag sd-tag-dash">
            <LoaderCircle className="sd-icon sd-spin" />
            {t("conn.checking")}
          </span>
        )}
        <button type="button" className="sd-btn" aria-label={t("conn.editNamed", { name })} onClick={onEdit}>
          <Pencil className="sd-icon" />
          {t("common.edit")}
        </button>
      </header>
      <dl className="sd-about">
        <div>
          <dt>{t("conn.platform")}</dt>
          <dd>{PLATFORM_LABEL[conn.platform]}</dd>
        </div>
        <div>
          <dt>{t("conn.signsInWith")}</dt>
          <dd>
            {conn.via === "cli" ? (
              <>
                {t("conn.via.cliPre")} <span className="sd-code-inline">{cli}</span> {t("conn.via.cliPost")}
              </>
            ) : (
              <>
                {t("conn.via.tokenPre")} <span className="sd-code-inline">{conn.tokenEnv || "…"}</span>
              </>
            )}
          </dd>
        </div>
        <div>
          <dt>{t("conn.host")}</dt>
          <dd>{conn.host ? <span className="sd-mono">{conn.host}</span> : <span className="sd-muted">{t("conn.publicHost", { host: DEFAULT_HOST[conn.platform] })}</span>}</dd>
        </div>
        <div>
          <dt>{t("conn.usedBy")}</dt>
          <dd className={views ? undefined : "sd-muted"}>{t("conn.nViews", { n: views })}</dd>
        </div>
      </dl>
      {bad ? (
        <div className="sd-banner sd-banner-bad sd-conn-fix" role="alert">
          <CircleAlert className="sd-icon" />
          <p>
            <b>{conn.via === "cli" ? t("conn.fix.cli", { cli }) : t("conn.fix.token", { env: conn.tokenEnv || "…" })}</b> {t("conn.fix.where")}
            {problem ? <span className="sd-conn-problem">{problem}</span> : null}
          </p>
          <button type="button" className="sd-btn" onClick={retry}>
            <RefreshCw className="sd-icon" />
            {t("conn.testAgain")}
          </button>
        </div>
      ) : null}
    </section>
  );
}
