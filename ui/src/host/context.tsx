import { createContext, useContext, type ReactNode } from "react";
import type { HostPort } from "./port";

const HostContext = createContext<HostPort | null>(null);

export function HostProvider({ host, children }: { host: HostPort; children: ReactNode }) {
  return <HostContext.Provider value={host}>{children}</HostContext.Provider>;
}

export function useHost(): HostPort {
  const h = useContext(HostContext);
  if (!h) throw new Error("useHost outside HostProvider");
  return h;
}
