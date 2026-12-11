import type { Connection } from "@schema/Connection";
import type { HostSettings } from "@schema/HostSettings";
import type { View } from "@schema/View";
import type { HostPort, LegacyWork } from "../host/port";

/** The editable part of work.json. Capabilities (`hosts`) are changed one by one, audited. */
export interface WorkDraft {
  connections: Connection[];
  views: View[];
  active: string | null;
}

export interface WorkSettings extends WorkDraft {
  hosts: Record<string, HostSettings>;
}

export interface Pong {
  version: string;
  seamdeck: string;
  host: string;
  transport: string;
  features: string[];
  capabilities: { write: boolean; insightDelete: boolean };
}

export interface ConnectionCheck {
  id: string;
  ready: boolean;
  problem: string | null;
}

export interface AuditEntry {
  at: number;
  by: string;
  host: string;
  write: boolean;
  insightDelete: boolean;
}

/** Typed wrappers over the core commands the Settings page uses (spec 4.4). */
export function coreApi(h: HostPort) {
  return {
    ping: () => h.invoke<Pong>("ping"),
    getConfig: () => h.invoke<WorkSettings>("work.config.get"),
    /** Problems as core sees them; nothing is written (the rules live in core, BR-X08). */
    problems: (d: WorkDraft) =>
      h.invoke<{ problems: string[] }>("work.config.set", { ...d, dryRun: true }).then((r) => r.problems),
    save: (d: WorkDraft) => h.invoke<{ saved: boolean }>("work.config.set", { ...d }),
    setHost: (host: string, patch: Partial<HostSettings>) =>
      h.invoke<HostSettings & { host: string }>("work.host.set", { host, ...patch }),
    check: () => h.invoke<{ connections: ConnectionCheck[] }>("work.check").then((r) => r.connections),
    /** First run only: core refuses when work.json exists (AC-W07). */
    importLegacy: (w: LegacyWork) =>
      h.invoke<{ imported: boolean; connections?: number; views?: number; notes: string[] }>("work.config.import", { ...w }),
    audit: (limit = 10) => h.invoke<{ entries: AuditEntry[] }>("work.audit.list", { limit }).then((r) => r.entries),
  };
}

export type CoreApi = ReturnType<typeof coreApi>;
