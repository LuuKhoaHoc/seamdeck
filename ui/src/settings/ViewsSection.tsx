import type { Connection } from "@schema/Connection";
import type { Scope } from "@schema/Scope";
import type { View } from "@schema/View";
import type { ViewKind } from "@schema/ViewKind";
import { useT } from "../i18n";
import { Button, SelectField, TextField, newId } from "../kit/kit";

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

export function ViewsSection(props: {
  views: View[];
  connections: Connection[];
  active: string | null;
  onChange: (next: View[]) => void;
  onActive: (id: string) => void;
}) {
  const t = useT();
  const { views, connections, onChange } = props;
  const update = (i: number, patch: Partial<View>) => onChange(views.map((v, j) => (j === i ? { ...v, ...patch } : v)));
  const move = (i: number, by: -1 | 1) => {
    const next = [...views];
    const [v] = next.splice(i, 1);
    if (v) next.splice(i + by, 0, v);
    onChange(next);
  };

  return (
    <section aria-labelledby="sd-view-h">
      <h2 id="sd-view-h" className="sd-visually-hidden">
        {t("settings.tabs.views")}
      </h2>
      {views.length === 0 ? <p className="sd-empty">{t("view.empty")}</p> : null}
      {views.map((v, i) => {
        const conn = connections.find((c) => c.id === v.connId);
        const platform = conn?.platform ?? "gitlab";
        const kinds: ViewKind[] = platform === "gitlab" ? ["issues", "mrs", "pipelines"] : ["issues"];
        const whos = v.kind === "mrs" ? ["mine", "review", "team", "all"] : ["mine", "team", "all"];
        return (
          <section key={v.id} className="sd-card" aria-label={v.name || t(`view.kind.${v.kind}`)}>
            <header className="sd-card-head">
              <span>{v.name || t(`view.kind.${v.kind}`)}</span>
              <label className="sd-inline">
                <input
                  type="radio"
                  name="sd-active-view"
                  checked={props.active === v.id}
                  onChange={() => props.onActive(v.id)}
                />
                {t("view.active")}
              </label>
            </header>
            <div className="sd-grid">
              <TextField label={t("view.name")} value={v.name} onChange={(name) => update(i, { name })} />
              <SelectField
                label={t("view.connection")}
                value={v.connId}
                options={[
                  ...(conn ? [] : [{ value: v.connId, label: "—" }]),
                  ...connections.map((c) => ({ value: c.id, label: c.name || c.platform })),
                ]}
                onChange={(connId) => update(i, { connId })}
              />
              <SelectField<ViewKind>
                label={t("view.kind")}
                value={v.kind}
                options={kinds.map((k) => ({ value: k, label: t(`view.kind.${k}`) }))}
                onChange={(kind) => update(i, kind === "pipelines" ? { kind, scope: "project" } : { kind })}
              />
              {platform === "linear" ? (
                <TextField label={t("view.team")} value={v.team} mono placeholder="ENG" onChange={(team) => update(i, { team })} />
              ) : (
                <TextField
                  label={t(platform === "github" ? "view.repo" : "view.project")}
                  value={v.project}
                  mono
                  onChange={(project) => update(i, { project: project.trim() })}
                />
              )}
              {platform === "gitlab" && v.kind !== "pipelines" ? (
                <SelectField<Scope>
                  label={t("view.scope")}
                  value={v.scope}
                  options={(["project", "group"] as const).map((s) => ({ value: s, label: t(`view.scope.${s}`) }))}
                  onChange={(scope) => update(i, { scope })}
                />
              ) : null}
              {v.kind !== "pipelines" ? (
                <SelectField
                  label={t("view.who")}
                  value={whos.includes(v.who) ? v.who : "all"}
                  options={whos.map((w) => ({ value: w, label: t(`view.who.${w as "mine"}`) }))}
                  onChange={(who) => update(i, { who })}
                />
              ) : (
                <TextField label={t("view.branch")} value={v.branch} mono onChange={(branch) => update(i, { branch })} />
              )}
              {v.who === "team" && platform !== "linear" ? (
                <TextField label={t("view.members")} value={v.members} mono onChange={(members) => update(i, { members })} />
              ) : null}
              {v.kind === "issues" ? (
                <TextField label={t("view.columns")} value={v.columns} onChange={(columns) => update(i, { columns })} />
              ) : null}
            </div>
            <div className="sd-row-end">
              <Button onClick={() => move(i, -1)} disabled={i === 0} title={t("common.moveUp")}>
                ↑
              </Button>
              <Button onClick={() => move(i, 1)} disabled={i === views.length - 1} title={t("common.moveDown")}>
                ↓
              </Button>
              <Button kind="danger" onClick={() => onChange(views.filter((_, j) => j !== i))}>
                {t("common.remove")}
              </Button>
            </div>
          </section>
        );
      })}
      <Button disabled={connections.length === 0} onClick={() => onChange([...views, blankView(connections[0]?.id ?? "")])}>
        {t("view.add")}
      </Button>
    </section>
  );
}
