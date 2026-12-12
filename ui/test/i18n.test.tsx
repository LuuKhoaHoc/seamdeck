import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { HostI18nProvider, I18nProvider, createT, langOf, useT } from "../src/i18n";
import { en, type MessageKey } from "../src/i18n/en";
import { vi } from "../src/i18n/vi";
import { zh } from "../src/i18n/zh";
import { ago } from "../src/work/board";

afterEach(cleanup);

const holes = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join(",");

describe("BR-X06: the UI speaks the host app's language (en default, vi, zh)", () => {
  it("maps host tags to a catalog and everything else to English", () => {
    expect(langOf("vi-VN")).toBe("vi");
    expect(langOf("zh-CN")).toBe("zh");
    expect(langOf("zh_Hant_TW")).toBe("zh");
    expect(langOf("fr-FR")).toBe("en");
    expect(langOf("")).toBe("en");
    expect(createT("zh-CN")("common.save")).toBe("保存");
    expect(createT("de")("common.save")).toBe("Save");
  });

  it("Vietnamese and Chinese cover every key, and no catalog loses a {placeholder}", () => {
    const keys = Object.keys(en) as MessageKey[];
    expect(keys.filter((k) => zh[k] === undefined)).toEqual([]);
    expect(keys.filter((k) => vi[k] === undefined)).toEqual([]);
    for (const [name, cat] of [["vi", vi], ["zh", zh]] as const) {
      const bad = keys.filter((k) => cat[k] !== undefined && holes(cat[k]!) !== holes(en[k]));
      expect(bad, name).toEqual([]);
    }
  });

  it("switches language live when the host app does", () => {
    let lang = "en-US";
    const subs = new Set<() => void>();
    const host = { locale: () => lang, onLocaleChange: (cb: () => void) => (subs.add(cb), () => void subs.delete(cb)) };
    function Label() {
      const t = useT();
      return <span>{t("common.save")}</span>;
    }
    render(
      <HostI18nProvider host={host}>
        <Label />
      </HostI18nProvider>,
    );
    expect(screen.getByText("Save")).toBeTruthy();
    act(() => {
      lang = "zh-CN";
      for (const cb of subs) cb();
    });
    expect(screen.getByText("保存")).toBeTruthy();
    act(() => {
      lang = "vi-VN";
      for (const cb of subs) cb();
    });
    expect(screen.getByText("Lưu")).toBeTruthy();
  });

  it("relative times follow the UI language, not the browser's", () => {
    const now = Date.parse("2026-12-12T10:00:00Z");
    const threeHours = "2026-12-12T07:00:00Z";
    render(<I18nProvider locale="zh-CN">{null}</I18nProvider>);
    expect(ago(threeHours, now)).toBe("3小时");
    render(<I18nProvider locale="vi-VN">{null}</I18nProvider>);
    expect(ago(threeHours, now)).toBe("3 giờ");
    render(<I18nProvider locale="en">{null}</I18nProvider>);
    expect(ago(threeHours, now)).toBe("3h");
  });
});
