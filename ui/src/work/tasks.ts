/**
 * Task lists (`- [ ] item`) in tracker Markdown: find them in the source and tick one, the way
 * GitLab and GitHub do when a checkbox is clicked. Fenced code is skipped, so a `- [ ]` inside a
 * code block is never touched. The rendered checkboxes are matched by order.
 */

export interface TaskItem {
  /** Line number (0-based) of the item. */
  line: number;
  checked: boolean;
  /** The item's own text, for a re-read check. */
  text: string;
}

const TASK = /^(\s{0,3}(?:>\s?)*\s*(?:[-*+]|\d{1,9}[.)])\s+)\[([ xX])\](\s|$)(.*)$/;
const FENCE = /^\s{0,3}(`{3,}|~{3,})/;

export function taskItems(src: string): TaskItem[] {
  const out: TaskItem[] = [];
  let fence: string | null = null;
  src.split("\n").forEach((raw, line) => {
    const l = raw.replace(/\r$/, "");
    const f = FENCE.exec(l);
    if (f) {
      const mark = f[1] ?? "";
      if (!fence) fence = mark;
      else if (mark[0] === fence[0] && mark.length >= fence.length) fence = null;
      return;
    }
    if (fence) return;
    const m = TASK.exec(l);
    if (m) out.push({ line, checked: m[2] !== " ", text: (m[4] ?? "").trim() });
  });
  return out;
}

/**
 * The source with task `index` set to `checked`; null when there is no such task or (with
 * `expect`) its text differs, so a body changed elsewhere is never ticked blindly.
 */
export function toggleTask(src: string, index: number, checked: boolean, expect?: string): string | null {
  const item = taskItems(src)[index];
  if (!item || (expect != null && item.text !== expect)) return null;
  const lines = src.split("\n");
  const l = lines[item.line] ?? "";
  lines[item.line] = l.replace(TASK, (_all, lead: string, _box: string, sp: string, rest: string) => `${lead}[${checked ? "x" : " "}]${sp}${rest}`);
  return lines.join("\n");
}
