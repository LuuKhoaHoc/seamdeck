import type { Connection } from "@schema/Connection";
import type { View } from "@schema/View";
import { ArrowDown, ArrowUp, Pencil, Plus, Star, Trash2 } from "lucide-react";
import { useState } from "react";
import { useT } from "../i18n";
import { newId } from "../kit/kit";
import { PLATFORM_LABEL } from "./ConnectionsSection";

export function blankView(connId: string): View {
  return {
    id: newId("v"),
    connId,
    name: "",
    kind: "issues",
    project: "",
    scope: "project",
    who: "all",
    members: "",
    columns: "",
    team: "",
    branch: "",
  };
}

const KIND_TAG = { issues: "issues", mrs: "mrs", pipelines: "pipelines" } as const;

/**
 * Saved views as one table (wireframes): kind and place are plain columns, so a wrong scope shows
 * at a glance. Order, "opens first" and delete save at once; the rest is the edit dialog.
 */
export function ViewsSection(props: {
  views: View[];
  connections: Connection[];
  active: string | null;
  busy: boolean;
  onEdit: (id: string | null) => void;
  onCommit: (views: View[], active: string | null) => void;
}) {
  const t = useT();
  const { views, connections, active, onCommit } = props;
  const [asked, setAsked] = useState<string | null>(null);
  const move = (i: number, by: -1 | 1) => {
    const next = [...views];
    const [v] = next.splice(i, 1);
    if (v) next.splice(i + by, 0, v);
    onCommit(next, active);
  };
  const remove = (v: View) => {
    if (asked !== v.id) return setAsked(v.id);
    setAsked(null);
    onCommit(
      views.filter((x) => x.id !== v.id),
      active === v.id ? null : active,
    );
  };
  const where = (v: View, c: Connection | undefined) =>
    c?.platform === "linear" ? { path: v.team, scope: t("view.place.team") } : { path: v.project, scope: c?.platform === "github" ? t("view.place.repo") : t(`view.scope.${v.scope}`) };
  const whose = (v: View) => (v.kind === "pipelines" ? v.branch || t("view.anyBranch") : t(`view.who.${v.who as "mine"}`));

  return (
    <section aria-labelledby="sd-view-h">
      <h2 id="sd-view-h" className="sd-visually-hidden">
        {t("settings.tabs.views")}
      </h2>
      <p className="sd-lead">{t("view.intro")}</p>
      {views.length === 0 ? (
        <p className="sd-empty">{t("view.empty")}</p>
      ) : (
        <div className="sd-ct sd-views-table">
          <table className="sd-dt">
            <thead>
              <tr>
                <th scope="col">{t("view.name")}</th>
                <th scope="col">{t("view.kind")}</th>
                <th scope="col">{t("view.where")}</th>
                <th scope="col" className="sd-hide-narrow">
                  {t("view.who")}
                </th>
                <th scope="col">
                  <span className="sd-visually-hidden">{t("view.actions")}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {views.map((v, i) => {
                const c = connections.find((x) => x.id === v.connId);
                const w = where(v, c);
                const first = active === v.id;
                const name = v.name || t(`view.kind.${v.kind}`);
                return (
                  <tr key={v.id} aria-label={name}>
                    <td>
                      <div className="sd-dt-cell">
                        <span className="sd-ellipsis" title={name}>
                          {name}
                        </span>
                        <span className={c ? "sd-muted" : "sd-tone-bad"}>{c ? c.name || PLATFORM_LABEL[c.platform] : t("view.noConnShort")}</span>
                      </div>
                    </td>
                    <td>
                      <span className="sd-tag">{t(`view.kindTag.${KIND_TAG[v.kind]}`)}</span>
                    </td>
                    <td>
                      <div className="sd-dt-cell">
                        <span className="sd-path">{w.path || "…"}</span>
                        <span className="sd-muted">{w.scope}</span>
                      </div>
                    </td>
                    <td className="sd-hide-narrow">{whose(v)}</td>
                    <td className="sd-r">
                      <span className="sd-row-actions">
                        <button
                          type="button"
                          className="sd-btn sd-btn-ghost sd-btn-icon"
                          aria-pressed={first}
                          aria-label={t("view.setActive", { name })}
                          title={t(first ? "view.isActive" : "view.makeActive")}
                          disabled={props.busy}
                          onClick={() => onCommit(views, first ? null : v.id)}
                        >
                          <Star className={first ? "sd-icon sd-star-on" : "sd-icon"} />
                        </button>
                        <button type="button" className="sd-btn sd-btn-ghost sd-btn-icon" aria-label={t("common.moveUp")} title={t("common.moveUp")} disabled={i === 0 || props.busy} onClick={() => move(i, -1)}>
                          <ArrowUp className="sd-icon" />
                        </button>
                        <button
                          type="button"
                          className="sd-btn sd-btn-ghost sd-btn-icon"
                          aria-label={t("common.moveDown")}
                          title={t("common.moveDown")}
                          disabled={i === views.length - 1 || props.busy}
                          onClick={() => move(i, 1)}
                        >
                          <ArrowDown className="sd-icon" />
                        </button>
                        <button type="button" className="sd-btn sd-btn-ghost sd-btn-icon" aria-label={t("view.editNamed", { name })} title={t("view.edit")} onClick={() => props.onEdit(v.id)}>
                          <Pencil className="sd-icon" />
                        </button>
                        {asked === v.id ? (
                          <button type="button" className="sd-btn sd-btn-danger" disabled={props.busy} onClick={() => remove(v)} onBlur={() => setAsked(null)} autoFocus>
                            {t("common.reallyRemove")}
                          </button>
                        ) : (
                          <button type="button" className="sd-btn sd-btn-ghost sd-btn-icon" aria-label={t("view.removeNamed", { name })} title={t("common.remove")} disabled={props.busy} onClick={() => remove(v)}>
                            <Trash2 className="sd-icon" />
                          </button>
                        )}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <div className="sd-row-start">
        <button type="button" className="sd-btn" disabled={connections.length === 0} onClick={() => props.onEdit(null)}>
          <Plus className="sd-icon" />
          {t("view.add")}
        </button>
        {connections.length === 0 ? <span className="sd-hint">{t("view.needConn")}</span> : null}
      </div>
    </section>
  );
}
