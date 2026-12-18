import "server-only";
import { createHmac } from "node:crypto";

/**
 * NegosyoDepot's own Supabase project (never FLAME PH's or MarketplacePH's), used only from this server.
 * Settings live in Vercel, never in Git:
 *   SUPABASE_URL                  https://<project>.supabase.co
 *   SUPABASE_PUBLISHABLE_KEY      the project's publishable (anon) key
 *   SUPABASE_MEMBER_TOKEN_SECRET  a shared secret (32+ characters) imported into the project's JWT signing keys
 *   SUPABASE_MEMBER_TOKEN_KID     optional: the key id Supabase shows for that imported secret
 * No service-role key is used: every call runs as a visitor or as the signed-in member, so the row level security
 * rules in supabase/migrations/20261218000001_listings.sql decide what each person can see and change.
 */

export type DbConfig = { url: string; publishableKey: string; tokenSecret: string | null; kid: string | null };

export function dbConfig(env: Record<string, string | undefined> = process.env): DbConfig | null {
  const url = env.SUPABASE_URL?.trim().replace(/\/+$/, "");
  const publishableKey = env.SUPABASE_PUBLISHABLE_KEY?.trim();
  if (!url || !publishableKey || !/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(url)) return null;
  const secret = env.SUPABASE_MEMBER_TOKEN_SECRET?.trim();
  return { url, publishableKey, tokenSecret: secret && secret.length >= 32 ? secret : null, kid: env.SUPABASE_MEMBER_TOKEN_KID?.trim() || null };
}

export const MEMBER_TOKEN_SECONDS = 300;
const b64 = (v: unknown) => Buffer.from(JSON.stringify(v)).toString("base64url");

/**
 * A 5-minute token for one request, so the database sees the member's FLAME PH subject (`sub`) with role
 * `authenticated`. Staff rights come from the database's listing_staff table, never from this token.
 */
export function memberToken(cfg: DbConfig, subject: string, now = Math.floor(Date.now() / 1000)): string | null {
  if (!cfg.tokenSecret || !subject || subject.length > 200) return null;
  const header = b64({ alg: "HS256", typ: "JWT", ...(cfg.kid ? { kid: cfg.kid } : {}) });
  const body = b64({ iss: "negosyodepot", aud: "authenticated", role: "authenticated", sub: subject, iat: now, exp: now + MEMBER_TOKEN_SECONDS });
  const sig = createHmac("sha256", cfg.tokenSecret).update(`${header}.${body}`).digest("base64url");
  return `${header}.${body}.${sig}`;
}

function headers(cfg: DbConfig, subject?: string): Record<string, string> | null {
  const token = subject ? memberToken(cfg, subject) : cfg.publishableKey;
  return token ? { apikey: cfg.publishableKey, authorization: `Bearer ${token}` } : null;
}

export type DbResult<T> = { ok: boolean; status: number; data: T | null; error: string | null };

/**
 * Calls the project's data API as a visitor (no subject) or as the member, and says why a call failed: the database's
 * own message (for example "Finish the disclosure card first: ...") so the page can show it in plain words.
 * status 0 means not set up, or the project could not be reached.
 */
export async function dbCall<T>(cfg: DbConfig, path: string, init: { subject?: string; method?: string; body?: unknown; waitMs?: number; returnRows?: boolean } = {}): Promise<DbResult<T>> {
  const h = headers(cfg, init.subject);
  if (!h || !path.startsWith("/")) return { ok: false, status: 0, data: null, error: "not_configured" };
  try {
    const r = await fetch(`${cfg.url}/rest/v1${path}`, {
      method: init.method ?? "GET",
      headers: { ...h, "content-type": "application/json", accept: "application/json", ...(init.returnRows ? { prefer: "return=representation" } : {}) },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      cache: "no-store",
      signal: AbortSignal.timeout(init.waitMs ?? 5000),
    });
    const text = await r.text();
    let json: unknown = null;
    try { json = text ? JSON.parse(text) : null; } catch { json = null; }
    if (r.ok) return { ok: true, status: r.status, data: json as T, error: null };
    const message = json && typeof json === "object" && typeof (json as { message?: unknown }).message === "string" ? (json as { message: string }).message : `error_${r.status}`;
    return { ok: false, status: r.status, data: null, error: message.slice(0, 300) };
  } catch {
    return { ok: false, status: 0, data: null, error: "unreachable" };
  }
}

/** Calls the project's data API as a visitor (no subject) or as the member. Returns null when not set up or on failure. */
export async function dbRest<T>(cfg: DbConfig, path: string, init: { subject?: string; method?: string; body?: unknown; waitMs?: number } = {}): Promise<T | null> {
  const r = await dbCall<T>(cfg, path, init);
  return r.ok ? r.data : null;
}

/** A signed link (10 minutes) to one listing photo. Storage only signs it if this visitor may see the listing. */
export async function signedMediaUrl(cfg: DbConfig, objectPath: string, subject?: string): Promise<string | null> {
  const h = headers(cfg, subject);
  if (!h || !/^[0-9a-f-]{36}\/[A-Za-z0-9._-]{1,120}$/.test(objectPath)) return null;
  try {
    const r = await fetch(`${cfg.url}/storage/v1/object/sign/listing-media/${objectPath}`, {
      method: "POST", headers: { ...h, "content-type": "application/json" }, body: JSON.stringify({ expiresIn: 600 }),
      cache: "no-store", signal: AbortSignal.timeout(5000),
    });
    const j = r.ok ? ((await r.json()) as { signedURL?: string }) : null;
    return j?.signedURL ? `${cfg.url}/storage/v1${j.signedURL}` : null;
  } catch {
    return null;
  }
}
