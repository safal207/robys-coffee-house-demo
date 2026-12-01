import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
const read = name => readFileSync(new URL("../" + name, import.meta.url), "utf8");

test("one lazy story enhancement is wired into feed, grid and list", () => {
  for (const page of ["menu-feed.html", "menu-grid.html", "menu.html"]) {
    const html = read(page);
    assert.equal(html.split("src/dessert-story-loader.js").length - 1, 1, page + " must attach the visibility loader once");
    assert.equal(html.split("src/dessert-story.js").length - 1, 0, page + " must not eagerly fetch the controller");
    assert.equal(html.split('href="dessert-story.css"').length - 1, 0, page + " must not add blocking CSS");
    assert.match(html, /Almond Tart four-frame swipe story/);
  }
});

test("lazy loader is scoped to Almond Tart and stays inside its transfer budget", () => {
  const loader = read("src/dessert-story-loader.js");
  for (const pattern of [/new IntersectionObserver/, /\.isIntersecting/, /new MutationObserver/, /desserts:almond-tart/,
    /import\("\.\/dessert-story\.js"\)/, /v\.disconnect\(\)/, /m\.disconnect\(\)/]) assert.match(loader, pattern);
  assert.match(loader, /^try\{const v=new IntersectionObserver/, "unsupported observers must be safely contained");
  assert.ok(Buffer.byteLength(loader, "utf8") <= 370, "visibility loader must stay within the Lighthouse transfer budget");
  assert.match(loader, /catch\s*\{/, "observer constructor failures must be contained");
  assert.ok(!loader.includes("innerHTML") && !loader.includes("localStorage"), "no CSP-unsafe HTML or order state");
});

test("story uses the approved Almond Tart photo and four localized discrete swipe states", () => {
  const source = read("src/dessert-story.js");
  assert.match(source, /desserts:almond-tart/);
  assert.match(source, /products\/menu-v1\/desserts--almond-tart\.webp/);
  for (const value of ["tr:", "en:", "ru:", "Bademli Turta", "Almond Tart", "Миндальный тарт",
    "Kaşık", "Spoon", "Ложка", "İster misin?", "Want some?", "Хочешь?"]) assert.ok(source.includes(value), "missing " + value);
  assert.ok(source.includes("pointerdown") && source.includes("pointerup"), "pointer swipe must remain supported");
  assert.ok(source.includes("ArrowLeft") && source.includes("ArrowRight"), "keyboard navigation must remain supported");
  assert.ok(source.includes("Math.min(3,next)") && source.includes("i<4;i++"), "controller and progress must expose exactly four frames");
  assert.ok(source.includes("img.src=STORY_IMAGE"), "all four states must use the exact approved menu photo");
  assert.ok(source.includes("modalSlide.index!==3") && source.includes("slider.index!==3"), "social and purchase actions are gated to the finale");
  assert.ok(!source.includes("chocolate-cake") && !source.includes("localStorage.setItem"), "feature must not target cake or mutate order state");
  assert.ok(!source.includes("<video"), "story is a sequence of swiped frames, not a video");
  assert.ok(source.includes('loadStyles.addEventListener("load"'), "controls activate only after optional CSS loads");
  assert.ok(source.includes('new URL("../dessert-story.css",import.meta.url)'), "stylesheet remains optional and local");
  assert.ok(source.includes("dessert-story-backdrop") && source.includes('backdrop.loading="lazy"'), "blurred backdrop remains lazy");
  assert.ok(source.includes("row.append(button)"), "story entry must stay outside product copy and price flow");
  assert.ok(source.includes('button.setAttribute("aria-label",copy().open)'), "entry icon must have a localized accessible name");
  assert.ok(!/\.innerHTML\s*=/.test(source), "Trusted Types: no unsafe innerHTML sink");
  assert.ok(source.includes('modal.setAttribute("aria-labelledby",heading.id)'), "modal must have an accessible name");
});

test("CSS keeps the feature scoped and draws bite/spoon/finale overlays on the original photo", () => {
  const css = read("dessert-story.css");
  assert.ok(css.includes('.full-menu-item--product[data-product-id="desserts:almond-tart"]{position:relative}'));
  assert.ok(css.includes('.feed-card[data-product-id="desserts:almond-tart"] .feed-photo{position:relative}'));
  assert.ok(!css.includes(".full-menu-item--product{position:relative}") && !css.includes(".feed-photo {position:relative}"),
    "lazy story cannot restyle unrelated cards");
  assert.ok(css.includes('.feed-card[data-dessert-frame="3"] .dessert-story-feed::before'), "third frame must show the first bite");
  assert.ok(css.includes('.feed-card[data-dessert-frame="4"] .dessert-story-feed::after'), "fourth frame must show the localized red-and-white finale");
  assert.ok(css.includes('content:"Want some?"') && css.includes('content:"Хочешь?"'), "finale headline must be localized");
  assert.ok(css.includes(".dessert-story-open{position:absolute"), "entry trigger must not increase card height");
  assert.ok(css.includes('[data-dessert-frame="4"] .feed-photo>.feed-photo-views'), "finale must not obscure the headline with menu badges");
});

test("story source is the exact existing approved WebP menu asset", () => {
  const bytes = readFileSync(new URL("../src/products/menu-v1/desserts--almond-tart.webp", import.meta.url));
  assert.equal(bytes.toString("ascii", 0, 4), "RIFF");
  assert.equal(bytes.toString("ascii", 8, 12), "WEBP");
  assert.ok(bytes.length > 50000 && bytes.length < 150000, "approved source photo must remain a compact real asset");
  for (const language of ["tr", "en", "ru"]) {
    const page = read("share/" + language + "/desserts--almond-tart.html");
    assert.ok(page.includes("desserts--almond-tart"), language + " share page must point to Almond Tart");
  }
});
