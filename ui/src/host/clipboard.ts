/**
 * What a host can add when the page's own clipboard is blocked (BR-X14): `os` asks core to copy on
 * the machine it runs on; `manual` shows the text for the user to copy by hand.
 */
export interface ClipboardAssist {
  os?: (text: string) => Promise<void>;
  manual?: (text: string) => void;
}
let assist: ClipboardAssist = {};

/** Register the assists for the page; the returned function removes them. */
export function setClipboardAssist(next: ClipboardAssist): () => void {
  assist = next;
  return () => {
    if (assist === next) assist = {};
  };
}

/**
 * Copy text on any OS and in any host. A sandboxed MCP App frame has no `clipboard-write`
 * permission, so the async API throws there (Antigravity, Claude Desktop). Order: the async API, a
 * selection plus `execCommand("copy")` inside the user's click, core's `os.copy`, then a box with
 * the text selected. Resolves `true` when the text is on the clipboard and `false` when the box
 * took over (the user copies it, so nothing may say "Copied"). Rejects when nothing is left to try.
 */
export async function copyText(text: string): Promise<boolean> {
  let first: unknown;
  try {
    if (!navigator.clipboard) throw new Error("The clipboard is not available here");
    await navigator.clipboard.writeText(text);
    return true;
  } catch (e) {
    first = e;
  }
  if (execCopy(text)) return true;
  if (assist.os) {
    try {
      await assist.os(text);
      return true;
    } catch {
      // core could not either (no clipboard tool installed): fall through to the box
    }
  }
  if (assist.manual) {
    assist.manual(text);
    return false;
  }
  throw first instanceof Error ? first : new Error(String(first));
}

/** `copyText` for a click handler: `ok` runs only when the text is on the clipboard; never throws. */
export function copyThen(text: string, ok: () => void, fail: (message: string) => void = () => undefined): Promise<void> {
  return copyText(text).then(
    (done) => {
      if (done) ok();
    },
    (e: unknown) => fail(e instanceof Error ? e.message : String(e)),
  );
}

function execCopy(text: string): boolean {
  if (typeof document.execCommand !== "function") return false;
  const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const sel = document.getSelection();
  const saved = sel && sel.rangeCount ? sel.getRangeAt(0) : null;
  const box = document.createElement("textarea");
  box.className = "sd-clip-probe";
  box.value = text;
  box.setAttribute("readonly", "");
  document.body.append(box);
  box.select();
  let done = false;
  try {
    done = document.execCommand("copy");
  } catch {
    done = false;
  }
  box.remove();
  if (sel && saved) {
    sel.removeAllRanges();
    sel.addRange(saved);
  }
  active?.focus?.();
  return done;
}
