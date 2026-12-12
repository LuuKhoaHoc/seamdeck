import type { Connection } from "@schema/Connection";
import { useCallback, useEffect, useState } from "react";
import { useHost } from "../../host/context";
import type { HostPort } from "../../host/port";
import { whoami } from "../extra";
import { runner } from "../transport";

export type Who = { user?: string; error?: string } | null;

const TTL = 60_000;
const cache = new Map<string, { at: number; p: Promise<string> }>();
const keyOf = (c: Connection) => `${c.platform}:${c.via}:${c.host}:${c.tokenEnv}`;

/** One sign-in check per connection a minute, shared by the sidebar and Settings. */
function ask(c: Connection, host: HostPort, fresh: boolean): Promise<string> {
  const k = keyOf(c);
  const hit = cache.get(k);
  if (hit && !fresh && Date.now() - hit.at < TTL) return hit.p;
  const p = whoami(c, runner(host));
  cache.set(k, { at: Date.now(), p });
  p.catch(() => cache.delete(k));
  return p;
}

/** Who this connection signs in as, live from the tracker; `retry` asks again. */
export function useWhoami(c: Connection): { who: Who; retry: () => void } {
  const host = useHost();
  const [who, setWho] = useState<Who>(null);
  const [n, setN] = useState(0);
  useEffect(() => {
    let live = true;
    setWho(null);
    ask(c, host, n > 0).then(
      (user) => live && setWho({ user }),
      (e) => live && setWho({ error: (e as Error).message }),
    );
    return () => {
      live = false;
    };
  }, [c.platform, c.via, c.host, c.tokenEnv, host, n]); // eslint-disable-line react-hooks/exhaustive-deps
  const retry = useCallback(() => setN((x) => x + 1), []);
  return { who, retry };
}

/** Tests start clean. */
export const resetWhoami = () => cache.clear();
