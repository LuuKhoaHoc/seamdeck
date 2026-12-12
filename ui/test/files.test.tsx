import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { coreApi } from "../src/core/api";
import type { HostPort } from "../src/host/port";
import { I18nProvider } from "../src/i18n";
import { ToastProvider } from "../src/kit/overlay";
import { FilesSection } from "../src/settings/FilesSection";

afterEach(cleanup);

/** A fake core for files.*: the folder dialog answers `picked`. */
function fakeHost(picked: string | null, dialog = true) {
  const state = { saveDir: null as string | null, ask: true };
  const calls: Array<{ method: string; params: Record<string, unknown> }> = [];
  const view = () => ({
    ...state,
    folder: state.saveDir ?? "/home/me/Downloads",
    folderLabel: state.saveDir ? state.saveDir.replace("/home/me", "~") : "~/Downloads",
    defaultFolder: "~/Downloads",
    dialog,
  });
  const host: HostPort = {
    id: "web",
    capabilities: { surfaces: ["page"], composer: "none" },
    async invoke<T>(method: string, params: Record<string, unknown> = {}): Promise<T> {
      calls.push({ method, params });
      if (method === "files.get") return view() as T;
      if (method === "files.pickDir") return { path: picked } as T;
      if (method === "files.set") {
        if ("saveDir" in params) state.saveDir = params.saveDir as string | null;
        if (typeof params.ask === "boolean") state.ask = params.ask;
        return view() as T;
      }
      throw new Error(`unexpected ${method}`);
    },
    openExternal() {},
    locale: () => "en",
  } as unknown as HostPort;
  return { host, calls, state };
}

function mount(host: HostPort) {
  render(
    <I18nProvider locale="en">
      <ToastProvider closeLabel="Close">
        <FilesSection api={coreApi(host)} />
      </ToastProvider>
    </I18nProvider>,
  );
}

describe("BR-X13: Settings › Downloads", () => {
  it("shows the folder, picks a new one through the OS dialog and remembers it", async () => {
    const f = fakeHost("/home/me/Pictures/tickets");
    mount(f.host);
    expect(await screen.findByText("~/Downloads")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Choose folder/ }));
    expect(await screen.findByText("~/Pictures/tickets")).toBeTruthy();
    expect(f.calls.map((c) => c.method)).toEqual(["files.get", "files.pickDir", "files.set"]);
    expect(f.state.saveDir).toBe("/home/me/Pictures/tickets");
    expect(screen.getByText("Default: ~/Downloads")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Use default/ }));
    await waitFor(() => expect(f.state.saveDir).toBeNull());
  });

  it("a cancelled dialog changes nothing; the ask switch is saved", async () => {
    const f = fakeHost(null);
    mount(f.host);
    await screen.findByText("~/Downloads");
    fireEvent.click(screen.getByRole("button", { name: /Choose folder/ }));
    await waitFor(() => expect(f.calls.at(-1)?.method).toBe("files.pickDir"));
    expect(f.calls.some((c) => c.method === "files.set")).toBe(false);

    const ask = screen.getByRole("switch", { name: "Ask where to save each time" }) as HTMLInputElement;
    expect(ask.checked).toBe(true);
    fireEvent.click(ask);
    await waitFor(() => expect(f.state.ask).toBe(false));
    expect(screen.getByText(/go straight to this folder/)).toBeTruthy();
  });

  it("without a dialog on the machine, says so and saves straight to the folder", async () => {
    const f = fakeHost(null, false);
    mount(f.host);
    expect(await screen.findByText(/No file dialog on this machine/)).toBeTruthy();
    expect((screen.getByRole("button", { name: /Choose folder/ }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("switch") as HTMLInputElement).disabled).toBe(true);
  });
});
