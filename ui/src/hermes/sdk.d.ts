declare module "@hermes/plugin-sdk" {
  interface ReadableAtom<T> {
    get(): T;
    subscribe(cb: () => void): () => void;
  }

  export const ROUTES_AREA: "routes";
  export const SIDEBAR_NAV_AREA: "sidebar.nav";
  export const PALETTE_AREA: string;
  export const host: {
    state: { cwd: ReadableAtom<string>; focusedStoredSessionId: ReadableAtom<string | null> };
    navigate(path: string): void;
    openSession(id: string, options: { awaitHydration: boolean }): Promise<void>;
    composer: {
      getDraft(sessionId: string): Promise<string | null>;
      insertText(sessionId: string, text: string, options: { mode: "block" }): Promise<boolean>;
    };
  };

  export function openExternalLink(url: string): void;

  export interface PluginContext {
    rest<T>(path: string, options: { method: "POST"; body: unknown; timeoutMs?: number }): Promise<T>;
    os: { openExternal(url: string): Promise<boolean> };
    register(contribution: { id: string; area: string } & (
      | { title: string; data: { path: string }; render(): import("react").ReactNode }
      | { title: string; data: { placement: "right"; width: string }; render(): import("react").ReactNode }
      | { data: { path: string; label: string; codicon: string } }
      | { data: { id: string; label: string; keywords: string[]; run(): void } }
    )): () => void;
  }
}

declare module "virtual:seamdeck-scoped-css" {
  const styles: string;
  export default styles;
}
