import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { copyText } from "../src/host/clipboard";
import { HostProvider } from "../src/host/context";
import type { HostPort } from "../src/host/port";
import { I18nProvider } from "../src/i18n";
import { HandProvider, useHand } from "../src/kit/hand";
import { ToastProvider } from "../src/kit/overlay";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  Reflect.deleteProperty(document, "execCommand");
});

function fakeHost(composer: "insert" | "send" | "none", addToChat?: HostPort["addToChat"]): HostPort {
  return {
    id: "test",
    capabilities: { surfaces: ["page"], composer },
    invoke: async () => undefined as never,
    ...(addToChat ? { addToChat } : {}),
    openUrl: () => undefined,
    project: () => null,
    locale: () => "en",
  };
}

function Button({ text }: { text: string }) {
  const hand = useHand();
  return (
    <button type="button" onClick={() => void hand(text)}>
      hand
    </button>
  );
}

function mount(host: HostPort, os = vi.fn(async () => undefined)) {
  render(
    <HostProvider host={host}>
      <I18nProvider locale="en">
        <ToastProvider closeLabel="Close" os={os}>
          <HandProvider>
            <Button text="the brief" />
          </HandProvider>
        </ToastProvider>
      </I18nProvider>
    </HostProvider>,
  );
  return os;
}

const flush = () => act(async () => await new Promise((r) => setTimeout(r, 0)));

describe("handing text to the agent", () => {
  it("a host with a chat box gets the text at once, nothing is asked", async () => {
    const add = vi.fn(async () => undefined);
    mount(fakeHost("insert", add));
    fireEvent.click(screen.getByText("hand"));
    await flush();
    expect(add).toHaveBeenCalledWith("the brief");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("a host that can only send asks first and sends on confirm (BR-X04)", async () => {
    const add = vi.fn(async () => undefined);
    mount(fakeHost("send", add));
    fireEvent.click(screen.getByText("hand"));
    await flush();
    expect(add).not.toHaveBeenCalled();
    expect(screen.getByText("the brief")).toBeTruthy();
    fireEvent.click(screen.getByText("Send to chat"));
    await flush();
    expect(add).toHaveBeenCalledOnce();
    expect(add).toHaveBeenCalledWith("the brief");
  });

  it("cancelling the question sends nothing", async () => {
    const add = vi.fn(async () => undefined);
    mount(fakeHost("send", add));
    fireEvent.click(screen.getByText("hand"));
    await flush();
    fireEvent.click(screen.getByText("Cancel"));
    await flush();
    expect(add).not.toHaveBeenCalled();
  });

  it("a send the host refuses falls back to copying the text", async () => {
    const write = vi.fn(async () => undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText: write }, configurable: true });
    const add = vi.fn(async () => {
      throw new Error("The host refused the message");
    });
    mount(fakeHost("send", add));
    fireEvent.click(screen.getByText("hand"));
    await flush();
    fireEvent.click(screen.getByText("Send to chat"));
    await flush();
    expect(write).toHaveBeenCalledWith("the brief");
  });
});

describe("copyText in a frame without clipboard-write", () => {
  it("falls back to a selection and execCommand when the async API throws", async () => {
    Object.defineProperty(navigator, "clipboard", {
      value: {
        writeText: async () => {
          throw new DOMException("Document is not focused.", "NotAllowedError");
        },
      },
      configurable: true,
    });
    const copied: string[] = [];
    Object.defineProperty(document, "execCommand", {
      value: (cmd: string) => {
        if (cmd === "copy") copied.push((document.querySelector(".sd-clip-probe") as HTMLTextAreaElement).value);
        return true;
      },
      configurable: true,
    });
    await copyText("hello");
    expect(copied).toEqual(["hello"]);
    expect(document.querySelector(".sd-clip-probe")).toBeNull();
  });

  it("rejects with the original error when both ways fail", async () => {
    Object.defineProperty(navigator, "clipboard", {
      value: {
        writeText: async () => {
          throw new DOMException("denied", "NotAllowedError");
        },
      },
      configurable: true,
    });
    Object.defineProperty(document, "execCommand", { value: () => false, configurable: true });
    await expect(copyText("x")).rejects.toThrow("denied");
  });
});
