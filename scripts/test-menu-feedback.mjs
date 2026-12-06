import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";

const read = file => readFileSync(new URL(`../${file}`, import.meta.url), "utf8");

test("list, photos and feed have no legacy sound control or runtime loader", () => {
  for (const page of ["menu.html", "menu-grid.html", "menu-feed.html"]) {
    assert.doesNotMatch(read(page), /menu-sound-toggle|Ses \/ Sound \/ Звук|>♪</u, page);
  }
  for (const file of ["src/menu-app.js", "src/menu-feed.js", "menu-app.js", "menu-feed.js", "sw-core-v64.js"]) {
    assert.doesNotMatch(read(file), /menu-feedback(?:-entry)?\.js|robys-menu-sound|createOscillator/, file);
  }
  for (const file of ["menu-feedback.js", "src/menu-feedback.js", "src/menu-feedback-entry.js"]) {
    assert.equal(existsSync(new URL(`../${file}`, import.meta.url)), false, file);
  }
});

test("non-audio interaction feedback and reduced-motion behavior remain", () => {
  const css = read("menu-feedback.css");
  assert.doesNotMatch(css + read("menu-feed.css") + read("menu-runtime.css"), /menu-sound-toggle/);
  assert.match(css, /@keyframes menuFeedbackOpen/);
  assert.match(css, /@media\(prefers-reduced-motion:reduce\)/);
});
