const args = process.argv.slice(2);
const allowHttp = args.includes("--allow-http");
const baseline = args.includes("--baseline");
const supplied = args.find((arg) => !arg.startsWith("--")) ?? process.env.PILOT_SMOKE_URL;
if (!supplied) {
  console.error("Usage: npm run release:pilot:smoke -- https://pilot.example.test");
  process.exit(1);
}
const base = new URL(supplied);
if (base.protocol !== "https:" && !allowHttp) {
  console.error("Pilot smoke checks require HTTPS. Use --allow-http only for an isolated local server.");
  process.exit(1);
}
const origin = base.origin;
const approvedHandoffHost = (host) => host === "flameph.org" || host.endsWith(".flameph.org");
const redirectHost = (response) => {
  try { return new URL(response.headers.get("location"), origin).hostname; } catch { return null; }
};
const results = [];
let failed = false;
const record = (name, ok, detail) => { results.push({ name, ok, detail }); failed ||= !ok; };

async function request(path, options = {}) {
  try {
    return await fetch(`${origin}${path}`, { redirect: "manual", signal: AbortSignal.timeout(15_000), ...options });
  } catch (error) {
    record(path, false, error instanceof Error ? error.message : "request failed");
    return null;
  }
}

const root = await request("/");
if (root) {
  const body = await root.text();
  record("public home", root.status === 200 && body.includes("NegosyoDepot"), `HTTP ${root.status}`);
  for (const [header, expected] of [["strict-transport-security", /max-age=/i], ["content-security-policy", /default-src/i], ["x-content-type-options", /^nosniff$/i], ["x-frame-options", /^DENY$/i]]) {
    const value = root.headers.get(header) ?? "";
    record(`header ${header}`, expected.test(value), value || "missing");
  }
}

for (const path of ["/fulfillmentbymsmes", "/transactions", "/fulfillment-admin", "/buy-business", "/sell-business", "/pasalo-business"]) {
  const response = await request(path);
  if (response) {
    const host = redirectHost(response);
    const reachable = response.status >= 200 && response.status < 300;
    const approvedRedirect = response.status >= 300 && response.status < 400 && (host === base.hostname || (host && approvedHandoffHost(host)));
    record(`route ${path}`, reachable || approvedRedirect, `HTTP ${response.status}${host ? ` → ${host}` : ""}`);
  }
}

const status = await request("/api/fulfillment/status");
if (status) {
  let payload = null;
  try { payload = await status.json(); } catch {}
  record("fulfillment health", status.status === 200 && payload?.ok === true && payload?.enabled === true && payload?.databaseConfigured === true, `HTTP ${status.status}`);
  record("pilot allowlist mode", payload?.pilotAccessMode === "allowlist", payload?.pilotAccessMode ?? "missing");
}

const unauthenticated = await request("/api/fulfillment/applications");
if (unauthenticated) record("unauthenticated API denial", unauthenticated.status === 401, `HTTP ${unauthenticated.status}`);
const signIn = await request("/auth/flame/start?mode=login&next=%2F%23%2Ffulfillmentbymsmes");
if (signIn) {
  const location = signIn.headers.get("location") ?? "";
  let safe = false;
  try { safe = approvedHandoffHost(new URL(location, origin).hostname); } catch {}
  record("FLAME PH sign-in handoff", signIn.status >= 300 && signIn.status < 400 && safe, location ? "approved host" : "missing redirect");
}

for (const result of results) console.log(`${result.ok ? "PASS" : "FAIL"}  ${result.name} (${result.detail})`);
if (failed) {
  console.error(baseline
    ? "Baseline smoke failed. No deployment was changed; keep promotion blocked and record the missing production capabilities."
    : "Post-deployment smoke failed. Execute the documented Vercel/application rollback; do not patch production manually.");
  process.exit(1);
}
console.log("Public, TLS/header, health, allowlist, unauthenticated-access, and sign-in smoke checks passed.");
