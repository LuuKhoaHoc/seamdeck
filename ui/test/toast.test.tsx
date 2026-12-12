import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { ToastProvider, useNotify } from "../src/kit/overlay";

function Fire({ text, kind }: { text: string; kind?: "ok" | "error" }) {
  const notify = useNotify();
  return (
    <button type="button" onClick={() => notify(text, kind)}>
      fire
    </button>
  );
}

afterEach(cleanup);

const flush = () => act(async () => await new Promise((r) => setTimeout(r, 0)));

describe("BR-X12: toasts are OS notifications through core", () => {
  it("sends the toast to the OS and shows nothing in-app", async () => {
    const sent: [string, string][] = [];
    const os = async (text: string, kind: string) => void sent.push([text, kind]);
    render(
      <ToastProvider closeLabel="Close" os={os}>
        <Fire text="Saved image.png." />
      </ToastProvider>,
    );
    fireEvent.click(screen.getByText("fire"));
    await flush();
    expect(sent).toEqual([["Saved image.png.", "ok"]]);
    expect(screen.queryByText("Saved image.png.")).toBeNull();
  });

  it("falls back in-app when core cannot notify, and stops asking the OS", async () => {
    let calls = 0;
    const os = async () => {
      calls += 1;
      throw new Error("notify-send could not start");
    };
    render(
      <ToastProvider closeLabel="Close" os={os}>
        <Fire text="Copy failed" kind="error" />
      </ToastProvider>,
    );
    fireEvent.click(screen.getByText("fire"));
    await flush();
    expect(screen.getByRole("alert", { hidden: true }).textContent).toContain("Copy failed");
    fireEvent.click(screen.getByText("fire"));
    await flush();
    expect(calls).toBe(1);
    expect(screen.getAllByRole("alert", { hidden: true })).toHaveLength(2);
  });

  it("without an OS path the toast stays in-app", async () => {
    render(
      <ToastProvider closeLabel="Close">
        <Fire text="Saved" />
      </ToastProvider>,
    );
    fireEvent.click(screen.getByText("fire"));
    expect((await screen.findByRole("status", { hidden: true })).textContent).toContain("Saved");
  });
});
