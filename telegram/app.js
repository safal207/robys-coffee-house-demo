const allowed = new Set(["tr", "en", "ru"]);
const routes = Object.freeze({ feed: "../menu-feed.html?view=feed", list: "../menu.html?view=list", grid: "../menu-grid.html?view=grid", smart: "../smart-choice/", home: "../" });
const modeCopy = { tr: "Telegram Mini App", en: "Telegram Mini App", ru: "Telegram Mini App" };
export function chooseLanguage(requested, stored, hint) {
  return [requested, stored, typeof hint === "string" ? hint.toLowerCase().split("-")[0] : null].find(value => allowed.has(value)) ?? "tr";
}
export function routeFor(key, language, base) {
  if (!Object.hasOwn(routes, key) || !allowed.has(language)) throw new TypeError("Invalid route or language");
  const url = new URL(routes[key], base);
  url.searchParams.set("lang", language);
  return url.href;
}
function start() {
  const tg = window.Telegram?.WebApp;
  const embedded = Boolean(tg && typeof tg.platform === "string" && tg.platform !== "unknown");
  const safe = (operation) => { try { operation(); } catch { /* Browser and older client fallback. */ } };
  let saved;
  safe(() => { saved = localStorage.getItem("robys-language"); });
  const requested = new URL(location.href).searchParams.get("lang");
  let language = chooseLanguage(requested, saved, embedded ? tg.initDataUnsafe?.user?.language_code : navigator.language);
  const theme = () => { document.documentElement.dataset.theme = embedded && tg.colorScheme === "dark" ? "dark" : "light"; };
  function render() {
    document.documentElement.lang = language;
    for (const node of document.querySelectorAll("[data-tr][data-en][data-ru]")) node.textContent = node.dataset[language];
    for (const button of document.querySelectorAll("[data-lang]")) button.setAttribute("aria-pressed", String(button.dataset.lang === language));
    for (const link of document.querySelectorAll("[data-route]")) link.href = routeFor(link.dataset.route, language, location.href);
    if (embedded) document.querySelector("#mode").textContent = modeCopy[language];
  }
  for (const button of document.querySelectorAll("[data-lang]")) button.addEventListener("click", () => {
    language = chooseLanguage(button.dataset.lang, null, null);
    safe(() => localStorage.setItem("robys-language", language));
    render();
  });
  // Language is a presentation hint only. No identity, token or initData is sent or persisted.
  render();
  theme();
  if (embedded) {
    safe(() => tg.ready());
    safe(() => tg.expand());
    safe(() => tg.onEvent("themeChanged", theme));
  }
}
if (typeof window !== "undefined" && typeof document !== "undefined") start();
