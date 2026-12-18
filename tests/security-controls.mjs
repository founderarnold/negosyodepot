import { createHmac } from "node:crypto";
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";

const localEnv = Object.fromEntries(
  (!process.env.CI && existsSync(".env.local") ? readFileSync(".env.local", "utf8") : "")
    .split(/\r?\n/)
    .filter(line => /^[A-Za-z_][A-Za-z0-9_]*=/.test(line))
    .map(line => { const at = line.indexOf("="); return [line.slice(0, at), line.slice(at + 1)]; }),
);
Object.assign(process.env, localEnv);
const secret = process.env.SSO_SECRET_NEGOSYODEPOT || process.env.SSO_SECRET;
if (!secret || secret.length < 32) throw new Error("Synthetic SSO secret is not configured");

const { backTo, checkState, nonceMatches, readSession, signSession, signSiteCall } = await import("../lib/sso.ts");
const assert = (condition, message) => { if (!condition) throw new Error(message); };
const now = Math.floor(Date.now() / 1000);
const sign = claims => {
  const body = Buffer.from(JSON.stringify(claims)).toString("base64url");
  return `v1.${body}.${createHmac("sha256", secret).update(body).digest("base64url")}`;
};

const valid = signSession({ email: "synthetic-security@example.invalid", name: "Synthetic Security", sub: "stable-security-subject", since: now, chk: now });
assert(valid && readSession(valid)?.sub === "stable-security-subject", "Valid stable-subject session was rejected");
assert(!readSession(`${valid.slice(0, -1)}x`), "Tampered session signature was accepted");
const base = { email: "synthetic-security@example.invalid", sub: "stable-security-subject", since: now, chk: now, iat: now, exp: now + 300 };
assert(!readSession(sign({ ...base, iss: "wrong", aud: "negosyodepot-session-v2" })), "Wrong session issuer was accepted");
assert(!readSession(sign({ ...base, iss: "negosyodepot", aud: "wrong" })), "Wrong session audience was accepted");
assert(!readSession(sign({ ...base, iss: "negosyodepot", aud: "negosyodepot-session-v2", exp: now - 1 })), "Expired session was accepted");
assert(!readSession(sign({ ...base, iss: "negosyodepot", aud: "negosyodepot-session-v2", iat: now + 120 })), "Future-issued session was accepted");
assert(backTo("https://attacker.invalid/steal", "https://www.negosyodepot.com") === "https://www.negosyodepot.com/", "External redirect was accepted");
assert(backTo("//attacker.invalid/steal", "https://www.negosyodepot.com") === "https://www.negosyodepot.com/", "Protocol-relative redirect was accepted");
assert(backTo("/dashboard?tab=stock", "https://www.negosyodepot.com").endsWith("/dashboard?tab=stock"), "Safe local redirect was rejected");
assert(checkState("state-value.nonce-value", "state-value")?.nonce === "nonce-value", "Valid state binding was rejected");
assert(!checkState("state-value.nonce-value", "other-state"), "Wrong state was accepted");
assert(nonceMatches("nonce-value", "nonce-value") && !nonceMatches("nonce-value", "wrong"), "Nonce validation failed");
const siteCall = signSiteCall("security-test", { sub: "stable-security-subject" }, 120);
const siteClaims = JSON.parse(Buffer.from(siteCall.split(".")[1], "base64url").toString());
assert(siteClaims.jti && siteClaims.exp - siteClaims.iat === 120 && siteClaims.aud === "flameph", "Site call lacks bounded replay metadata");

const port = Number(process.env.SECURITY_CONTROLS_PORT || 3242);
const origin = `http://127.0.0.1:${port}`;
const nextBin = import.meta.resolve("next/dist/bin/next").replace(/^file:\/\//, "").replace(/^\/(.:\/)/, "$1");
const server = spawn(process.execPath, [nextBin, "start", "--hostname", "127.0.0.1", "--port", String(port)], { cwd: process.cwd(), env: { ...process.env, ...localEnv, NEXT_TELEMETRY_DISABLED: "1" }, stdio: "ignore" });
try {
  let ready = false;
  for (let attempt = 0; attempt < 100; attempt += 1) {
    try { if ((await fetch(origin)).status < 500) { ready = true; break; } } catch {}
    await new Promise(resolve => setTimeout(resolve, 300));
  }
  assert(ready, "Production server did not start for header verification");
  const home = await fetch(origin);
  const csp = home.headers.get("content-security-policy") || "";
  assert(csp.includes("default-src 'self'") && csp.includes("frame-ancestors 'none'") && !csp.includes("unsafe-eval"), "CSP is missing required restrictions");
  assert(home.headers.get("strict-transport-security")?.includes("max-age=31536000"), "HSTS is missing");
  assert(home.headers.get("x-content-type-options") === "nosniff", "nosniff is missing");
  assert(home.headers.get("x-frame-options") === "DENY", "frame denial is missing");
  assert(home.headers.get("referrer-policy") === "strict-origin-when-cross-origin", "referrer policy is missing");
  assert(home.headers.get("permissions-policy")?.includes("payment=()"), "permissions policy is missing");

  const start = await fetch(`${origin}/auth/flame/start?next=${encodeURIComponent("https://attacker.invalid/steal")}`, { redirect: "manual" });
  const startLocation = new URL(start.headers.get("location"));
  assert(start.status === 307 && startLocation.origin === "https://www.flameph.org", "SSO start did not use the approved hub");
  assert(startLocation.searchParams.get("state") && startLocation.searchParams.get("nonce"), "SSO start omitted state or nonce");
  assert(startLocation.searchParams.get("return")?.startsWith("https://www.negosyodepot.com/"), "SSO return was not normalized to the allowlisted site");
  const authCookie = start.headers.getSetCookie().find(value => value.startsWith("__Host-flame_auth=")) || "";
  assert(/Secure/i.test(authCookie) && /HttpOnly/i.test(authCookie) && /SameSite=Lax/i.test(authCookie), "Browser-bound SSO cookie flags are incomplete");

  const callback = await fetch(`${origin}/auth/flame?state=wrong&code=forged&next=${encodeURIComponent("https://attacker.invalid/steal")}`, { redirect: "manual", headers: { cookie: authCookie.split(";")[0] } });
  const callbackLocation = new URL(callback.headers.get("location"));
  const localCallback = ["127.0.0.1", "localhost"].includes(callbackLocation.hostname) && callbackLocation.port === String(port);
  assert(callback.status === 307 && localCallback && callbackLocation.pathname === "/", `Invalid callback escaped the local service (${callback.status} ${callbackLocation.origin}${callbackLocation.pathname})`);
  assert(!callback.headers.getSetCookie().some(value => value.startsWith("nd_session=") && !/Max-Age=0/.test(value)), "Invalid callback created a session");

  const crossSiteLogout = await fetch(`${origin}/auth/logout`, { redirect: "manual", headers: { "sec-fetch-site": "cross-site" } });
  assert(crossSiteLogout.headers.get("location") === "https://www.negosyodepot.com/", "Cross-site logout request reached the hub");
  console.log("Security controls passed: signed sessions, issuer/audience/expiry, state/nonce, redirect allowlists, cookie flags, callback refusal, logout origin, CSP, and headers.");
} finally {
  server.kill();
}
