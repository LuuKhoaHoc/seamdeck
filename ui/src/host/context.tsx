import { createContext, useContext, type ReactNode } from "react";
import type { HostPort } from "./port";

const HostContext = createContext<HostPort | null>(null);

export function HostProvider({ host, children }: { host: HostPort; children: ReactNode }) {
  return <HostContext.Provider value={host}>{children}</HostContext.Provider>;
}

/** For kit parts that only tune themselves to the host and also render outside one (tests, docs). */
export const useMaybeHost = (): HostPort | null => useContext(HostContext);

export function useHost(): HostPort {
  const h = useContext(HostContext);
  if (!h) throw new Error("useHost outside HostProvider");
  return h;
}
