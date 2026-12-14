import { describe, expect, it } from "vitest";
import { INLINE_HEIGHT, inlineHeight } from "../src/host/mcpFrame";

describe("inlineHeight", () => {
  it("asks an inline host for a working height", () => {
    expect(inlineHeight({ displayMode: "inline" })).toBe(INLINE_HEIGHT);
    expect(inlineHeight({ displayMode: "inline", containerDimensions: {} })).toBe(INLINE_HEIGHT);
  });

  it("stays within the host's own maximum", () => {
    expect(inlineHeight({ displayMode: "inline", containerDimensions: { maxHeight: 500 } })).toBe(500);
    expect(inlineHeight({ displayMode: "inline", containerDimensions: { maxHeight: 2000 } })).toBe(INLINE_HEIGHT);
  });

  it("leaves a frame the host already sized to the host", () => {
    expect(inlineHeight({ displayMode: "inline", containerDimensions: { height: 400 } })).toBeUndefined();
    expect(inlineHeight({ displayMode: "fullscreen" })).toBeUndefined();
    expect(inlineHeight({ displayMode: "pip" })).toBeUndefined();
    expect(inlineHeight({})).toBeUndefined();
  });
});
