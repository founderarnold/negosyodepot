// Every hash route the app declares: named routes, fulfillment pages and example opportunity pages.
import { readFileSync } from "node:fs";

export function routeInventory(publicDir = "public") {
  const source = readFileSync(`${publicDir}/app-fulfillment.js`, "utf8");
  const named = Object.keys(JSON.parse(source.match(/const routeNames=(\{.*?\});/s)[1]));
  const fulfillment = [...source.match(/const fulfillmentPageData=\{([\s\S]*?)\n\};/)[1].matchAll(/"(\/fulfillment\/[^"]+)":/g)].map((m) => m[1]);
  const opportunities = [...source.matchAll(/\{id:"([^"]+)",name:/g)].map((m) => `/opportunity/${m[1]}`);
  return [...new Set([...named, ...fulfillment, ...opportunities])];
}
