import { FolderOpen, RotateCcw } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import type { CoreApi, FilesState } from "../core/api";
import { useT } from "../i18n";
import { Notice, Toggle } from "../kit/kit";
import { useNotify } from "../kit/overlay";

/** Where Download saves (BR-X13): the folder, and whether the save dialog opens each time. */
export function FilesSection({ api }: { api: CoreApi }) {
  const t = useT();
  const notify = useNotify();
  const [state, setState] = useState<FilesState | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.files().then(setState, (e: Error) => notify(e.message, "error"));
  }, [api, notify]);

  const run = useCallback(
    async (step: () => Promise<FilesState | null>) => {
      setBusy(true);
      try {
        const next = await step();
        if (next) {
          setState(next);
          notify(t("files.saved"));
        }
      } catch (e) {
        notify((e as Error).message, "error");
      } finally {
        setBusy(false);
      }
    },
    [notify, t],
  );

  const pick = () =>
    run(async () => {
      const dir = await api.pickDir(t("files.folder"));
      return dir ? api.setFiles({ saveDir: dir }) : null;
    });

  return (
    <section aria-labelledby="sd-files-h">
      <h2 id="sd-files-h" className="sd-visually-hidden">
        {t("settings.tabs.files")}
      </h2>
      <p className="sd-lead">{t("files.lead")}</p>
      {state ? (
        <section className="sd-card sd-files">
          <div className="sd-files-row">
            <div className="sd-files-text">
              <span>{t("files.folder")}</span>
              <span className="sd-mono sd-files-path" title={state.folder}>
                {state.folderLabel}
              </span>
              {state.saveDir ? <span className="sd-hint">{t("files.default", { path: state.defaultFolder })}</span> : null}
            </div>
            <span className="sd-files-actions">
              {state.saveDir ? (
                <button type="button" className="sd-btn sd-btn-ghost" disabled={busy} onClick={() => void run(() => api.setFiles({ saveDir: null }))}>
                  <RotateCcw className="sd-icon" />
                  {t("files.reset")}
                </button>
              ) : null}
              <button type="button" className="sd-btn" disabled={busy || !state.dialog} onClick={() => void pick()}>
                <FolderOpen className="sd-icon" />
                {t("files.pick")}
              </button>
            </span>
          </div>
          <div className="sd-files-row">
            <div className="sd-files-text">
              <span>{t("files.ask")}</span>
              <span className="sd-hint">{state.ask && state.dialog ? t("files.askOn") : t("files.askOff")}</span>
            </div>
            <Toggle
              label={t("files.ask")}
              checked={state.ask && state.dialog}
              disabled={busy || !state.dialog}
              onChange={(ask) => void run(() => api.setFiles({ ask }))}
            />
          </div>
          {state.dialog ? null : <Notice kind="info">{t("files.noDialog")}</Notice>}
        </section>
      ) : null}
    </section>
  );
}
