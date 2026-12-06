import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

export const HOME_STYLESHEET_FILE = "home-runtime.css";
// Keep these previously unconditional landing-page styles in their original cascade.
// The prepaint and above-entry base sheets retain their own tags and order.
export const HOME_STYLE_INPUTS = Object.freeze([
  "mobile.css",
  "conversion.css",
  "coffee-paths.css",
  "final-qa.css",
  "gallery-clean.css",
  "map-live.css",
  "menu-preview.css",
  "featured-strip.css",
  "featured-gallery.css",
  "social-offer.css",
  "community-reel.css",
  "brand-photo-logo.css",
  "choice-help.css",
  "seasonal.css"
]);

export function compileHomeStylesBundle(root = process.cwd()) {
  const sources = HOME_STYLE_INPUTS.flatMap((source, i) => {
    const bytes = readFileSync(resolve(root, source));
    assert(!/(?:^|[\r\n])\s*@(charset|import)\b/i.test(bytes.toString()),
      `${source}: a sheet with its own charset or imports needs independent delivery`);
    return i ? [Buffer.from("\n"), bytes] : [bytes];
  });
  return Buffer.concat(sources);
}

export function verifyHomeStylesBundle(root = process.cwd()) {
  const bytes = readFileSync(resolve(root, HOME_STYLESHEET_FILE));
  assert.deepEqual(bytes, compileHomeStylesBundle(root), "Home CSS bundle must retain all authored bytes and their order");
  const revision = createHash("sha256").update(bytes).digest("hex").slice(0, 12);
  const href = `${HOME_STYLESHEET_FILE}?v=${revision}`;
  const html = readFileSync(resolve(root, "index.html"), "utf8");
  const hrefs = [...html.matchAll(/<link rel="stylesheet" href="([^"]+)"/g)].map(([, value]) => value);
  assert.equal(hrefs.length, 3, "The landing page must load only its original two leading sheets and the bundle");
  assert.match(hrefs[0], /^combo-entry\.css\?v=[a-f0-9]{12}$/);
  assert.match(hrefs[1], /^styles-v2\.css\?v=[a-f0-9]{12}$/);
  assert.equal(hrefs[2], href);
  const sw = readFileSync(resolve(root, "sw-core-v64.js"), "utf8");
  assert(sw.includes(`"./${href}"`) && sw.includes(`url.pathname.endsWith("/${HOME_STYLESHEET_FILE}")`),
    "Home CSS bundle must be precached and matched at its exact revision");
  return { href, bytes };
}
