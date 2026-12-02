import assert from "node:assert/strict";
import { createServer, request } from "node:http";
import { once } from "node:events";
import { chromium } from "playwright";
import { verifyMenuStabilityLegacyWorker } from "./menu-stability-cache-proof.mjs";

const origin = new URL(process.env.BASE_URL ?? "http://127.0.0.1:4173");
assert.equal(origin.protocol, "http:");
assert.ok(["localhost", "127.0.0.1"].includes(origin.hostname), "Offline probe requires a loopback fixture");
let originAvailable = true;
const gateway = createServer((incoming, outgoing) => {
  if (!originAvailable) return outgoing.destroy();
  const upstream = request(origin, { path: incoming.url, method: incoming.method }, response => {
    outgoing.writeHead(response.statusCode, response.headers);
    response.pipe(outgoing);
  });
  upstream.on("error", () => outgoing.destroy());
  upstream.end();
});

async function waitForServiceWorker(context, timeout = 30000) {
  const existing = context.serviceWorkers()[0];
  if (existing) return existing;
  return context.waitForEvent("serviceworker", { timeout });
}

async function waitForControlledPage(page, label, timeout = 15000) {
  await page.waitForFunction(
    () => Boolean(navigator.serviceWorker?.controller),
    undefined,
    { timeout }
  ).catch((error) => {
    throw new Error(`Timed out waiting for service-worker control during ${label}`, { cause: error });
  });
}

const browser = await chromium.launch({
  headless: true,
  ...(process.env.PLAYWRIGHT_EXECUTABLE_PATH
    ? { executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH }
    : {})
});
const context = await browser.newContext();
const page = await context.newPage();
const browserMessages = [];

page.on("console", (message) => browserMessages.push(`${message.type()}: ${message.text()}`));
page.on("pageerror", (error) => browserMessages.push(`pageerror: ${error.message}`));

try {
  await verifyMenuStabilityLegacyWorker(browser);
  gateway.listen(0, "127.0.0.1");
  await once(gateway, "listening");
  const baseUrl = `http://127.0.0.1:${gateway.address().port}`;
  await page.goto(`${baseUrl}/index.html`, { waitUntil: "domcontentloaded" });
  const legacyCacheIsolation = await page.evaluate(async () => {
    const cacheName = "robys-test-legacy-smart-choice-v40";
    const cache = await caches.open(cacheName);
    const smartChoiceRoot = new URL("smart-choice/", location.href);
    const legacyFiles = ["app.js", "cart.js", "experiments.js", "analytics.js", "decision-trace.js", "simulator.js"];
    const cacheNewFiles = legacyFiles.map((file) => file.replace(".js", "-v2.js"));
    const entryPathPairs = [
      ["bootstrap.js", "bootstrap-v2.js"],
      ["morning-entry.js", "morning-entry-v2.js"],
      ["styles.css", "styles-v2.css"],
      ["menu-security.css", "menu-security-v2.css"]
    ];
    await Promise.all(legacyFiles.map((file) => cache.put(
      new Request(new URL(`${file}?v=legacy`, smartChoiceRoot)),
      new Response(`legacy:${file}`, { headers: { "Content-Type": "text/javascript" } })
    )));
    await Promise.all(entryPathPairs.map(([legacyFile]) => cache.put(
      new Request(new URL(`${legacyFile}?v=legacy`, location.href)),
      new Response(`legacy:${legacyFile}`)
    )));
    const collisions = [];
    for (const file of cacheNewFiles) {
      const matched = await cache.match(new Request(new URL(`${file}?v=current`, smartChoiceRoot)), { ignoreSearch: true });
      if (matched) collisions.push(file);
    }
    for (const [, cacheNewFile] of entryPathPairs) {
      const matched = await cache.match(new Request(new URL(`${cacheNewFile}?v=current`, location.href)), { ignoreSearch: true });
      if (matched) collisions.push(cacheNewFile);
    }
    await caches.delete(cacheName);
    return collisions;
  });
  assert.deepEqual(legacyCacheIsolation, [], "Cache-new entry or Smart Choice paths collided with legacy ignoreSearch entries");
  assert.equal(
    await page.locator(".android-app-section, .mobile-install-section, a[download$='.apk'], link[rel='manifest']").count(),
    0,
    "The web-only homepage must not offer installation"
  );

  await page.locator("html[data-offline-ready='true']").waitFor({ state: "attached", timeout: 15000 });
  const worker = await waitForServiceWorker(context);
  assert.match(worker.url(), /\/sw\.js(?:\?|$)/, "Unexpected service worker script URL");
  await page.reload({ waitUntil: "domcontentloaded" });
  await waitForControlledPage(page, "home page reload");

  await page.goto(`${baseUrl}/menu.html?view=list`, { waitUntil: "domcontentloaded" });
  await page.locator("#menu-root > *").first().waitFor({ state: "visible", timeout: 15000 });
  await page.locator("html[data-offline-ready='true']").waitFor({ state: "attached", timeout: 15000 });
  await waitForControlledPage(page, "menu page bootstrap");

  const uncachedFamilyPhotos = await page.evaluate(async () => {
    const paths = ["milk-cookie", "simit-break", "milk-roll", "kids-box", "kids-box-kinder-v1"];
    const results = await Promise.all(paths.map(async (name) => {
      const path = `src/products/family-sets-v1/${name}.webp`;
      const response = await caches.match(new URL(path, location.href));
      return response?.ok ? null : path;
    }));
    return results.filter(Boolean);
  });
  assert.deepEqual(uncachedFamilyPhotos, [],
    "All family photos must be precached before the panel is first revealed");

  // A reachable missing URL must retain HTTP 404, not look like a disconnection.
  const onlineNotFound = await page.goto(`${baseUrl}/missing-online-check`, { waitUntil: "domcontentloaded" });
  assert.equal(onlineNotFound?.status(), 404, "An online missing route must remain HTTP 404");

  // Context emulation alone can leave requests from the worker online.
  originAvailable = false;
  await assert.rejects(fetch(`${baseUrl}/missing-offline-check`),
    "The fixture must disconnect before testing service-worker navigation");
  await context.setOffline(true);
  await page.goto(`${baseUrl}/index.html`, { waitUntil: "domcontentloaded" });
  await page.locator(".hero-actions a[href='menu.html']").waitFor({ state: "visible", timeout: 15000 });
  assert.equal(
    await page.locator(".android-app-section, .mobile-install-section, a[download$='.apk'], link[rel='manifest']").count(),
    0,
    "Cached homepage must not revive the install offer"
  );
  const offlineFallback = await page.goto(`${baseUrl}/missing-offline-check`, { waitUntil: "domcontentloaded" });
  const fallbackSnapshot = await page.evaluate(async () => ({
    hasWorker: Boolean(navigator.serviceWorker?.controller),
    offlineCached: Boolean(await caches.match(new URL("offline.html", navigator.serviceWorker?.controller?.scriptURL || location.href))),
    title: document.title,
    marker: document.querySelector(".offline-code")?.textContent ?? null,
    bodyStart: document.body?.innerText?.slice(0, 200) ?? ""
  }));
  console.log("[OFFLINE-FALLBACK]", JSON.stringify({ status: offlineFallback?.status(), ...fallbackSnapshot }));
  assert.equal(offlineFallback?.status(), 503, "An offline unknown route must return HTTP 503 instead of 404");
  await page.locator(".offline-code").waitFor({ state: "visible", timeout: 15000 });
  assert.match(await page.locator("h1").textContent(), /Bağlantı yok/i);

  await page.goto(`${baseUrl}/menu.html?view=list`, { waitUntil: "domcontentloaded" });
  await page.locator("#menu-root > *").first().waitFor({ state: "visible", timeout: 15000 });
  // This panel was never opened online: every new photo must already be in
  // the installed worker's cache, not merely left in the HTTP/runtime cache.
  assert.equal(await page.locator(".menu-family-card").count(), 0);
  await page.locator("#menu-family-trigger").click();
  await page.locator(".menu-family-coming-soon").waitFor({ state: "visible", timeout: 15000 });
  assert.equal(await page.locator(".menu-family-card").count(), 3);
  const familyImages = page.locator(".menu-family-photos img, .menu-family-box-image");
  assert.equal(await familyImages.count(), 4);
  for (const image of await familyImages.all()) {
    await image.scrollIntoViewIfNeeded();
    await image.evaluate(node => node.decode());
    assert.deepEqual(await image.evaluate(node => [node.naturalWidth, node.naturalHeight]), [900, 900],
      "First offline family reveal must load the complete set and Kids Box photos");
  }
  assert.equal(await page.locator(".menu-family-coming-soon button, .menu-family-coming-soon a").count(), 0,
    "Coming-soon packaging must remain non-orderable offline");
  await page.locator("#menu-search").fill("latte");
  assert.match(await page.locator("#menu-root").innerText(), /latte/i, "Offline menu search did not return latte items");
  assert.equal(await page.locator('link[rel="modulepreload"][href*="menu-feed.js"]').count(), 0,
    "Offline mode must not preload the alternate feed runtime");
  await page.locator('.menu-view-switch [data-menu-view="feed"]').click();
  await page.locator('html[data-menu-view-ready="true"]').waitFor({ state: "attached", timeout: 15000 });
  await page.locator('#feed[data-ready="true"] .feed-card').first().waitFor({ state: "visible", timeout: 15000 });
  assert.match(new URL(page.url()).pathname, /\/menu-feed\.html$/);
  assert.equal(await page.locator("#feed-search").inputValue(), "latte", "Offline feed keeps the current search context");

  // The wave has not been opened online. Its suggestions, full photograph and
  // shared-order update must all work from the installed offline cache.
  await page.locator("#taste-wave-open").click();
  await page.locator('#taste-wave-dialog[open] [data-wave-theme="morning"]').click();
  await page.locator("#taste-wave-image").evaluate(image => image.decode());
  await page.locator("#taste-wave-add").click();
  await page.waitForFunction(() => document.querySelector("#menu-cart-count").textContent === "1");
  await page.locator("#taste-wave-close").click();
  assert.equal(await page.locator("#feed-search").inputValue(), "latte", "The wave does not replace the guest's search");
  await page.waitForFunction(() => {
    const image = document.querySelector("#feed-cart-preview");
    return image && !image.hidden && image.complete && image.naturalWidth > 0;
  });

  // The grid document and stylesheet have never been opened online in this
  // context. Its first navigation must work entirely from the installed cache.
  await page.locator('.feed-view-switch [data-menu-view="grid"]').click();
  await page.locator('html[data-menu-view-ready="true"]').waitFor({ state: "attached", timeout: 15000 });
  await page.locator('#menu-root[data-ready="true"] .full-menu-item--product').first().waitFor({ state: "visible", timeout: 15000 });
  assert.match(new URL(page.url()).pathname, /\/menu-grid\.html$/);
  assert.equal(await page.locator("#menu-search").inputValue(), "latte", "Offline grid keeps the current search context");
  assert.equal(await page.locator("#menu-cart-count").textContent(), "1", "Wave selection survives the offline view switch");
  assert.equal(await page.locator("body").evaluate(node => node.classList.contains("menu-photo-grid")), true);
  assert.ok(await page.locator(".full-menu-list").first().evaluate(node => getComputedStyle(node).gridTemplateColumns.split(" ").length >= 2),
    "The uncached grid stylesheet must load from the installed worker");
  const gridPhoto = page.locator(".full-menu-item--product .full-menu-item-media img").first();
  await gridPhoto.scrollIntoViewIfNeeded();
  await page.waitForFunction(() => {
    const image = document.querySelector(".full-menu-item--product .full-menu-item-media img");
    return image?.complete && image.naturalWidth > 0;
  });
  await gridPhoto.evaluate(node => node.decode());

  await page.goto(`${baseUrl}/smart-choice/`, { waitUntil: "domcontentloaded" });
  await page.locator("#smart-choice-app[aria-busy='false']").waitFor({ state: "visible", timeout: 15000 });
  assert.match(await page.title(), /Roby's Smart Choice/, "Offline Smart Choice route returned the wrong page");

  const fatalMessages = browserMessages.filter((message) => /pageerror|TrustedScript|offline mode could not start/i.test(message));
  assert.deepEqual(fatalMessages, [], `Browser emitted fatal offline errors: ${JSON.stringify(fatalMessages)}`);
  console.log("✅ Offline browser gate passed: cached homepage, family reveal, menu search, feed/photo-grid navigation and Smart Choice remain usable without an install offer.");
} finally {
  await context.setOffline(false).catch(() => {});
  await context.close();
  await browser.close();
  if (gateway.listening) await new Promise(resolve => gateway.close(resolve));
}
