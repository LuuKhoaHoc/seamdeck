import { type ReactNode, useEffect, useRef, useState } from "react";
import { setClipboardAssist } from "../host/clipboard";
import { useHost } from "../host/context";
import { modLabel } from "../host/platform";
import { useT } from "../i18n";

/**
 * Wires `copyText` to this host (BR-X14): core's `os.copy` where the host runs on the user's own
 * machine (not the web page, whose browser may be elsewhere), and a box with the text selected when
 * nothing else could reach the clipboard.
 */
export function ClipboardProvider({ children }: { children: ReactNode }) {
  const host = useHost();
  const [text, setText] = useState<string | null>(null);
  useEffect(
    () =>
      setClipboardAssist({
        ...(host.copy
          ? { os: host.copy }
          : host.id === "web"
            ? {}
            : { os: (t: string) => host.invoke("os.copy", { text: t }).then(() => undefined) }),
        manual: setText,
      }),
    [host],
  );
  return (
    <>
      {children}
      {text !== null ? <ManualCopy text={text} onClose={() => setText(null)} /> : null}
    </>
  );
}

function ManualCopy({ text, onClose }: { text: string; onClose: () => void }) {
  const t = useT();
  const dialog = useRef<HTMLDialogElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const d = dialog.current;
    if (d && !d.open) {
      if (typeof d.showModal === "function") d.showModal();
      else d.setAttribute("open", "");
    }
    box.current?.focus();
    box.current?.select();
  }, []);
  return (
    <dialog
      ref={dialog}
      className="sd-dialog"
      aria-label={t("clip.title")}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <div className="sd-dialog-body">
        <h2>{t("clip.title")}</h2>
        <p className="sd-muted">{t("clip.body", { key: `${modLabel()}+C` })}</p>
        <textarea ref={box} className="sd-hand-preview sd-clip-box" readOnly value={text} onFocus={(e) => e.currentTarget.select()} />
      </div>
      <div className="sd-row-end">
        <button type="button" className="sd-btn sd-btn-primary" onClick={onClose}>
          {t("clip.done")}
        </button>
      </div>
    </dialog>
  );
}
