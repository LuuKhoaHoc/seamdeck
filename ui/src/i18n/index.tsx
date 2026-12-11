import { createContext, useContext, useMemo, type ReactNode } from "react";
import { en, type MessageKey } from "./en";
import { vi } from "./vi";

export type { MessageKey };
export type Translate = (key: MessageKey, vars?: Record<string, string | number>) => string;

const CATALOGS: Record<string, Partial<Record<MessageKey, string>>> = { vi };

/** `vi-VN` → Vietnamese; anything without a catalog → English. */
export function createT(locale: string): Translate {
  const lang = locale.toLowerCase().split(/[-_]/)[0] ?? "en";
  const catalog = CATALOGS[lang] ?? {};
  return (key, vars) => {
    const text: string = catalog[key] ?? en[key];
    return vars ? text.replace(/\{(\w+)\}/g, (m, name: string) => String(vars[name] ?? m)) : text;
  };
}

const I18nContext = createContext<Translate>(createT("en"));

export function I18nProvider({ locale, children }: { locale: string; children: ReactNode }) {
  const t = useMemo(() => createT(locale), [locale]);
  return <I18nContext.Provider value={t}>{children}</I18nContext.Provider>;
}

export const useT = (): Translate => useContext(I18nContext);
