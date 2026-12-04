import { compileMenuRuntime, readVerifiedMenuSource } from "./menu-runtime-source.mjs";
import { readMenuStylesBundleInputs, verifyMenuStylesBundle } from "./menu-styles-bundle.mjs";
import "./verify-pairing-cta-static.mjs";
import "./verify-pairing-catalog-parity.mjs";
import "./verify-menu-truth-live.mjs";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const analytics = readFileSync("analytics.js", "utf8");
const index = readFileSync("index.html", "utf8");
const menuData = readFileSync("menu-catalog.js", "utf8");
const menuRuntime = readVerifiedMenuSource();
const menuHtml = readFileSync("menu.html", "utf8");
const pairingRuntime = readFileSync("pairing-posters.js", "utf8");
const pairingSource = readFileSync("src/pairing-posters.js", "utf8");
const pairingDiscoverySource = readFileSync("src/pairing-discovery.js", "utf8");
const pairingDiscoveryRevision = createHash("sha256").update(readFileSync("pairing-discovery.js", "utf8")).digest("hex").slice(0, 12);
const revisionedPairingSource = pairingSource.replace(
  /import\("\.\/pairing-discovery\.js(?:\?v=[^"]*)?"\)/,
  `import("./pairing-discovery.js?v=${pairingDiscoveryRevision}")`
);
assert.notEqual(revisionedPairingSource, pairingSource, "Pairing source must retain a lazy discovery import");
assert.equal(pairingRuntime, compileMenuRuntime(revisionedPairingSource), "Pairing runtime must match its authored source and versioned discovery chunk");
const pairingCss = readFileSync("pairing-posters.css", "utf8");
const buildScript = readFileSync("scripts/build.mjs", "utf8");
const serviceWorker = readFileSync("sw-core-v64.js", "utf8");
const revisionFor = (content) => createHash("sha256").update(content).digest("hex").slice(0, 12);

function verifyAnalyticsBehavior() {
  const windowListeners = new Map();
  const documentListeners = new Map();
  const dispatchedEvents = [];

  const cta = {
    href: "https://example.test/menu.html#pairing-offers",
    textContent: "Bugünün Eşleşmesini Gör",
    dataset: { analyticsAction: "pairing_click" },
    closest(selector) {
      if (selector === "a") return this;
      if (selector === ".hero") return { id: "hero" };
      return null;
    }
  };

  const document = {
    documentElement: { lang: "tr" },
    querySelectorAll() { return []; },
    addEventListener(type, handler) { documentListeners.set(type, handler); },
    dispatchEvent(event) { dispatchedEvents.push(event); return true; }
  };

  const window = {
    dataLayer: [],
    addEventListener(type, handler) { windowListeners.set(type, handler); }
  };

  class CustomEvent {
    constructor(type, options = {}) {
      this.type = type;
      this.detail = options.detail;
    }
  }

  vm.runInNewContext(analytics, {
    window,
    document,
    location: { pathname: "/index.html" },
    CustomEvent,
    console
  });

  assert.equal(cta.textContent, "Bugünün Eşleşmesini Gör", "analytics must not rewrite initial CTA copy");
  document.documentElement.lang = "en";
  assert.equal(cta.textContent, "Bugünün Eşleşmesini Gör", "analytics must not own CTA language changes");

  const activateAnalytics = windowListeners.get("pointerdown");
  assert.equal(typeof activateAnalytics, "function", "analytics must lazy-initialize on first interaction");
  activateAnalytics({ type: "pointerdown" });

  const clickHandler = documentListeners.get("click");
  assert.equal(typeof clickHandler, "function", "analytics must register one delegated click handler");
  clickHandler({ target: cta });

  assert.equal(window.dataLayer.length, 1, "one CTA click must emit exactly one analytics payload");
  const payload = window.dataLayer[0];
  assert.equal(payload.event, "robys_action");
  assert.equal(payload.action, "pairing_click");
  assert.equal(payload.language, "en");
  assert.equal(payload.path, "/index.html");
  assert.equal(payload.placement, "hero");
  assert.equal(Object.keys(payload).length, 5, "pairing CTA payload contains unexpected fields");

  assert.equal(dispatchedEvents.length, 1, "one CTA click must dispatch exactly one analytics event");
  assert.equal(dispatchedEvents[0].type, "robys:analytics");
  assert.equal(dispatchedEvents[0].detail, payload, "dataLayer and CustomEvent must share the same payload");
}

verifyAnalyticsBehavior();

const heroActions = index.match(/<div class="hero-actions">([\s\S]*?)<\/div>/)?.[1] ?? "";
assert.match(heroActions, /class="button button-primary"/);
assert.match(heroActions, /class="button button-primary" href="menu\.html"/);
assert.match(heroActions, /class="button button-ghost" href="smart-choice\/" data-smart-choice-entry/);

const firstCategory = menuData.match(/export const menuCategories = \[\s*\{\s*id: "([^"]+)"/)?.[1];
assert.equal(firstCategory, "pairing-offers", "Pairing offers must remain the first menu category");
assert.match(menuRuntime, /window\.location\.hash\.slice\(1\)/);
assert.match(menuRuntime, /menuCategories\.some\(\(category\) => category\.id === requested\)/);
assert.match(menuRuntime, /document\.querySelector\("\.full-menu-wrap"\)\?\.scrollIntoView/);

const pairingRuntimeRevision = revisionFor(pairingRuntime);
const pairingCssRevision = revisionFor(pairingCss);
assert.match(menuHtml, new RegExp(`pairing-posters\\.js\\?v=${pairingRuntimeRevision}`), "menu HTML must revision the pairing runtime");
verifyMenuStylesBundle(readMenuStylesBundleInputs());
assert.match(buildScript, /const pairingPostersRevision = revisionFor\("pairing-posters\.js"\)/);
assert.match(buildScript, /const pairingPostersCssRevision = revisionFor\("pairing-posters\.css"\)/);
assert.match(serviceWorker, new RegExp(`\\./pairing-posters\\.js\\?v=${pairingRuntimeRevision}`), "offline cache must pin pairing runtime revision");
assert.match(serviceWorker, new RegExp(`\\./pairing-posters\\.css\\?v=${pairingCssRevision}`), "offline cache must pin pairing stylesheet revision");
assert.match(serviceWorker, /url\.pathname\.endsWith\("\/pairing-posters\.css"\)/, "pairing stylesheet cache must require exact revision");
assert.match(pairingSource, /media\.setAttribute\("aria-expanded", "false"\)/, "pairing trigger must expose collapsed state");
assert.match(pairingDiscoverySource, /removeExperiencePanel\(\{ restoreFocus: true \}\)/, "closing discovery must return keyboard focus");
assert.match(pairingCss, /\.pairing-poster-card \.full-menu-item-media:focus-visible/, "pairing trigger must have a visible keyboard focus state");
assert.match(pairingCss, /content: "→"/, "pairing card must expose a visible action affordance");

assert.match(index, /<section class="section visit-section" id="visit"[^>]*>[\s\S]*google\.com\/maps\/dir\//);
assert.match(index, /<nav class="mobile-cta"[\s\S]*google\.com\/maps\/dir\//);

console.log("✅ PAIRING-CTA-001: CTA behavior, pairing accessibility, cache revisions and the customer path remain intact.");
