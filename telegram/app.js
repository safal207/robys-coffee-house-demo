import { createFluidUI } from "./fluid.js";
import { createCheckout } from "./checkout.js";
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
  const authButton = document.querySelector("#auth-button"), authStatus = document.querySelector("#auth-status");
  const statusCopy = { tr: ["Telegram içinde giriş yapabilirsin.", "Doğrulanmış oturum", "Giriş yapılamadı. Uygulamayı yeniden aç."], en: ["Sign in inside Telegram.", "Verified session", "Sign-in unavailable. Reopen the app."], ru: ["Войти можно внутри Telegram.", "Сессия подтверждена", "Вход недоступен. Открой приложение заново."] };
  let authState = 0, pending = false, checkout;
  const renderAuth = () => { authStatus.textContent = statusCopy[language][authState]; authButton.hidden = !embedded || !tg.initData || authState === 1; authButton.disabled = pending; checkout?.render(); };
  checkout = createCheckout({ getLanguage: () => language, isAuthenticated: () => authState === 1,
    onAuthExpired: () => { authState = 2; renderAuth(); } });
  const fluid = createFluidUI({ getLanguage: () => language, telegram: embedded ? tg : null, checkout });
  const theme = () => { document.documentElement.dataset.theme = embedded && tg.colorScheme === "dark" ? "dark" : "light"; };
  function render() {
    document.documentElement.lang = language;
    for (const node of document.querySelectorAll("[data-tr][data-en][data-ru]")) node.textContent = node.dataset[language];
    for (const button of document.querySelectorAll("[data-lang]")) button.setAttribute("aria-pressed", String(button.dataset.lang === language));
    for (const link of document.querySelectorAll("[data-route]")) link.href = routeFor(link.dataset.route, language, location.href);
    if (embedded) document.querySelector("#mode").textContent = modeCopy[language];
    renderAuth();
    fluid.renderLanguage();
  }
  for (const button of document.querySelectorAll("[data-lang]")) button.addEventListener("click", () => {
    language = chooseLanguage(button.dataset.lang, null, null);
    safe(() => localStorage.setItem("robys-language", language));
    safe(() => {
      const url = new URL(location.href);
      url.searchParams.set("lang", language);
      history.replaceState(history.state, "", url);
    });
    render();
  });
  authButton.addEventListener("click", async () => {
    if (pending || !embedded || !tg.initData) return;
    pending = true; renderAuth();
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    try {
      const response = await fetch(new URL("../api/counter/telegram/session", location.href), {
        method: "POST", credentials: "same-origin", cache: "no-store", signal: controller.signal,
        headers: { "Content-Type": "application/json" }, body: JSON.stringify({ initData: tg.initData })
      });
      authState = response.ok && (await response.json()).authenticated === true ? 1 : 2;
      if (authState === 1) safe(() => tg.HapticFeedback?.notificationOccurred("success"));
    } catch { authState = 2; }
    finally { clearTimeout(timeout); pending = false; renderAuth(); }
  });
  document.addEventListener("click", event => {
    if (embedded && event.target instanceof Element && event.target.closest("a[href],button:not(:disabled)")) safe(() => tg.HapticFeedback?.impactOccurred("light"));
  });
  // initDataUnsafe is only a language hint; initData is sent on explicit sign-in, never stored in the browser by this app.
  render();
  theme();
  if (embedded) {
    safe(() => tg.ready());
    safe(() => tg.expand());
    safe(() => tg.onEvent("themeChanged", theme));
  }
}
if (typeof window !== "undefined" && typeof document !== "undefined") start();
