/** What an MCP Apps host says about the frame it puts the page in (`hostContext` of `ui/initialize`). */
export type DisplayMode = "inline" | "fullscreen" | "pip";
export interface HostFrame {
  displayMode?: DisplayMode;
  availableDisplayModes?: DisplayMode[];
  containerDimensions?: { height?: number; maxHeight?: number };
}

/** The mode a toggle would switch to: fullscreen from inline, back from fullscreen, only if offered. */
export function otherMode(frame: HostFrame): "fullscreen" | "inline" | undefined {
  const next = frame.displayMode === "inline" ? "fullscreen" : frame.displayMode === "fullscreen" ? "inline" : undefined;
  return next && frame.availableDisplayModes?.includes(next) ? next : undefined;
}

/** A working height for the whole app: sidebar, list and detail need room a chat bubble does not give. */
export const INLINE_HEIGHT = 720;

/**
 * The height to ask a host for, or `undefined` to leave the frame to the host.
 * An inline host (a chat that shows the page under a message) gives a page about 150 px until it
 * says otherwise, so the page asks for a working height, within the host's own maximum. A host that
 * fixes the frame itself (Antigravity's page, fullscreen) is not asked: it already sized it.
 */
export function inlineHeight(frame: HostFrame): number | undefined {
  if (frame.displayMode !== "inline") return undefined;
  const dims = frame.containerDimensions;
  if (dims?.height !== undefined) return undefined;
  return Math.min(INLINE_HEIGHT, dims?.maxHeight ?? INLINE_HEIGHT);
}
