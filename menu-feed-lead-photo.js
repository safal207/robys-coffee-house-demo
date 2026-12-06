"use strict";
(() => {
  // Start the known default photo during the cold feed's module download.
  // Search, deep links, and category entries still use their runtime hint.
  const query = new URLSearchParams(location.search);
  if (location.hash || query.has("q") || query.has("item") || query.has("product")
      || navigator.connection?.saveData || navigator.onLine === false
      || document.querySelector("link[data-menu-feed-lead]")) return;
  const source = document.currentScript?.dataset.leadPhoto;
  if (!source) return;
  const hint = document.createElement("link");
  if (!("imageSrcset" in hint)) return;
  hint.rel = "preload"; hint.as = "image"; hint.fetchPriority = "high";
  hint.imageSizes = "(max-width: 460px) 100vw, 460px";
  const compact = source.replace("/products/", "/products/quick-v1/").replace(/\.webp$/, "-512.webp");
  hint.imageSrcset = `${compact} 512w, ${source} 1024w`;
  hint.href = source;
  hint.dataset.menuFeedLead = "";
  document.head.append(hint);
})();
