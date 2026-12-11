import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
// Root package is not necessarily type:module; load the isolated browser module as ESM.
const source = await readFile(new URL("../telegram/app.js", import.meta.url), "utf8");
const { chooseLanguage, routeFor } = await import("data:text/javascript;base64," + Buffer.from(source).toString("base64"));
const base = "https://example.test/robys/telegram/";
test("language precedence and fallback", () => {
  assert.equal(chooseLanguage("ru", "tr", "en-US"), "ru");
  assert.equal(chooseLanguage("xx", "en", "tr"), "en");
  assert.equal(chooseLanguage(null, null, "ru-RU"), "ru");
  assert.equal(chooseLanguage(null, null, "fr-FR"), "tr");
});
test("same-origin fixed routes preserve language and menu mode", () => {
  assert.equal(routeFor("feed", "ru", base), "https://example.test/robys/menu-feed.html?view=feed&lang=ru");
  assert.equal(routeFor("list", "tr", base), "https://example.test/robys/menu.html?view=list&lang=tr");
  assert.equal(routeFor("grid", "en", base), "https://example.test/robys/menu-grid.html?view=grid&lang=en");
  assert.equal(routeFor("smart", "en", base), "https://example.test/robys/smart-choice/?lang=en");
});
test("unknown routes and languages rejected", () => {
  assert.throws(() => routeFor("https://evil.test", "ru", base));
  assert.throws(() => routeFor("__proto__", "ru", base));
  assert.throws(() => routeFor("feed", "xx", base));
});
