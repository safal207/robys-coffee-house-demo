import assert from "node:assert/strict";
import { createServer } from "node:https";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync, createReadStream } from "node:fs";
import { extname, join, resolve, sep } from "node:path";
import { tmpdir } from "node:os";
import { execFileSync } from "node:child_process";
import { chromium, firefox, webkit } from "playwright";
import { PNG } from "pngjs";
import jsQR from "jsqr";

// Serve the emitted release files as bytes. This test deliberately does not
// compile, replace, or import any production ordering implementation.
const repo = resolve(new URL("..", import.meta.url).pathname);
process.chdir(repo);
const output = resolve(process.env.ROBYS_BUILT_QA_DIR ?? ".artifacts/order-release-built");
mkdirSync(output, { recursive: true });
const certificate = mkdtempSync(join(tmpdir(), "robys-built-release-"));
execFileSync("openssl", ["req", "-x509", "-nodes", "-newkey", "rsa:2048", "-days", "1", "-keyout", join(certificate, "key.pem"),
  "-out", join(certificate, "cert.pem"), "-subj", "/CN=localhost"], { stdio: "ignore" });
const assets = ["menu.html", "menu-app.js", "menu-order-ui.js", "menu-family-ui.js", "menu-pairing.js", "menu-catalog.js",
  "menu-premium.css", "menu-family.css", "menu-runtime.css", "scripts/menu-styles-bundle.mjs", "order-checkout.js", "order-checkout.css", "order-storage.js", "cashier.html", "cashier.js",
  "src/order-draft.js", "src/menu-order-ui.js", "src/menu-app.js", "src/menu-promo-pair.js", "src/order-checkout.js",
  "src/order-storage.js", "src/order-storage-notice.js",
  "src/products/family-sets-v1/milk-cookie.webp", "src/products/family-sets-v1/simit-break.webp", "src/products/family-sets-v1/milk-roll.webp",
  "src/products/family-sets-v1/kids-box.webp",
  "integrity-manifest.json", "package-lock.json", "scripts/test-order-release-built-browser.mjs"];
const hashes = () => Object.fromEntries(assets.map(file => [file, createHash("sha256").update(readFileSync(file)).digest("hex")]));
const mime = { ".html": "text/html", ".js": "application/javascript", ".css": "text/css", ".json": "application/json",
  ".svg": "image/svg+xml", ".webp": "image/webp", ".png": "image/png", ".jpg": "image/jpeg", ".woff2": "font/woff2" };
const requests = new Map();
const server = createServer({ key: readFileSync(join(certificate, "key.pem")), cert: readFileSync(join(certificate, "cert.pem")) }, (request, response) => {
  try {
    const pathname = new URL(request.url, "https://127.0.0.1").pathname;
    const file = resolve(repo, "." + decodeURIComponent(pathname));
    if (!file.startsWith(repo + sep) || !existsSync(file) || !statSync(file).isFile()) { response.writeHead(404).end(); return; }
    requests.set(pathname, (requests.get(pathname) ?? 0) + 1);
    response.writeHead(200, { "content-type": mime[extname(file)] ?? "application/octet-stream", "cache-control": "no-store" });
    createReadStream(file).pipe(response);
  } catch { response.writeHead(400).end(); }
});
await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
const origin = `https://127.0.0.1:${server.address().port}`;
const storageKey = "robys-menu-order.v2";
const canonicalKey = "robys-menu-order.v1";
const report = {
  startedAt: new Date().toISOString(), head: execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(),
  dirtyFilesAtStart: execFileSync("git", ["status", "--short"], { encoding: "utf8" }).trim().split("\n").filter(Boolean),
  mode: "Actual emitted runtime served unchanged over local HTTPS; production CSP enforced; fresh browser engine contexts, not physical phones",
  environment: { firefoxContentSandbox: process.env.MOZ_DISABLE_CONTENT_SANDBOX ?? "default", localSelfSignedCertificate: true,
    bypassCSP: false, serviceWorkers: "blocked", externalRequests: "blocked" },
  assetHashesStart: hashes(), browsers: {}, cases: []
};
const persist = () => writeFileSync(join(output, "report.json"), JSON.stringify(report, null, 2) + "\n");
const stored = page => page.evaluate(key => JSON.parse(localStorage.getItem(key)), storageKey);
const expectedFamily = [{ id: "brew-hot:milk", quantity: 1 }, { id: "food:sesame-simit", quantity: 1 }];
const names = {
  tr: { milk: "Süt", simit: "Susamlı Simit", lime: "Cool Lime", macaron: "Makaron" },
  en: { milk: "Milk", simit: "Sesame Simit", lime: "Cool Lime", macaron: "Macaron" },
  ru: { milk: "Молоко", simit: "Симит с кунжутом", lime: "Cool Lime", macaron: "Макарон" }
};
const sortLines = lines => [...lines].sort((a, b) => a.id.localeCompare(b.id, "en"));

async function contextFor(browser, width) {
  const context = await browser.newContext({ viewport: { width, height: width <= 320 ? 667 : width <= 390 ? 844 : 1000 },
    hasTouch: width <= 390, reducedMotion: "reduce", serviceWorkers: "block", ignoreHTTPSErrors: true });
  await context.route("**/*", route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort("blockedbyclient"));
  return context;
}

async function openMenu(page, language) {
  page.setDefaultTimeout(12000);
  await page.addInitScript(language => {
    localStorage.setItem("robys-language", language);
    window.__builtPointerEvents = [];
    const remember = fact => {
      window.__builtPointerEvents.push({ at: performance.now(), ...fact });
      if (window.__builtPointerEvents.length > 100) window.__builtPointerEvents.shift();
    };
    for (const type of ["pointerdown", "pointerup", "mousedown", "mouseup", "click"]) document.addEventListener(type, event => {
      const button = event.target?.closest?.("button");
      remember({ type, trusted: event.isTrusted, targetId: event.target?.id, targetTag: event.target?.tagName,
        buttonId: button?.id, buttonClass: button?.className, disabled: button?.disabled,
        text: button?.textContent?.slice(0, 100), x: event.clientX, y: event.clientY, focused: document.hasFocus() });
    }, true);
    document.addEventListener("DOMContentLoaded", () => {
      const button = document.querySelector("#menu-add-to-cart");
      if (!button) return;
      new MutationObserver(() => remember({ type: "add-button-change", disabled: button.disabled, text: button.textContent,
        rect: button.getBoundingClientRect().toJSON(), focused: document.hasFocus() }))
        .observe(button, { attributes: true, childList: true, subtree: true, characterData: true });
    }, { once: true });
  }, language);
  await page.goto(`${origin}/menu.html?entry=off`, { waitUntil: "domcontentloaded" });
  await page.locator('#menu-root[data-ready="true"]').waitFor();
  assert.equal(await page.locator("html").getAttribute("lang"), language);
  assert.equal(await page.locator('meta[http-equiv="Content-Security-Policy"]').count(), 1, "Production CSP remains present");
}

async function waitLines(page, expected) {
  await page.waitForFunction(({ key, expected }) => {
    try { return JSON.stringify(JSON.parse(localStorage.getItem(key)).lines) === JSON.stringify(expected); } catch { return false; }
  }, { key: storageKey, expected: sortLines(expected) });
  assert.deepEqual((await stored(page)).lines, sortLines(expected));
}

async function readCanonical(page) {
  // Read the documented persistence schema independently of the app's reader.
  // No fixture seeds or resets bypass the user's native mutation handlers.
  return page.evaluate(key => new Promise((resolve, reject) => {
    const opening = indexedDB.open("robys-order-transactions.v1", 1);
    opening.onupgradeneeded = () => { opening.transaction.abort(); reject(new Error("Canonical order database was not created")); };
    opening.onerror = () => reject(opening.error);
    opening.onsuccess = () => {
      const database = opening.result;
      try {
        const transaction = database.transaction("shared-order", "readonly");
        const request = transaction.objectStore("shared-order").get(key);
        let value;
        request.onsuccess = () => { value = request.result; };
        transaction.oncomplete = () => { database.close(); resolve(value); };
        transaction.onabort = () => { database.close(); reject(transaction.error ?? new Error("Canonical read aborted")); };
        transaction.onerror = () => { database.close(); reject(transaction.error); };
      } catch (error) { database.close(); reject(error); }
    };
  }), canonicalKey);
}

async function verifyCanonical(page, expected) {
  const record = await readCanonical(page);
  assert.equal(record?.version, 1);
  assert.ok(Number.isSafeInteger(record.revision) && record.revision > 0);
  assert.deepEqual(record.draft.lines, sortLines(expected), "The canonical IDB record preserves the exact intended composition");
  return record.revision;
}

async function pageDiagnostic(page) {
  const ui = await page.evaluate(key => {
    const button = document.querySelector("#menu-add-to-cart"), rectangle = button?.getBoundingClientRect();
    const center = rectangle ? { x: rectangle.x + rectangle.width / 2, y: rectangle.y + rectangle.height / 2 } : null;
    const hit = center ? document.elementFromPoint(center.x, center.y) : null;
    return { url: location.href, focused: document.hasFocus(), visibility: document.visibilityState,
      activeElement: { id: document.activeElement?.id, tag: document.activeElement?.tagName },
      productOpen: document.querySelector("#menu-product-dialog")?.hasAttribute("open"),
      cartOpen: document.querySelector("#menu-cart-dialog")?.hasAttribute("open"),
      cartCount: document.querySelector("#menu-cart-count")?.textContent,
      add: button ? { disabled: button.disabled, ariaBusy: button.getAttribute("aria-busy"), text: button.textContent,
        rect: rectangle.toJSON(), centerHit: { id: hit?.id, tag: hit?.tagName, text: hit?.textContent?.slice(0, 100) } } : null,
      alerts: [...document.querySelectorAll('[role="alert"]')].map(node => ({ text: node.textContent,
        hidden: node.hidden, visible: node.getClientRects().length > 0 })),
      localProjection: localStorage.getItem(key), pointerEvents: window.__builtPointerEvents ?? [] };
  }, storageKey).catch(error => ({ error: String(error) }));
  return { ...ui, canonical: await readCanonical(page).catch(error => ({ error: String(error) })) };
}

async function clearCart(page) {
  await page.locator("#menu-cart-dialog[open]").waitFor();
  let removals = 0;
  while (await page.locator(".menu-cart-remove").count()) {
    const before = (await stored(page)).groups.length;
    await page.locator(".menu-cart-remove").first().click();
    await page.waitForFunction(({ key, before }) => JSON.parse(localStorage.getItem(key)).groups.length < before, { key: storageKey, before });
    await page.waitForFunction(before => document.querySelectorAll(".menu-cart-line").length < before, before);
    assert(++removals < 20, "Bounded cart cleanup");
  }
  await waitLines(page, []);
  await verifyCanonical(page, []);
  assert.equal(await page.locator("#menu-cart-count").textContent(), "0");
  assert.equal(await page.locator("#menu-checkout-trigger").isEnabled(), false, "Empty orders cannot proceed");
  assert.equal(await page.locator("#menu-cart-next-step").isVisible(), false, "Empty orders do not claim to be ready");
  assert.equal(await page.locator(".menu-cart-bump").isVisible(), false, "Empty orders have no extra");
  await page.locator('[data-menu-dialog-close="cart"]').first().click();
  await page.locator("#menu-cart-dialog[open]").waitFor({ state: "hidden" });
}

async function verifyTurkishCounter(page, expectedTotal, id, expectedCashierNames) {
  assert.equal((await page.locator("#menu-cart-dialog-total").textContent()).trim(), `${expectedTotal} ₺`);
  assert.ok((await page.locator("#menu-checkout-trigger").innerText()).includes(`${expectedTotal} ₺`));
  await page.locator("#menu-checkout-trigger").click();
  const ticket = page.locator(".order-checkout-dialog[open]");
  await ticket.locator(".order-ticket-number").waitFor();
  assert.equal(await ticket.locator(".order-ticket-content").getAttribute("lang"), "tr");
  assert.equal((await ticket.locator(".order-counter-summary .order-ticket-total strong").textContent()).trim(), `${expectedTotal} ₺`);
  const labels = await ticket.locator(".order-counter-card .order-ticket-item-name").allTextContents();
  assert.equal(labels.length, expectedCashierNames.length);
  for (const name of expectedCashierNames) assert.ok(labels.some(label => label.includes(name)),
    `Turkish counter display includes ${name}; actual labels: ${labels.join(", ")}`);
  assert.equal(await ticket.locator(".order-ticket-qr, a[href*=cashier]").count(), 0, "Unapproved QR and cashier transfer link are absent");
  assert.equal(await ticket.locator(".order-counter-card button").count(), 0, "Counter items are not a swipe or tap gallery");
  assert.equal(await ticket.locator(".order-counter-summary .order-checkout-close").getAttribute("aria-label"), "Kapat");
  const counterGeometry = await ticket.evaluate(dialog => {
    const body = dialog.querySelector(".order-counter-body");
    const header = dialog.querySelector(".order-counter-summary");
    const top = header.getBoundingClientRect().top;
    body.scrollTop = body.scrollHeight;
    const close = header.querySelector(".order-checkout-close").getBoundingClientRect();
    const result = {
      stable: top === header.getBoundingClientRect().top,
      width: body.clientWidth, scroll: body.scrollWidth,
      closeVisible: close.width >= 44 && close.height >= 44 && close.top >= 0 && close.bottom <= innerHeight,
    };
    body.scrollTop = 0;
    return result;
  });
  assert.equal(counterGeometry.stable, true, "Cashier header does not scroll away");
  assert.equal(counterGeometry.closeVisible, true, "Close remains visible within the viewport");
  assert.ok(counterGeometry.scroll <= counterGeometry.width + 1, "Counter details fit without horizontal scrolling");
  await ticket.screenshot({ path: join(output, `${id}-counter.png`) });
  await ticket.locator(".order-checkout-close").click();
  await ticket.waitFor({ state: "detached" });
  return { total: expectedTotal, counterLanguage: "tr", counterLines: labels, qrAbsent: true };
}

async function verifyExplicitLegacyQr(page, context, language, expectedTotal, expectedNames, id, expectedCashierNames) {
  // Not reachable from the default guest UI. Use the same emitted checkout with
  // explicit legacy opt-in to keep decoding and compatibility coverage.
  await page.evaluate(async opts => {
    const { openOrderCheckout } = await import("/order-checkout.js");
    await openOrderCheckout({ draft: JSON.parse(localStorage.getItem(opts.key)), language: opts.language, qrEnabled: true });
  }, { key: storageKey, language });
  const checkout = page.locator(".order-checkout-dialog[open]");
  await checkout.waitFor();
  assert.equal((await checkout.locator(".order-ticket-total strong").textContent()).trim(), `${expectedTotal} ₺`);
  const guestLines = await checkout.locator(".order-ticket-item-name").allTextContents();
  assert.equal(guestLines.length, expectedNames.length);
  for (const name of expectedNames) assert.ok(guestLines.some(line => line.includes(name)),
    `Guest checkout in ${language} includes ${name}`);
  const bytes = await checkout.locator(".order-ticket-qr").screenshot({ path: join(output, `${id}-qr.png`) });
  const png = PNG.sync.read(bytes);
  const decoded = jsQR(new Uint8ClampedArray(png.data), png.width, png.height, { inversionAttempts: "attemptBoth" });
  assert.ok(decoded?.data, "The actual rendered QR pixels decode");
  const link = await checkout.locator(".order-checkout-actions a").getAttribute("href");
  assert.equal(decoded.data, link, "Rendered QR and visible cashier link carry the same URL");
  assert.equal(new URL(decoded.data).origin, origin);
  assert.equal(new URL(decoded.data).pathname, "/cashier.html");
  const cashier = await context.newPage();
  cashier.setDefaultTimeout(12000);
  try {
    await cashier.goto(decoded.data, { waitUntil: "domcontentloaded" });
    await cashier.locator("#cashier-ticket .order-ticket-line").first().waitFor();
    // UI locale follows the QR initially and remains explicitly selectable.
    await cashier.locator(".cashier-turkish-note").waitFor();
    const itemNames = cashier.locator(".order-ticket-item-name");
    async function assertCashierLocale(locale) {
      await cashier.waitForFunction(lang => document.documentElement.lang === lang
        && document.querySelector(`[data-cashier-language="${lang}"]`)?.getAttribute("aria-pressed") === "true", locale);
      await cashier.waitForFunction(names => {
        const labels = Array.from(document.querySelectorAll(".order-ticket-item-name"));
        return labels.length === names.length && labels.every(label => label.closest("#cashier-ticket")?.lang === "tr" || label.lang === "tr")
          && names.every(name => labels.some(label => label.textContent.includes(name)));
      }, expectedCashierNames);
      assert.equal((await cashier.locator(".order-ticket-total strong").textContent()).trim(), `${expectedTotal} ₺`);
      assert.equal(await cashier.locator(".order-ticket-error").count(), 0);
    }
    await assertCashierLocale(language);
    for (const locale of ["ru", "en", "tr", language]) {
      await cashier.locator(`[data-cashier-language="${locale}"]`).click();
      await assertCashierLocale(locale);
    }
    const lines = await itemNames.allTextContents();
    await cashier.screenshot({ path: join(output, `${id}-cashier.png`) });
    await checkout.screenshot({ path: join(output, `${id}-checkout.png`) });
    return { total: expectedTotal, decodedQrMatchesCashierLink: true, guestLanguage: language,
      guestLines, cashierLanguage: language, cashierLines: lines };
  } finally {
    await cashier.close();
    await checkout.locator(".order-checkout-close").click();
    await checkout.waitFor({ state: "detached" });
  }
}

async function runCase(id, context, callback) {
  const errors = [];
  const handlers = new Map();
  const attach = page => {
    const handler = error => errors.push(error.message);
    handlers.set(page, handler); page.on("pageerror", handler);
  };
  context.pages().forEach(attach); context.on("page", attach);
  try {
    const facts = await callback();
    assert.deepEqual(errors, [], "No uncaught browser errors");
    report.cases.push({ id, status: "PASS", facts }); console.log(`PASS ${id}`);
    return true;
  } catch (error) {
    const diagnostics = await Promise.all(context.pages().map(pageDiagnostic));
    for (const [index, page] of context.pages().entries()) await page.screenshot({ path: join(output, `${id}-failure-${index}.png`) }).catch(() => {});
    report.cases.push({ id, status: "FAIL", error: error.stack, uncaughtErrors: errors, diagnostics }); console.error(`FAIL ${id}: ${error.stack}`);
    return false;
  } finally {
    context.off("page", attach);
    for (const [page, handler] of handlers) page.off("pageerror", handler);
    persist();
  }
}

const selected = (process.env.ROBYS_RELEASE_BUILT_BROWSERS ?? process.env.ROBYS_BUILT_BROWSERS ?? "chromium,firefox,webkit").split(",");
const widths = (process.env.ROBYS_BUILT_WIDTHS ?? "390,1440").split(",").map(Number);
const languages = (process.env.ROBYS_BUILT_LANGUAGES ?? "tr,en,ru").split(",");
const collisionCount = Number(process.env.ROBYS_BUILT_COLLISIONS ?? 10);
assert.ok(selected.length > 0 && selected.every(name => ["chromium", "firefox", "webkit"].includes(name)), "Known browser engines required");
assert.ok(widths.length > 0 && widths.every(width => Number.isSafeInteger(width) && width >= 320), "Valid viewport widths required");
assert.ok(languages.length > 0 && languages.every(language => Object.hasOwn(names, language)), "Known languages required");
assert.ok(Number.isSafeInteger(collisionCount) && collisionCount >= 0, "A nonnegative integer collision count is required");
try {
  for (const [engine, type] of Object.entries({ chromium, firefox, webkit }).filter(([name]) => selected.includes(name))) {
    const browser = await type.launch({ headless: true, timeout: 30000 });
    report.browsers[engine] = browser.version();
    try {
      for (const width of widths) for (const language of languages) {
        const context = await contextFor(browser, width);
        try {
          await runCase(`${engine}-${language}-${width}-family`, context, async () => {
            const page = await context.newPage(); await openMenu(page, language);
            await page.locator("#menu-family-trigger").click();
            await page.locator('[data-family-recipe="simit-break"] button').click();
            const preview = page.locator(".menu-family-dialog[open]");
            assert.match(await preview.locator(".menu-family-total").textContent(), /195 ₺/);
            await preview.locator('input[value="desserts:cookie"]').uncheck();
            assert.match(await preview.locator(".menu-family-total").textContent(), /95 ₺/);
            assert.equal(await page.locator("#menu-cart-count").textContent(), "0", "Preview changes do not add items");
            await preview.locator(".menu-family-add").click();
            await page.locator("#menu-cart-dialog[open]").waitFor(); await waitLines(page, expectedFamily);
            assert.equal(await page.locator(".menu-cart-bump").isVisible(), false, "Unrelated orders have no offer");
            const canonicalRevision = await verifyCanonical(page, expectedFamily);
            const counter = await verifyTurkishCounter(page, 95, `${engine}-${language}-${width}-family`, [names.tr.milk, names.tr.simit]);
            const legacy = await verifyExplicitLegacyQr(page, context, language, 95, [names[language].milk, names[language].simit],
              `${engine}-${language}-${width}-opt-in`, [names.tr.milk, names.tr.simit]);
            await clearCart(page); await page.close();
            return { width, language, removedCookie: true, exactLines: expectedFamily, canonicalRevision, clearedAfterCheckout: true, counter, legacy };
          });
          await runCase(`${engine}-${language}-${width}-cart-ready`, context, async () => {
            const page = await context.newPage(); await openMenu(page, language);
            await page.locator('[data-product-id="hot-coffee:caffe-latte"] .full-menu-item-media').click();
            await page.locator("#menu-product-dialog[open]").waitFor();
            await page.locator('#menu-pairing-picker[data-ready="true"]').waitFor();
            await page.locator("#menu-add-to-cart").click();
            await page.locator("#menu-cart-dialog[open]").waitFor();
            await waitLines(page, [{ id: "hot-coffee:caffe-latte", quantity: 1 }]);
            const offer = page.locator(".menu-cart-bump:not([hidden])");
            assert.equal(await offer.isVisible(), false, "Do not repeat the optional dessert after the guest chose a single coffee");
            await page.reload({ waitUntil: "domcontentloaded" });
            await page.locator("#menu-cart-trigger").click();
            await offer.waitFor();
            assert.equal(await offer.getAttribute("data-product-id"), "desserts:macaron");
            assert.match(await offer.innerText(), /210 ₺/, "The optional extra shows the complete resulting total");
            assert.match(await offer.locator("button").innerText(), /\+30 ₺/, "The extra price is explicit");
            await page.waitForFunction(() => {
              const image = document.querySelector(".menu-cart-bump:not([hidden]) img");
              return image?.complete && image.naturalWidth > 0;
            });
            assert.equal(await offer.evaluate(card => card.closest("#menu-cart-lines") !== null), true,
              "The optional extra scrolls with the items, preserving space for the primary action");
            const geometry = await page.locator("#menu-cart-dialog").evaluate(dialog => ({ width: dialog.clientWidth, scroll: dialog.scrollWidth }));
            assert.ok(geometry.scroll <= geometry.width + 1, "The full order reflows without horizontal clipping");
            const checkout = page.locator("#menu-checkout-trigger");
            assert.match(await checkout.innerText(), /180 ₺/);
            assert.equal(await checkout.isEnabled(), true, "The extra never blocks the next step");
            await checkout.scrollIntoViewIfNeeded();
            const action = await checkout.boundingBox();
            assert.ok(action.y >= 0 && action.y + action.height <= (await page.viewportSize()).height + 1, "The next-step action is reachable");
            await page.locator("#menu-cart-dialog").screenshot({ path: join(output, `${engine}-${language}-${width}-cart-ready.png`) });
            await offer.locator("button").click();
            await page.waitForFunction(() => document.querySelector("#menu-cart-dialog-total")?.textContent.trim() === "210 ₺");
            assert.equal(await page.locator(".menu-cart-bump").isVisible(), false, "A drink and dessert need no further extra");
            assert.equal(await checkout.evaluate(button => button === document.activeElement), true, "Adding an extra returns focus to the next step");
            await page.locator(".menu-cart-line").first().locator(".menu-cart-step").last().click();
            await page.waitForFunction(() => document.querySelector("#menu-cart-dialog-total")?.textContent.trim() === "390 ₺");
            const counter = await verifyTurkishCounter(page, 390, `${engine}-${language}-${width}-ready`, ["Caffè Latte", names.tr.macaron]);
            await clearCart(page);
            await page.locator('[data-product-id="desserts:cookie"] .full-menu-item-media').click();
            await page.locator("#menu-product-dialog[open]").waitFor();
            await page.locator("#menu-add-to-cart").click();
            await page.locator("#menu-cart-dialog[open]").waitFor();
            await offer.waitFor();
            assert.equal(await offer.getAttribute("data-product-id"), "brew-hot:black-tea", "A dessert can be completed with tea");
            assert.match(await offer.innerText(), /150 ₺/);
            await offer.locator("button").click();
            await waitLines(page, [{ id: "desserts:cookie", quantity: 1 }, { id: "brew-hot:black-tea", quantity: 1 }]);
            assert.match(await checkout.innerText(), /150 ₺/);
            assert.equal(await page.locator(".menu-cart-bump").isVisible(), false);
            await clearCart(page); await page.close();
            return { width, language, oneOptionalPhotoExtra: true, emptyStateChecked: true, geometry, coffeeAndDessert: counter,
              dessertAndTeaTotal: 150, liveActionTotals: [180, 210, 390, 150] };
          });
          await runCase(`${engine}-${language}-${width}-promo`, context, async () => {
            const page = await context.newPage(); await openMenu(page, language);
            await page.locator('[data-product-id="pairing-offers:cool-lime-macaron-pairing"] .full-menu-item-media').click();
            await page.locator(".pairing-discovery-choose").click();
            await page.locator('#menu-pairing-picker[data-ready="true"]').waitFor();
            assert.equal(await page.locator('input[name="menu-dessert"][value="desserts:macaron"]').isChecked(), true);
            await page.locator("#menu-add-to-cart").click();
            await page.locator("#menu-cart-dialog[open]").waitFor();
            const drink = [{ id: "refreshers:cool-lime", quantity: 1 }];
            const paired = [...drink, { id: "desserts:macaron", quantity: 1 }];
            await waitLines(page, paired);
            assert.equal((await page.locator("#menu-cart-dialog-total").textContent()).trim(), "220 ₺");
            const offer = page.locator(".menu-cart-bump");
            assert.equal(await offer.isVisible(), false, "The existing paired macaron suppresses the offer");
            await page.locator(".menu-cart-edit").click();
            await page.locator('#menu-product-dialog[open] #menu-pairing-picker[data-ready="true"]').waitFor();
            await page.locator('input[name="menu-dessert"][value=""]').locator("..").click();
            await page.locator("#menu-add-to-cart").click();
            await page.locator("#menu-cart-dialog[open]").waitFor();
            await waitLines(page, drink);
            const canonicalRevision = await verifyCanonical(page, drink);
            assert.equal(await offer.isVisible(), false, "Removing the paired dessert does not re-offer it immediately");
            const counter = await verifyTurkishCounter(page, 190, `${engine}-${language}-${width}-promo`, [names.tr.lime]);
            await page.reload({ waitUntil: "domcontentloaded" });
            await page.locator("#menu-cart-trigger").click();
            await offer.waitFor();
            const feed = await context.newPage();
            await feed.goto(`${origin}/menu-feed.html?view=feed&lang=${language}`, { waitUntil: "domcontentloaded" });
            await feed.locator("#menu-cart-trigger").click();
            const feedOffer = feed.locator(".menu-cart-bump");
            const feedAdd = feedOffer.getByRole("button", { name: /30 ₺/ });
            await feedAdd.waitFor();
            assert.equal(await feedOffer.evaluate(card => card.scrollWidth <= card.clientWidth), true, "The add-on fits the cart width");
            await feed.locator("#menu-cart-dialog").screenshot({ path: join(output, `${engine}-${language}-${width}-cart-bump.png`) });
            await feedAdd.click();
            await feedOffer.waitFor({ state: "hidden" });
            await offer.waitFor({ state: "hidden" });
            assert.equal(await feed.locator("#menu-checkout-trigger").evaluate(button => button === document.activeElement), true);
            await feed.reload({ waitUntil: "domcontentloaded" });
            await feed.locator("#menu-cart-trigger").click();
            await feed.locator("#menu-cart-dialog[open]").waitFor();
            await verifyCanonical(feed, paired);
            const bumpCounter = await verifyTurkishCounter(feed, 220, `${engine}-${language}-${width}-bump`, [names.tr.lime, names.tr.macaron]);
            await feed.getByRole("article", { name: names[language].macaron, exact: true }).locator(".menu-cart-remove").click();
            await feedAdd.waitFor();
            await waitLines(feed, drink);
            await offer.waitFor();
            // Two open views may both attempt the same add before the peer update arrives.
            await Promise.all([offer, feedOffer].map(card => card.locator("button").evaluate(button => {
              button.click();
              button.click();
            })));
            await feedOffer.waitFor({ state: "hidden" });
            await offer.waitFor({ state: "hidden" });
            await verifyCanonical(feed, paired);
            await feed.close();
            await clearCart(page); await page.close();
            return { width, language, removedMacaron: true, retainedDrinkQuantity: 1, canonicalRevision, counter,
              cartBump: { feedAndList: true, duplicateSuppressed: true, concurrentAdd: true, ...bumpCounter } };
          });
        } finally { await context.close(); }
      }
      {
        const context = await contextFor(browser, 390);
        try {
          await runCase(`${engine}-held-add-during-peer-refresh`, context, async () => {
            const left = await context.newPage(), right = await context.newPage();
            await Promise.all([openMenu(left, "ru"), openMenu(right, "ru")]);
            await Promise.all([left, right].map(async page => {
              await page.locator('[data-product-id="hot-coffee:espresso"] .full-menu-item-media').click();
              await page.locator('#menu-pairing-picker[data-ready="true"]').waitFor();
              await page.locator('input[name="menu-dessert"][value=""]').locator("..").click();
            }));
            const rectangle = await right.locator("#menu-add-to-cart").boundingBox();
            assert.ok(rectangle);
            await right.mouse.move(rectangle.x + rectangle.width / 2, rectangle.y + rectangle.height / 2);
            await right.mouse.down();
            // Model a pending background-tab commit without a second physical
            // mouse interfering with the press that is being tested.
            await left.locator("#menu-add-to-cart").evaluate(button => button.click());
            await left.locator("#menu-cart-dialog[open]").waitFor();
            await right.waitForFunction(() => document.querySelector("#menu-cart-count").textContent === "1"
              && document.querySelector("#menu-add-to-cart").textContent.includes("Добавить ещё"));
            assert.equal(await right.locator("#menu-add-to-cart").isDisabled(), false);
            await right.mouse.up();
            await right.locator("#menu-cart-dialog[open]").waitFor();
            const trustedClicks = await right.evaluate(() => window.__builtPointerEvents
              .filter(event => event.type === "click" && event.buttonId === "menu-add-to-cart" && event.trusted).length);
            assert.equal(trustedClicks, 1, "A peer refresh preserves the trusted Add activation already in progress");
            const expected = [{ id: "hot-coffee:espresso", quantity: 2 }];
            await waitLines(right, expected);
            const canonicalRevision = await verifyCanonical(right, expected);
            await clearCart(right);
            return { trustedHeldClick: true, peerActivation: "Existing DOM Add button.click handler (programmatic background-tab control)",
              bothPreserved: true, expectedLines: expected, canonicalRevision };
          });
        } finally { await context.close(); }
      }
      if (collisionCount > 0) {
        const context = await contextFor(browser, 390);
        try {
          const left = await context.newPage(), right = await context.newPage();
          await Promise.all([openMenu(left, "ru"), openMenu(right, "ru")]);
          for (let index = 0; index < collisionCount; index++) {
            const passed = await runCase(`${engine}-native-two-tab-add-${index}`, context, async () => {
            await Promise.all([left, right].map(page => page.evaluate(() => { window.__builtPointerEvents = []; })));
            const same = index % 2 === 0;
            const ids = ["hot-coffee:espresso", same ? "hot-coffee:espresso" : "hot-coffee:americano"];
            await Promise.all([left, right].map(async (page, side) => {
              if (await page.locator("#menu-cart-dialog[open]").count()) await page.locator('[data-menu-dialog-close="cart"]').first().click();
              await page.locator(`[data-product-id="${ids[side]}"] .full-menu-item-media`).click();
              await page.locator('#menu-pairing-picker[data-ready="true"]').waitFor();
              await page.locator('input[name="menu-dessert"][value=""]').locator("..").click();
            }));
            await Promise.all([left, right].map(page => page.locator("#menu-add-to-cart").click()));
            await Promise.all([left, right].map(page => page.locator("#menu-cart-dialog[open]").waitFor()));
            const acceptedClicks = await Promise.all([left, right].map(page => page.evaluate(() => window.__builtPointerEvents
              .filter(event => event.type === "click" && event.buttonId === "menu-add-to-cart" && event.trusted).length)));
            assert.deepEqual(acceptedClicks, [1, 1], "Each browser page received exactly one trusted native Add click");
            const expected = same ? [{ id: ids[0], quantity: 2 }] : ids.map(id => ({ id, quantity: 1 }));
            const canonicalRevision = await verifyCanonical(left, expected);
            await Promise.all([left, right].map(page => page.waitForFunction(() => document.querySelector("#menu-cart-count").textContent === "2")));
            // A third page must recover the persisted order through the actual
            // lazy cart loader, rather than sharing either writer's memory.
            const reopened = await context.newPage();
            const coldStorageRequests = [];
            reopened.on("request", request => {
              if (new URL(request.url()).pathname === "/order-storage.js") coldStorageRequests.push(request.url());
            });
            await openMenu(reopened, "ru");
            const coldInitialCount = await reopened.locator("#menu-cart-count").textContent();
            const coldInitialTotal = (await reopened.locator("#menu-cart-total").textContent()).trim();
            assert.equal(coldInitialCount, "2", "An untouched new tab shows both accepted additions before opening its cart");
            assert.equal(coldInitialTotal, `${same ? 220 : 270} ₺`, "An untouched new tab shows the exact110+110 or110+160 total");
            assert.deepEqual(coldStorageRequests, [], "The initial correct badge does not require downloading the lazy order storage module");
            await reopened.locator("#menu-cart-trigger").click();
            await reopened.locator("#menu-cart-dialog[open]").waitFor();
            await reopened.waitForFunction(() => document.querySelector("#menu-cart-count").textContent === "2");
            await waitLines(reopened, expected);
            assert.equal(await reopened.locator(".menu-cart-line").count(), same ? 1 : 2);
            await reopened.close();
            await Promise.all([waitLines(left, expected), waitLines(right, expected)]);
            await clearCart(left); await waitLines(right, []);
            return { actualNativeAddHandlers: 2, sameProduct: same, bothPreserved: true, canonicalRevision,
              acceptedTrustedClicks: acceptedClicks, coldInitialCount, coldInitialTotal, coldInitialOrderStorageRequests: 0,
              coldPageReopenedPersistedCart: true, expectedLines: expected };
            });
            if (!passed) break;
          }
        } finally { await context.close(); }
      }
    } finally { await browser.close(); }
  }
} finally {
  await new Promise(resolve => server.close(resolve)); rmSync(certificate, { recursive: true, force: true });
  report.finishedAt = new Date().toISOString(); report.assetHashesEnd = hashes();
  report.assetsUnchanged = JSON.stringify(report.assetHashesStart) === JSON.stringify(report.assetHashesEnd);
  report.requests = Object.fromEntries([...requests.entries()].sort(([a], [b]) => a.localeCompare(b)));
  report.passed = report.cases.filter(test => test.status === "PASS").length;
  report.failed = report.cases.length - report.passed;
  persist();
}
console.log(JSON.stringify({ passed: report.passed, failed: report.failed, assetsUnchanged: report.assetsUnchanged, report: join(output, "report.json") }));
if (report.failed || !report.assetsUnchanged) process.exitCode = 1;
