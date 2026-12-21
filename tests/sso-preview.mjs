// Preview-only sign-in settings (lib/sso.ts hubSettings): a Vercel Preview may sign in through FLAME PH's preview,
// while Production and local runs always use flameph.org and only return to negosyodepot.com.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";

const src = readFileSync(new URL("../lib/sso.ts", import.meta.url), "utf8").replace('import "server-only";', "");
const S = await import(`data:text/javascript;base64,${Buffer.from(stripTypeScriptTypes(src)).toString("base64")}`);
const LIVE = { hub: "https://www.flameph.org", origins: ["https://www.negosyodepot.com", "https://negosyodepot.com"], bypass: null };
const HUB = "https://flameph-web2-git-preview-founderarnold.vercel.app";
const SITE = "https://negosyodepot-git-preview-founderarnold.vercel.app";
const BYPASS = "abcdefghijklmnopqrstuvwxyz012345";
const all = { FLAME_HUB_URL: HUB + "/some/path", SITE_ORIGIN: SITE + "/", FLAME_HUB_BYPASS: BYPASS };

assert.deepEqual(S.hubSettings({}), LIVE, "nothing set: the live addresses");
assert.deepEqual(S.hubSettings({ ...all, VERCEL_ENV: "production" }), LIVE, "Production ignores every preview setting");
assert.deepEqual(S.hubSettings({ ...all, VERCEL_ENV: "development" }), LIVE, "local runs ignore them too");
assert.deepEqual(S.hubSettings(all), LIVE, "no VERCEL_ENV: ignored");
assert.deepEqual(S.hubSettings({ ...all, VERCEL_ENV: "preview" }), { hub: HUB, origins: [SITE], bypass: BYPASS }, "Preview: FLAME PH preview, own address, bypass");
assert.deepEqual(S.hubSettings({ VERCEL_ENV: "preview" }), LIVE, "Preview without settings behaves like before");
assert.equal(S.hubSettings({ VERCEL_ENV: "preview", FLAME_HUB_URL: "http://flameph-web2.vercel.app" }).hub, LIVE.hub, "plain http is refused");
assert.equal(S.hubSettings({ VERCEL_ENV: "preview", FLAME_HUB_URL: "https://user:pw@evil.example" }).hub, LIVE.hub, "addresses with a login are refused");
assert.equal(S.hubSettings({ VERCEL_ENV: "preview", FLAME_HUB_URL: "not a url" }).hub, LIVE.hub);
assert.deepEqual(S.hubSettings({ VERCEL_ENV: "preview", SITE_ORIGIN: "javascript:alert(1)" }).origins, LIVE.origins, "a bad site address is ignored");
assert.equal(S.hubSettings({ VERCEL_ENV: "preview", FLAME_HUB_BYPASS: BYPASS }).bypass, null, "the bypass secret is never sent to flameph.org");
assert.equal(S.hubSettings({ VERCEL_ENV: "preview", FLAME_HUB_URL: HUB, FLAME_HUB_BYPASS: "short" }).bypass, null, "a malformed bypass is ignored");
assert.deepEqual(S.HUB_URL, LIVE.hub, "this test run uses the live hub");
console.log("sso-preview: all checks passed");
