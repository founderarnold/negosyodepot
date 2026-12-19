import "server-only";
import { memberToken, type DbConfig } from "@/lib/listings-db";

/**
 * Deal room files in the private `deal-documents` bucket. Every call runs as the signed-in member, so storage's
 * row level security (supabase/migrations/20261220000002_deal_room.sql) decides: a file is uploaded only to the path
 * the database gave its document row, and a link is signed only for the seller or an approved buyer.
 */
const PATH = /^[0-9a-f-]{36}\/[0-9a-f-]{36}\.(pdf|jpg|png|webp|csv|xlsx|docx)$/;
export const LINK_SECONDS = 600;

const auth = (cfg: DbConfig, sub: string) => {
  const token = memberToken(cfg, sub);
  return token ? { apikey: cfg.publishableKey, authorization: `Bearer ${token}` } : null;
};

export async function uploadDealFile(cfg: DbConfig, sub: string, path: string, body: ArrayBuffer, type: string): Promise<boolean> {
  const h = auth(cfg, sub);
  if (!h || !PATH.test(path)) return false;
  try {
    const r = await fetch(`${cfg.url}/storage/v1/object/deal-documents/${path}`, {
      method: "POST", headers: { ...h, "content-type": type, "x-upsert": "false" }, body, cache: "no-store", signal: AbortSignal.timeout(20000),
    });
    return r.ok;
  } catch {
    return false;
  }
}

/** A link that works for 10 minutes, or null if this member may not open the file. */
export async function signedDealLink(cfg: DbConfig, sub: string, path: string, downloadName: string): Promise<string | null> {
  const h = auth(cfg, sub);
  if (!h || !PATH.test(path)) return null;
  try {
    const r = await fetch(`${cfg.url}/storage/v1/object/sign/deal-documents/${path}`, {
      method: "POST", headers: { ...h, "content-type": "application/json" }, body: JSON.stringify({ expiresIn: LINK_SECONDS }),
      cache: "no-store", signal: AbortSignal.timeout(5000),
    });
    const j = r.ok ? ((await r.json()) as { signedURL?: string }) : null;
    if (!j?.signedURL) return null;
    const url = new URL(`${cfg.url}/storage/v1${j.signedURL}`);
    url.searchParams.set("download", downloadName);
    return url.toString();
  } catch {
    return null;
  }
}
