"use strict";(()=>{const d=[{name:"halloween",startsAt:Date.parse("2026-10-15T00:00:00+03:00"),endsAt:Date.parse("2026-11-01T00:00:00+03:00")},{name:"new-year",startsAt:Date.parse("2026-12-01T00:00:00+03:00"),endsAt:Date.parse("2027-01-08T00:00:00+03:00")}];let s;function t(){window.clearTimeout(s);const n=Date.now(),e=d.find(({endsAt:i})=>n<i),a=e&&n>=e.startsAt;a?document.documentElement.dataset.robysSeason=e.name:delete document.documentElement.dataset.robysSeason;const o=e?a?e.endsAt:e.startsAt:null;o!==null&&(s=window.setTimeout(t,Math.min(o-n,2147483647)))}t(),window.addEventListener("pageshow",t),document.addEventListener("visibilitychange",()=>{document.hidden||t()})})();

document.documentElement.classList.add("js");

const ENTRY_PREPAINT_TIMEOUT_MS = 2_800;

function resolveEntryScene() {
  const query = new URLSearchParams(window.location.search);
  const mode = query.get("entry");
  if (mode === "off" || (/\/menu(?:\.html)?\/?$/.test(window.location.pathname) && query.get("view") === "list")) return null;
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return null;

  const navigation = performance.getEntriesByType?.("navigation")?.[0];
  if (navigation?.type === "back_forward") return null;

  if (mode === "morning" || mode === "day" || mode === "night") return mode;

  const hour = new Date().getHours();
  if (hour < 5 || hour >= 18) return "night";
  return hour < 12 ? "morning" : "day";
}

function revealProductAfterEntryFailure() {
  window.__robysTakeawayEntryAborted = true;
  window.__robysTakeawayEntryRelease?.();
  window.__robysMorningEntryAborted = true;
  window.__robysContextualEntryAborted = true;
  delete document.documentElement.dataset.robysEntryPending;
  document.documentElement.style.visibility = "";
  document.documentElement.style.backgroundColor = "";
  document.querySelector(".robys-takeaway-entry, .robys-morning-entry, .robys-contextual-entry")?.remove();
}

function loadEntryIfEligible() {
  const scene = resolveEntryScene();
  if (!scene) return;

  window.__robysTakeawayEntryAborted = false;
  window.__robysMorningEntryAborted = false;
  window.__robysContextualEntryAborted = false;
  document.documentElement.dataset.robysEntryPending = scene;
  document.documentElement.style.backgroundColor = "#241c1b";
  const cupPreload = document.createElement("link");
  cupPreload.rel = "preload";
  cupPreload.as = "image";
  cupPreload.href = "src/brand/robys-takeaway-cup-v1.webp";
  document.head.append(cupPreload);

  const entryImport = import("./takeaway-entry.js?v=e42f8fe96069");

  entryImport.catch(revealProductAfterEntryFailure);

  window.setTimeout(() => {
    if (document.documentElement.dataset.robysEntryPending) {
      revealProductAfterEntryFailure();
    }
  }, ENTRY_PREPAINT_TIMEOUT_MS);
}

loadEntryIfEligible();
