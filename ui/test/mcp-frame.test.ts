import { describe, expect, it } from "vitest";
import { INLINE_HEIGHT, inlineHeight, otherMode } from "../src/host/mcpFrame";

describe("otherMode", () => {
  it("offers fullscreen from an inline frame and the way back", () => {
    const both = ["inline", "fullscreen"] as const;
    expect(otherMode({ displayMode: "inline", availableDisplayModes: [...both] })).toBe("fullscreen");
    expect(otherMode({ displayMode: "fullscreen", availableDisplayModes: [...both] })).toBe("inline");
  });

  it("offers nothing the host did not list", () => {
    expect(otherMode({ displayMode: "inline" })).toBeUndefined();
    expect(otherMode({ displayMode: "inline", availableDisplayModes: ["inline"] })).toBeUndefined();
    expect(otherMode({ displayMode: "fullscreen", availableDisplayModes: ["fullscreen"] })).toBeUndefined();
    expect(otherMode({ displayMode: "pip", availableDisplayModes: ["inline", "fullscreen", "pip"] })).toBeUndefined();
    expect(otherMode({})).toBeUndefined();
  });
});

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
