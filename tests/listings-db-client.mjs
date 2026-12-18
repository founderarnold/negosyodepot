// Checks the server's Supabase helper without a network: settings parsing and the member token's shape and signature.
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";

const src = readFileSync(new URL("../lib/listings-db.ts", import.meta.url), "utf8").replace('import "server-only";', "");
const js = stripTypeScriptTypes(src);
const mod = await import(`data:text/javascript;base64,${Buffer.from(js).toString("base64")}`);

assert.equal(mod.dbConfig({}), null, "no settings: database off");
assert.equal(mod.dbConfig({ SUPABASE_URL: "https://evil.example.com", SUPABASE_PUBLISHABLE_KEY: "pk" }), null, "only supabase.co project URLs");
const secret = "s".repeat(40);
const cfg = mod.dbConfig({ SUPABASE_URL: "https://abcd1234.supabase.co/", SUPABASE_PUBLISHABLE_KEY: "pk", SUPABASE_MEMBER_TOKEN_SECRET: secret, SUPABASE_MEMBER_TOKEN_KID: "k1" });
assert.equal(cfg.url, "https://abcd1234.supabase.co");
assert.equal(mod.dbConfig({ SUPABASE_URL: "https://abcd1234.supabase.co", SUPABASE_PUBLISHABLE_KEY: "pk", SUPABASE_MEMBER_TOKEN_SECRET: "short" }).tokenSecret, null, "short secrets are ignored");

const now = 1_800_000_000;
const token = mod.memberToken(cfg, "flame-sub-123", now);
const [h, b, s] = token.split(".");
assert.deepEqual(JSON.parse(Buffer.from(h, "base64url")), { alg: "HS256", typ: "JWT", kid: "k1" });
const claims = JSON.parse(Buffer.from(b, "base64url"));
assert.equal(claims.sub, "flame-sub-123");
assert.equal(claims.role, "authenticated");
assert.equal(claims.aud, "authenticated");
assert.equal(claims.exp - claims.iat, 300, "tokens last 5 minutes");
assert.equal(Object.keys(claims).some((k) => /admin|staff|review/i.test(k)), false, "tokens never carry staff rights");
assert.equal(s, createHmac("sha256", secret).update(`${h}.${b}`).digest("base64url"), "signed with the shared secret");
assert.equal(mod.memberToken({ ...cfg, tokenSecret: null }, "x"), null, "no secret: no member token");
assert.equal(mod.memberToken(cfg, ""), null, "no subject: no member token");

assert.equal(await mod.signedMediaUrl(cfg, "../../etc/passwd"), null, "only listing photo paths can be signed");
console.log("listings-db-client: ok");
