import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { RouteProvider, memoryRoutes, useRoute } from "../src/app/route";
import type { ReactNode } from "react";

describe("useRoute", () => {
  it("keeps one route object across renders until the route changes", () => {
    const store = memoryRoutes("#/v/abc");
    const wrapper = ({ children }: { children: ReactNode }) => <RouteProvider store={store}>{children}</RouteProvider>;
    const { result, rerender } = renderHook(() => useRoute(), { wrapper });
    const first = result.current[0];
    rerender();
    // An effect keyed on the route (the sidebar sheet closes on navigation) must not fire per render.
    expect(result.current[0]).toBe(first);
    act(() => result.current[1]("#/settings"));
    expect(result.current[0]).not.toBe(first);
    expect(result.current[0].page).toBe("settings");
  });
});
