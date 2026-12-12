import type { HostPort } from "../host/port";
import type { Target } from "./transport";

/** Turns an image into the Markdown that shows it; null: the tracker has no upload API. */
export type Upload = ((file: File) => Promise<string>) | null;

/** The GitLab project a comment of item `id` lives in: `<pid>:<iid>` ids carry it. */
export const projectOf = (t: Target, id: string): string => (t.platform === "gitlab" && id.includes(":") ? (id.split(":")[0] ?? t.project) : t.project);

function base64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/**
 * Comment images through core (`work.upload`): core checks the bytes, picks the tracker's upload
 * API and holds the token. GitHub has no such API, so there is no uploader for it.
 */
export function uploaderFor(host: HostPort, t: Target): (itemId: string) => Upload {
  if (t.platform === "github") return () => null;
  return (itemId) => async (file) => {
    const r = await host.invoke<{ markdown: string }>("work.upload", {
      connId: t.connId,
      project: projectOf(t, itemId),
      name: file.name || "image.png",
      data: base64(await file.arrayBuffer()),
    });
    return r.markdown;
  };
}
