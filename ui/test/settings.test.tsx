import type { Connection } from "@schema/Connection";
import type { HostSettings } from "@schema/HostSettings";
import type { View } from "@schema/View";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { HostProvider } from "../src/host/context";
import { CoreError, type HostPort } from "../src/host/port";
import { I18nProvider, createT } from "../src/i18n";
import { en } from "../src/i18n/en";
import { vi as viCatalog } from "../src/i18n/vi";
import { SettingsPage } from "../src/settings/SettingsPage";

afterEach(cleanup);

/** A fake core: keeps work.json in memory, applies the two rules the tests need. */
function fakeHost(seed: { connections?: Connection[]; views?: View[]; hosts?: Record<string, HostSettings> } = {}) {
  const state = {
    connections: seed.connections ?? [],
    views: seed.views ?? [],
    active: null as string | null,
    hosts: seed.hosts ?? {},
    audit: [] as Array<Record<string, unknown>>,
  };
  const calls: Array<{ method: string; params: Record<string, unknown> }> = [];
  const problems = (d: { connections: Connection[]; views: View[] }) => {
    const out: string[] = [];
    for (const c of d.connections) {
      if (!c.name.trim()) out.push("a connection needs a name");
      if (c.via === "token" && !/^[A-Z_][A-Z0-9_]*$/.test(c.tokenEnv)) out.push(`connection "${c.name}": name the environment variable`);
    }
    for (const v of d.views) if (v.kind === "pipelines" && v.scope === "group") out.push(`view "${v.name}": pipelines need one project`);
    return out;
  };
  const host: HostPort = {
    id: "web",
    capabilities: { surfaces: ["page"], composer: "none" },
    async invoke<T>(method: string, params: Record<string, unknown> = {}): Promise<T> {
      calls.push({ method, params });
      const r = ((): unknown => {
        switch (method) {
          case "ping":
            return { version: "1.0.0", seamdeck: "0.1.0", host: "web", transport: "web", features: ["work", "insight"], capabilities: { write: false, insightDelete: false } };
          case "work.config.get":
            return { connections: state.connections, views: state.views, active: state.active, hosts: state.hosts };
          case "work.config.set": {
            const d = params as unknown as { connections: Connection[]; views: View[]; active: string | null; dryRun?: boolean };
            const p = problems(d);
            if (d.dryRun) return { saved: false, problems: p };
            if (p.length) throw new CoreError(-32602, "InvalidParams", p.join("; "));
            Object.assign(state, { connections: d.connections, views: d.views, active: d.active });
            return { saved: true };
          }
          case "work.host.set": {
            const id = params.host as string;
            const h = { ...(state.hosts[id] ?? { write: false, insightDelete: false }) };
            if (typeof params.write === "boolean") h.write = params.write;
            if (typeof params.insightDelete === "boolean") h.insightDelete = params.insightDelete;
            state.hosts = { ...state.hosts, [id]: h };
            state.audit.push({ at: 1796963000, by: "web", host: id, ...h });
            return { host: id, ...h };
          }
          case "work.check":
            return { connections: state.connections.map((c) => ({ id: c.id, ready: c.via === "cli", problem: c.via === "cli" ? null : `${c.tokenEnv} is not set` })) };
          case "work.audit.list":
            return { entries: state.audit };
          default:
            throw new CoreError(-32601, "MethodNotFound", method);
        }
      })();
      return r as T;
    },
    openUrl: () => undefined,
    project: () => null,
    locale: () => "en",
  };
  return { host, state, calls };
}

function renderPage(host: HostPort, locale = "en", tab?: "connections" | "views" | "hosts" | "about") {
  return render(
    <HostProvider host={host}>
      <I18nProvider locale={locale}>
        <SettingsPage {...(tab ? { tab } : {})} />
      </I18nProvider>
    </HostProvider>,
  );
}

const gitlab: Connection = { id: "c1", name: "Work GitLab", platform: "gitlab", via: "cli", host: "gitlab.example.com", tokenEnv: "" };

describe("i18n (AC-X08)", () => {
  it("falls back to English for a missing key, never shows the key", () => {
    const t = createT("vi-VN");
    expect(t("common.save")).toBe("Lưu");
    // The catalogs are complete; take a key out to see the per-key fallback.
    const kept = viCatalog["view.kind.issues"];
    delete viCatalog["view.kind.issues"];
    try {
      expect(t("view.kind.issues")).toBe(en["view.kind.issues"]);
    } finally {
      viCatalog["view.kind.issues"] = kept;
    }
    expect(createT("fr")("common.save")).toBe("Save");
    expect(t("conn.host.hint", { default: "gitlab.com" })).toContain("gitlab.com");
  });

  it("every Vietnamese key exists in English", () => {
    for (const k of Object.keys(viCatalog)) expect(Object.keys(en)).toContain(k);
  });
});

describe("Settings page", () => {
  it("adds a connection, shows core's problems while typing, saves once they are fixed", async () => {
    const { host, state } = fakeHost();
    renderPage(host);
    fireEvent.click(await screen.findByRole("button", { name: "Add connection" }));
    // empty name: core reports a problem, Save stays disabled
    expect(await screen.findByText("a connection needs a name")).toBeTruthy();
    const save = screen.getByRole("button", { name: "Save" }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);

    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Work GitLab" } });
    fireEvent.change(screen.getByLabelText("Sign-in"), { target: { value: "token" } });
    fireEvent.change(screen.getByLabelText("Token variable"), { target: { value: "glpat-abc" } });
    expect(await screen.findByText(/name the environment variable/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Token variable"), { target: { value: "GITLAB_TOKEN" } });
    await waitFor(() => expect(screen.queryByText(/name the environment variable/)).toBeNull());
    await waitFor(() => expect(save.disabled).toBe(false));

    await act(async () => fireEvent.click(save));
    await waitFor(() => expect(state.connections).toHaveLength(1));
    expect(state.connections[0]).toMatchObject({ name: "Work GitLab", via: "token", tokenEnv: "GITLAB_TOKEN" });
    // after save the readiness check runs: the variable is not set in the fake
    expect(await screen.findByText("GITLAB_TOKEN is not set")).toBeTruthy();
  });

  it("Linear offers only token sign-in and no host field", async () => {
    const { host } = fakeHost();
    renderPage(host);
    fireEvent.click(await screen.findByRole("button", { name: "Add connection" }));
    fireEvent.change(screen.getByLabelText("Platform"), { target: { value: "linear" } });
    const via = screen.getByLabelText("Sign-in") as HTMLSelectElement;
    expect([...via.options].map((o) => o.value)).toEqual(["token"]);
    expect(screen.queryByLabelText("Host")).toBeNull();
  });

  it("views: GitHub shows issues only; pipelines never offer group scope", async () => {
    const github: Connection = { id: "c2", name: "GH", platform: "github", via: "cli", host: "", tokenEnv: "" };
    const { host } = fakeHost({ connections: [gitlab, github] });
    renderPage(host, "en", "views");
    fireEvent.click(await screen.findByRole("button", { name: "Add view" }));
    const kind = screen.getByLabelText("Shows") as HTMLSelectElement;
    expect([...kind.options].map((o) => o.value)).toEqual(["issues", "mrs", "pipelines"]);
    fireEvent.change(kind, { target: { value: "pipelines" } });
    expect(screen.queryByLabelText("Scope")).toBeNull();
    expect(screen.getByLabelText("Branch")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Connection"), { target: { value: "c2" } });
    const kind2 = screen.getByLabelText("Shows") as HTMLSelectElement;
    expect([...kind2.options].map((o) => o.value)).toEqual(["issues"]);
  });

  it("hosts: turning write on asks first and goes through work.host.set; off does not ask", async () => {
    const { host, state, calls } = fakeHost();
    renderPage(host, "en", "hosts");
    const sw = (await screen.findByRole("switch", { name: "codex: Change the tracker" })) as HTMLInputElement;
    fireEvent.click(sw);
    expect(calls.some((c) => c.method === "work.host.set")).toBe(false);
    expect(screen.getByText(/codex will be able to change issues/)).toBeTruthy();
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Turn on" })));
    await waitFor(() => expect(state.hosts.codex?.write).toBe(true));
    expect(calls.filter((c) => c.method === "work.config.set")).toHaveLength(0);
    expect(await screen.findByText(/web set codex to write On/)).toBeTruthy();

    const on = screen.getByRole("switch", { name: "codex: Change the tracker" }) as HTMLInputElement;
    await waitFor(() => expect(on.checked).toBe(true));
    await act(async () => fireEvent.click(on));
    await waitFor(() => expect(state.hosts.codex?.write).toBe(false));
    expect(screen.queryByRole("button", { name: "Turn on" })).toBeNull();
  });

  it("marks the running host and renders in Vietnamese", async () => {
    const { host } = fakeHost();
    renderPage(host, "vi", "hosts");
    expect(await screen.findByText("web (ứng dụng này)")).toBeTruthy();
    expect(screen.getByRole("tab", { name: "Kết nối" })).toBeTruthy();
    const table = screen.getByRole("table");
    expect(within(table).getByText("Thay đổi tracker")).toBeTruthy();
  });

  it("an unauthorized tab says how to get access", async () => {
    const host: HostPort = {
      ...fakeHost().host,
      invoke: () => Promise.reject(new CoreError(401, "Unauthorized", "missing token")),
    };
    renderPage(host);
    expect(await screen.findByText(/Open the link that `seamdeck web` printed/)).toBeTruthy();
  });
});
