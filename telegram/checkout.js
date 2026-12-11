import { menuCategories } from "../menu-catalog.js";
import { readLatestStoredOrderDraft, getOrderStorageState } from "../src/order-draft.js";
import { getOrCreateOrderTicket, quoteOrderTicket, encodeOrderTicket } from "../src/order-ticket.js";
import { createTicketStorage } from "../src/order-ticket-storage.js";
const slug = v => v.normalize("NFKD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"");
const ids = new Set(menuCategories.flatMap(c => (c.items ?? c.groups?.flatMap(g => g.items) ?? []).map(i => c.id + ":" + (i.id ?? slug(i.name.en)))));
const storage = createTicketStorage();
const copy = {
  tr: { empty:"Sepet okunamadı. Menüden kontrol et.", changed:"Sepet değişti. Yeniden kontrol et.", failed:"İşlem tamamlanamadı. Tekrar dene.", ready:"İçeriği ve tutarı kontrol et. Ödeme kasada.", awaiting_payment:"Kasada ödeme bekleniyor", preparing:"Hazırlanıyor", readyOrder:"Hazır", issued:"Teslim edildi", conflict:"Fiş daha önce kullanılmış olabilir. Kasadan kontrol et." },
  en: { empty:"Cart unavailable. Check it in the menu.", changed:"Cart changed. Review it again.", failed:"Could not complete the request. Retry.", ready:"Check items and total. Pay at the counter.", awaiting_payment:"Awaiting payment at the counter", preparing:"Preparing", readyOrder:"Ready", issued:"Issued", conflict:"This ticket may already be used. Check with the cashier." },
  ru: { empty:"Корзина недоступна. Проверь её в меню.", changed:"Корзина изменилась. Проверь состав снова.", failed:"Запрос не завершён. Повтори попытку.", ready:"Проверь состав и сумму. Оплата на кассе.", awaiting_payment:"Ожидает оплаты на кассе", preparing:"Готовится", readyOrder:"Готов", issued:"Выдан", conflict:"Возможно, этот заказ уже отправлен. Уточни на кассе." }
};
export function createCheckout({ getLanguage, isAuthenticated, onAuthExpired }) {
  const review = document.querySelector("#order-review"), send = document.querySelector("#order-send"), refresh = document.querySelector("#order-refresh");
  const lines = document.querySelector("#order-lines"), total = document.querySelector("#order-total"), status = document.querySelector("#order-status");
  let snapshot, receipt, pending = false, message = "";
  try { const id = sessionStorage.getItem("robys-telegram-last-order"); if (/^[A-Za-z0-9_-]{32}$/.test(id ?? "")) receipt = { id }; } catch {}
  const lang = () => getLanguage();
  const label = key => copy[lang()][key] ?? "";
  const money = n => new Intl.NumberFormat(lang() === "tr" ? "tr-TR" : lang() === "ru" ? "ru-RU" : "en-GB", { style:"currency",currency:"TRY" }).format(n/100);
  const current = async () => {
    const draft = await readLatestStoredOrderDraft(ids);
    if (getOrderStorageState().legacyConflict) throw new Error("empty");
    const ticket = getOrCreateOrderTicket(draft, { storage });
    return { ticket, quote: quoteOrderTicket(ticket, lang()) };
  };
  function render() {
    const auth = isAuthenticated();
    review.hidden = !auth || Boolean(receipt); send.hidden = !auth || !snapshot || Boolean(receipt); refresh.hidden = !auth || !receipt;
    for (const button of [review,send,refresh]) button.disabled = pending;
    const displayed = !auth ? null : receipt?.groups ? receipt : snapshot ? quoteOrderTicket(snapshot.ticket, lang()) : null;
    lines.replaceChildren();
    for (const group of displayed?.groups ?? []) {
      const row = document.createElement("li");
      row.textContent = group.quantity + " × " + group.items.map(i => i.name + (i.variantName ? " · " + i.variantName : "") + (i.quantity > 1 ? " × " + i.quantity : "")).join(" + ");
      lines.append(row);
    }
    total.textContent = displayed ? money(displayed.totalMinor) : "";
    status.textContent = !auth ? "" : message ? label(message) : receipt?.status ? receipt.number + " · " + label(receipt.status === "ready" ? "readyOrder" : receipt.status) : snapshot ? label("ready") : "";
  }
  async function request(path, body) {
    const url = new URL("../api/counter/telegram/" + path, location.href);
    url.searchParams.set("lang", lang());
    const controller = new AbortController(), timer = setTimeout(() => controller.abort(), 8000);
    try {
      const response = await fetch(url, { credentials:"same-origin", cache:"no-store", signal:controller.signal,
        ...(body ? { method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify(body) } : {}) });
      if (response.status === 401) { snapshot = undefined; receipt = receipt?.id ? { id: receipt.id } : undefined; onAuthExpired(); throw new Error("failed"); }
      if (response.status === 409) throw new Error("conflict");
      if (response.status === 404 && !body) { receipt = undefined; try { sessionStorage.removeItem("robys-telegram-last-order"); } catch {} }
      if (!response.ok) throw new Error("failed");
      const data = await response.json();
      const order = data?.order;
      if (!/^[A-Za-z0-9_-]{32}$/.test(order?.id ?? "") || !Array.isArray(order.groups) || !Number.isSafeInteger(order.totalMinor) ||
          !["awaiting_payment","preparing","ready","issued"].includes(order.status)) throw new Error("failed");
      return order;
    } finally { clearTimeout(timer); }
  }
  async function action(fn) {
    if (pending || !isAuthenticated()) return;
    pending = true; message = ""; render();
    try { await fn(); } catch (e) { message = ["changed","empty","conflict"].includes(e?.message) ? e.message : "failed"; }
    finally { pending = false; render(); }
  }
  review.addEventListener("click", () => void action(async () => {
    snapshot = undefined;
    try { snapshot = await current(); } catch { throw new Error("empty"); }
  }));
  send.addEventListener("click", () => void action(async () => {
    if (!snapshot || receipt) return;
    const fresh = await current();
    if (fresh.ticket.id !== snapshot.ticket.id || fresh.quote.totalMinor !== snapshot.quote.totalMinor) {
      snapshot = fresh; throw new Error("changed");
    }
    receipt = await request("orders", { ticketPayload: encodeOrderTicket(snapshot.ticket, lang()) });
    snapshot = undefined;
    try { sessionStorage.setItem("robys-telegram-last-order", receipt.id); } catch {}
  }));
  refresh.addEventListener("click", () => void action(async () => { if (receipt) receipt = await request("orders/" + receipt.id); }));
  return { render };
}
