import { Maximize2, Minimize2 } from "lucide-react";
import { useSyncExternalStore } from "react";
import { otherMode, type DisplayMode } from "../host/mcpFrame";
import { useT } from "../i18n";

/** What the toggle needs from the MCP Apps `App`; `full.tsx` wires the real one. */
export interface FrameControl {
  /** The host's current answer: which mode the page would switch to, if it may switch at all. */
  target(): DisplayMode | undefined;
  request(mode: DisplayMode): Promise<unknown>;
  subscribe(cb: () => void): () => void;
}

/**
 * Fullscreen for a host that shows the page inline under a chat message (Claude Desktop): the
 * page is a whole app, so it asks the host for the room instead of living in a strip. A host that
 * fixes the frame itself offers no other mode and shows nothing.
 */
export function FrameToggle({ control }: { control: FrameControl }) {
  const t = useT();
  const target = useSyncExternalStore(control.subscribe, () => control.target() ?? "");
  if (!target) return null;
  const label = t(target === "fullscreen" ? "frame.fullscreen" : "frame.inline");
  const Icon = target === "fullscreen" ? Maximize2 : Minimize2;
  return (
    <button type="button" className="sd-frame-toggle" title={label} aria-label={label} onClick={() => void control.request(target)}>
      <Icon className="sd-icon" aria-hidden />
    </button>
  );
}
