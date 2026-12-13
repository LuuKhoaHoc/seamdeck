/**
 * Copy text. A sandboxed MCP App frame has no `clipboard-write` permission, so the async API
 * throws there (Antigravity, Claude Desktop); a selection plus `execCommand("copy")` inside the
 * user's click still works.
 */
export async function copyText(text: string): Promise<void> {
  try {
    if (!navigator.clipboard) throw new Error("The clipboard is not available here");
    await navigator.clipboard.writeText(text);
  } catch (first) {
    if (execCopy(text)) return;
    throw first instanceof Error ? first : new Error(String(first));
  }
}

/** `copyText` for a click handler: say what happened, never throw. */
export function copyThen(text: string, ok: () => void, fail: (message: string) => void = () => undefined): Promise<void> {
  return copyText(text).then(ok, (e: unknown) => fail(e instanceof Error ? e.message : String(e)));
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
