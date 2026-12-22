// Home top like flameph.org's (owner, 20 Dec 2026) at 320, 360, 412, 600, 820, 1024 and 1440px:
//  - "What's your next move?" opens the Create sheet; the photo button and Create story open flameph.org's New Post
//    with NegosyoDepot already ticked.
//  - The Stories row shows FLAME PH posts that members chose to share here (faked answer of
//    https://www.flameph.org/api/ecosystem/stories?site=negosyodepot), and tapping one opens the full-screen viewer
//    (public/story-viewer.js, 22 Dec 2026): several stories per member, next/close, reactions and replies that hand
//    over to flameph.org's story page. With no shared stories, a short note says how to be first.
//  - Home still starts with "What do you want to do?" as its only h1.
// `--screens` saves screenshots to docs/screenshots/stories/.
import { mkdirSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { isolate, launchBrowser, startSite } from "./helpers/server.mjs";

const WIDTHS = [320, 360, 412, 600, 820, 1024, 1440];
const screens = process.argv.includes("--screens");
const shotDir = "docs/screenshots/stories";
if (screens) mkdirSync(shotDir, { recursive: true });
const CREATE = "https://www.flameph.org/new-post?share=negosyodepot&story=1#post-photos";
const PIXEL = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const STORIES = [
  { id: "1", name: "Example Tea House", avatar: null, picture: "https://ltkvrqaihkmpsdmcwhtg.supabase.co/storage/v1/object/public/media/a/1.jpg", video: null, caption: "Example: our new milk tea flavor is out today", url: "https://www.flameph.org/posts/1",
    items: [
      { id: "1:0", picture: "https://ltkvrqaihkmpsdmcwhtg.supabase.co/storage/v1/object/public/media/a/1.jpg", video: null, caption: "Example: our new milk tea flavor is out today", url: "https://www.flameph.org/posts/1", storyUrl: "https://www.flameph.org/stories/1", sound: { title: "Kapihan Lo-fi", url: "https://www.flameph.org/sounds/stories/kapihan-lofi.mp3" } },
      { id: "1:1", picture: "https://ltkvrqaihkmpsdmcwhtg.supabase.co/storage/v1/object/public/media/a/2.jpg", video: null, caption: "Example: second photo", url: "https://www.flameph.org/posts/1", storyUrl: "https://www.flameph.org/stories/1", sound: { title: "Evil", url: "https://evil.example/x.mp3" } },
    ] },
  { id: "2", name: "Example Bakery <b>", avatar: "https://ltkvrqaihkmpsdmcwhtg.supabase.co/storage/v1/object/public/media/b/a.jpg", picture: "https://ltkvrqaihkmpsdmcwhtg.supabase.co/storage/v1/object/public/media/b/2.jpg", video: null, caption: "Example: pandesal for bulk orders", url: "https://www.flameph.org/posts/2" },
  { id: "3", name: "Bad link", picture: "javascript:alert(1)", url: "https://www.flameph.org/posts/3" },
];
const failures = [];
const check = (ok, message) => { if (!ok) failures.push(message); };
const site = await startSite(Number(process.env.STORIES_TEST_PORT || 3291));
const browser = await launchBrowser();

async function open(width, { stories = STORIES, signedIn = false } = {}) {
  const context = await browser.newContext({ viewport: { width, height: width < 600 ? 780 : 900 }, serviceWorkers: "block", hasTouch: width < 1024, isMobile: width < 600 });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await isolate(page, { member: signedIn ? { name: "Example Member", email: "m@example.com", badge: null } : null });
  await page.route("https://www.flameph.org/api/ecosystem/stories**", (r) => r.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify({ site: "negosyodepot", stories }) }));
  await page.route("https://ltkvrqaihkmpsdmcwhtg.supabase.co/**", (r) => r.fulfill({ status: 200, contentType: "image/png", body: PIXEL }));
  await page.goto(`${site.origin}/#/`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector("#main h1");
  // Wait until the Stories row is filled (or shows its note).
  for (let i = 0; i < 60 && (await page.evaluate(() => document.querySelector("[data-nd-stories]")?.getAttribute("aria-busy"))) !== "false"; i++) await page.waitForTimeout(250);
  return { page, context, errors };
}

try {
  for (const width of WIDTHS) {
    const where = `${width}px`;
    const { page, context, errors } = await open(width);
    check((await page.locator("#main h1").count()) === 1 && /What do you want to do\?/.test(await page.locator("#main h1").innerText()), `${where}: Home h1 changed`);
    check((await page.locator(".nd-composer-box").innerText()).includes("What's your next move?"), `${where}: composer text`);
    check((await page.locator(".nd-composer-photo").getAttribute("href")) === CREATE, `${where}: photo button link`);
    check((await page.locator(".nd-story-create").getAttribute("href")) === CREATE, `${where}: Create story link`);
    check((await page.locator("[data-nd-story]").count()) === 2, `${where}: shows the 2 valid stories (bad link dropped)`);
    check((await page.locator(".nd-story-name").nth(1).innerText()) === "Example Bakery <b>", `${where}: names are shown as text`);
    const sizes = await page.$$eval(".nd-composer-box, .nd-composer-photo, .nd-composer-me, .nd-story", (els) => els.map((el) => el.getBoundingClientRect()).filter((r) => r.height < 44 || r.width < 44).length);
    check(sizes === 0, `${where}: touch targets under 44px`);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    check(overflow <= 1, `${where}: page scrolls sideways by ${overflow}px`);
    const axe = await new AxeBuilder({ page }).include(".nd-home-top").withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
    const bad = axe.violations.filter((v) => ["serious", "critical"].includes(v.impact));
    check(!bad.length, `${where}: accessibility: ${bad.map((v) => `${v.id} (${v.nodes[0].target.join(" ")})`).join(", ")}`);
    if (screens && [320, 360, 412, 600, 820, 1024, 1440].includes(width)) await page.screenshot({ path: `${shotDir}/home-${width}.png` });

    // A story opens full screen (shared viewer): caption, FLAME PH links, next story, reply hand-over, Close.
    check((await page.locator("[data-nd-story='0'] .nd-story-count").innerText()) === "2", `${where}: shows 2 stories for the member`);
    await page.locator("[data-nd-story='0']").click();
    const dlg = page.locator("dialog.fsv[open]");
    await dlg.waitFor();
    const box = await dlg.boundingBox();
    check(width >= 640 || (box && box.width >= width - 1), `${where}: viewer is full screen`);
    check((await dlg.locator(".fsv-caption").innerText()).includes("milk tea"), `${where}: viewer caption`);
    check((await dlg.locator(".fsv-link").getAttribute("href")) === "https://www.flameph.org/posts/1", `${where}: See post link`);
    check((await dlg.locator(".fsv-note").innerText()).includes("Kapihan Lo-fi"), `${where}: sound name`);
    check((await dlg.locator("a[data-react='love']").getAttribute("href")) === "https://www.flameph.org/stories/1", `${where}: Love opens the story on FLAME PH`);
    check((await dlg.locator("a[data-handoff]").first().getAttribute("href")).startsWith("https://www.flameph.org/stories/1?say="), `${where}: quick reply hands over with the text`);
    check((await dlg.locator(".fsv-bar").count()) === 2, `${where}: one bar per story`);
    const vAxe = await new AxeBuilder({ page }).include("dialog.fsv").withTags(["wcag2a", "wcag2aa", "wcag22aa"]).analyze();
    const vBad = vAxe.violations.filter((v) => ["serious", "critical"].includes(v.impact));
    check(!vBad.length, `${where}: viewer accessibility: ${vBad.map((v) => `${v.id} (${v.nodes[0].target.join(" ")})`).join(", ")}`);
    if (screens && (width === 360 || width === 1440)) await page.screenshot({ path: `${shotDir}/viewer-${width}.png` });
    await dlg.locator(".fsv-tap.next").click();
    check((await dlg.locator("[data-where]").innerText()).includes("2 of 2"), `${where}: next story`);
    check((await dlg.locator(".fsv-note").count()) === 0, `${where}: a sound from another site is never played`);
    await page.keyboard.press("Escape");
    await page.waitForTimeout(100);
    check((await page.locator("dialog.fsv[open]").count()) === 0, `${where}: viewer closes`);
    check(await page.evaluate(() => document.activeElement?.dataset?.ndStory === "0"), `${where}: focus back on the story`);
    check(await page.locator("[data-nd-story='0']").evaluate((b) => b.classList.contains("nd-story-seen")), `${where}: seen ring after viewing`);
    await page.evaluate(() => localStorage.removeItem("flame_story_seen_v1"));

    // "What's your next move?" opens the Create sheet, which also offers Post a story.
    await page.locator(".nd-composer-box").click();
    const sheet = page.locator("dialog.nd-sheet[open]");
    await sheet.waitFor();
    check((await sheet.locator("a", { hasText: "Post a story" }).getAttribute("href")) === CREATE, `${where}: Create sheet Post a story link`);
    check(!errors.length, `${where}: page errors: ${errors.join(" | ")}`);
    await context.close();
  }
  // Nothing shared yet (or FLAME PH not reachable): a short note, never an error.
  const { page, context, errors } = await open(360, { stories: [] });
  check((await page.locator(".nd-story-empty").innerText()).includes("Be the first"), "empty: note shown");
  check(!errors.length, "empty: page errors");
  await context.close();
} finally {
  await browser.close();
  site.stop();
}
if (failures.length) { console.error(failures.join("\n")); process.exit(1); }
console.log("Stories checks passed: composer, Create story, shared stories and viewer at 320, 360, 412, 600, 820, 1024, 1440px.");
