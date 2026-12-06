import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const pages = ["menu.html", "menu-grid.html"];
const placeId = "ChIJpdkfSnH13BQRAEJUSGpYxNg";
const reviewLinks = [
  "https://search.google.com/local/reviews?placeid=" + placeId,
  "https://search.google.com/local/writereview?placeid=" + placeId
];

for (const page of pages) {
  test(page + ": Reyhan links, languages and location", () => {
    const html = readFileSync(page, "utf8");
    for (const url of reviewLinks) {
      const at = html.indexOf('href="' + url + '"');
      assert.ok(at > 0, page + " missing review link " + url);
      const open = html.lastIndexOf("<a ", at);
      const close = html.indexOf("</a>", at);
      assert.ok(close > open, page + " malformed review link");
      const anchor = html.slice(open, close);
      for (const attr of ['target="_blank"', 'rel="noopener noreferrer"', "data-tr=", "data-en=", "data-ru=", "data-localized"]) {
        assert.ok(anchor.includes(attr), page + " missing " + attr + " in review link");
      }
    }
    assert.ok(!/Cadılar Bayramı havası|A little Halloween magic|Немного магии Хэллоуина/i.test(html));
    assert.ok(html.includes("destination_place_id=" + placeId), page + " has no exact place route");
  });
}

test("homepage: photo menu is the first and primary hero action", () => {
  const html = readFileSync("index.html", "utf8");
  const start = html.indexOf('<div class="hero-actions">');
  assert.ok(start > 0);
  const hero = html.slice(start + '<div class="hero-actions">'.length, html.indexOf("</div>", start));
  assert.ok(hero.startsWith('<a class="button button-primary" href="menu.html" data-i18n="viewMenu">'));
  assert.ok(hero.includes('href="smart-choice/" data-smart-choice-entry'));
});

test("homepage: the approved original visit card and map return without review links", () => {
  const html = readFileSync("index.html", "utf8");
  const section = html.match(/<section class="section visit-section" id="visit"[^>]*>[\s\S]*?<\/section>/)?.[0];
  assert.ok(section, "homepage must expose the visit section");
  assert.doesNotMatch(section, /visit-review-actions|search\.google\.com\/local\/(?:reviews|writereview)/i);
  assert.match(section, /class="map-live-frame"[^>]+src="https:\/\/maps\.google\.com\/maps\?q=Pazarc%C4%B1%2C%20U%C4%9Fur%20Mumcu%20Cd\.%2C%20Gazipa%C5%9Fa%2C%20Antalya&/);
  const links = [...section.matchAll(/<a\b[^>]+href="(https:\/\/www\.google\.com\/maps\/dir\/[^"]+)"/g)];
  assert.equal(links.length, 2, "visit card and map must retain their route links");
  for (const [, href] of links) {
    const route = new URL(href);
    assert.equal(route.searchParams.get("api"), "1");
    assert.equal(route.searchParams.get("destination"), "Roby's Coffee House Gazipasa");
    assert.equal(route.searchParams.get("travelmode"), "driving");
    assert.equal(route.searchParams.get("destination_place_id"), placeId, "all route buttons must still use the same exact café");
  }
  assert.match(html, new RegExp('class="mobile-cta-route"[^>]+destination_place_id=' + placeId + '&travelmode=driving'),
    "the exact-place route in the separate mobile dock must remain unchanged");
});

test("mobile menu feed preserves the same exact café destination as the homepage", () => {
  const section = readFileSync("menu-feed.html", "utf8").match(/<nav class="feed-cafe-links"[^>]*>([\s\S]*?)<\/nav>/)?.[1];
  assert.ok(section, "menu feed should expose café links");
  const route = section.match(/href="([^"]+)"/g)?.find(link => link.includes("google.com/maps/dir/"));
  assert.ok(route, "menu feed should expose a Google Maps route");
  const url = new URL(route.slice(6, -1).replaceAll("&amp;", "&"));
  assert.equal(url.searchParams.get("destination_place_id"), placeId);
  assert.equal(url.searchParams.get("travelmode"), "driving");
});
