import { createFeedEngagement } from "../src/menu-feed-engagement.js";
import { makeMyFeedPlan } from "../src/my-feed-policy.js";
import { promoPairProducts } from "../src/menu-promo-pair.js";
import { PAIRS } from "../taste-memory-policy.js";
import { menuCategories } from "../menu-catalog.js";
import { readLatestStoredOrderDraft, transactStoredOrderDraft, addOrderGroup, updateOrderGroupQuantity, getOrderStorageState } from "../src/order-draft.js";
import { quoteOrderTicket } from "../src/order-ticket.js";
import { createOrderStorageNotice } from "../src/order-storage-notice.js";

const slug = v => v.normalize("NFKD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"");
export const products = menuCategories.flatMap(c => (c.items ?? c.groups?.flatMap(g => g.items) ?? []).map(i => ({
  ...i, category: c.id, id: c.id + ":" + (i.id ?? slug(i.name.en)), image: i.image ?? "src/products/menu-v1/" + c.id + "--" + slug(i.name.en) + ".webp"
})));
const index = new Map(products.map(p => [p.id,p]));
const ids = new Set(index.keys());
const categories = menuCategories.filter(c => products.some(p => p.category === c.id && Number.isFinite(p.price) && p.price > 0));
const screens = new Set(["home","menu","cart","account","smart"]);
const copy = {
  tr:{all:"Tümü",empty:"Ürün bulunamadı",cartEmpty:"Sepetin boş",added:"Sepete eklendi",error:"Sepet güncellenemedi. Tekrar dene.",limit:"Miktar sınırı",flavor:"Aroma seç",total:"Toplam",remove:"Kaldır",search:"Menüde ara"},
  en:{all:"All",empty:"No items found",cartEmpty:"Your cart is empty",added:"Added to cart",error:"Cart could not be updated. Retry.",limit:"Quantity limit",flavor:"Choose a flavor",total:"Total",remove:"Remove",search:"Search menu"},
  ru:{all:"Все",empty:"Ничего не найдено",cartEmpty:"Корзина пуста",added:"Добавлено в корзину",error:"Не удалось обновить корзину. Повтори попытку.",limit:"Лимит количества",flavor:"Выбери вкус",total:"Итого",remove:"Удалить",search:"Поиск по меню"}
};
export function filterProducts(category, query, language) {
  const q = String(query ?? "").trim().toLocaleLowerCase(language);
  return products.filter(p => Number.isFinite(p.price) && p.price > 0 && (category === "all" || category === p.category) &&
    (!q || Object.values(p.name).some(n => n.toLocaleLowerCase(language).includes(q))));
}
const el = (tag, text, cls) => { const n=document.createElement(tag); if(text!==undefined)n.textContent=text; if(cls)n.className=cls; return n; };
export function createFluidUI({getLanguage, telegram, checkout}) {
  const $ = id => document.getElementById(id);
  const lang = () => getLanguage(), t = k => copy[lang()][k], name = p => p?.name?.[lang()] ?? p?.name?.tr ?? "";
  const money = n => new Intl.NumberFormat(lang(),{maximumFractionDigits:2}).format(n/100)+" ₺";
  const safe = f => {try{f()}catch{}};
  const sheet=$("product-sheet"), grid=$("fluid-products"), chips=$("fluid-categories"), search=$("fluid-search"), status=$("fluid-status"), cart=$("fluid-cart"), shortcut=$("fluid-cart-shortcut");
  const add=$("sheet-add"), variant=$("sheet-variant"), close=$("sheet-close");
  let screen="home", category="all", limit=12, selected, quantity=1, busy=false, draft=null, generation=0, searchTimer, opener;
  let lastCount=0, lastMessage="", sheetMessage="";
  const engagement = createFeedEngagement({validIds:ids});
  const feedProducts=products.map(p=>({id:p.id,image:p.image,item:p,category:{id:p.category}}));
  const pairIndex = new Map(feedProducts.map(p=>[p.id,p]));
  const cashier = $("cashier-preview");
  const words={tr:{like:"Beğen",unlike:"Beğeniyi kaldır",add:"Sepete ekle",pair:"Birlikte güzel"},en:{like:"Like",unlike:"Unlike",add:"Add pairing",pair:"Together"},ru:{like:"Нравится",unlike:"Убрать лайк",add:"Добавить пару",pair:"Вместе вкуснее"}};
  const video=$("fluid-dessert-video");
  video.src="../src/products/sets-v1/iced-san-sebastian-pairing-preview.mp4";
  video.addEventListener("error",()=>{video.hidden=true;const fallback=el("img");fallback.src=video.poster;fallback.alt="Iced Latte + San Sebastian";video.before(fallback);},{once:true});
  const urlScreen=()=>{const s=new URL(location.href).searchParams.get("screen");return screens.has(s)?s:"home";};
  function show(next,push=false,focus=false) {
    if(!screens.has(next))return;
    if(cashier.open)cashier.close();
    if(sheet.open)sheet.close();
    screen=next;
    lastMessage=""; status.textContent="";
    if(next!=="home")video.pause();
    if(next==="home")renderPersonal();
    if(next==="smart")renderPairs();
    if(push && urlScreen()!==next){const u=new URL(location.href);u.searchParams.set("screen",next);history.pushState(null,"",u);}
    for(const panel of document.querySelectorAll("[data-screen-panel]"))panel.hidden=panel.dataset.screenPanel!==next;
    for(const link of document.querySelectorAll(".dock [data-screen]")) {
      if(link.dataset.screen===next)link.setAttribute("aria-current","page");else link.removeAttribute("aria-current");
    }
    shortcut.hidden=next==="cart" || lastCount===0;
    if(next==="menu")renderMenu();
    if(next==="cart")void syncCart();
    if(focus){window.scrollTo(0,0);const h=document.querySelector('[data-screen-panel="'+next+'"] h1, [data-screen-panel="'+next+'"] h2');h?.setAttribute("tabindex","-1");h?.focus({preventScroll:true});}
    safe(()=> next==="home"?telegram?.BackButton?.hide():telegram?.BackButton?.show());
  }
  document.addEventListener("click",e=>{const a=e.target.closest?.("[data-screen]");if(!a||e.defaultPrevented||e.metaKey||e.ctrlKey||e.shiftKey||e.altKey||e.button!==0)return;e.preventDefault();show(a.dataset.screen,true,true);});
  window.addEventListener("popstate",()=>show(urlScreen(),false,true));
  safe(()=>telegram?.BackButton?.onClick(()=>{if(cashier.open)cashier.close();else if(sheet.open)sheet.close();else show("home",true,true);}));
  function thumbnail(img,p) {
    const full="../"+p.image;
    const base=full.replace("/products/","/products/quick-v1/").replace(/\.webp$/,"");
    img.loading="lazy";img.decoding="async";img.alt="";img.width=240;img.height=180;
    img.srcset=base+"-256.webp 1x, "+base+"-512.webp 2x";
    img.src=full;
    img.addEventListener("error",()=>{img.removeAttribute("srcset");img.src=full;},{once:true});
  }
  function renderPersonal(){
    const featured=$("featured-pairs");
    featured.replaceChildren();
    for(const p of products.filter(p=>p.category==="pairing-offers")){
      const b=el("button",undefined,"fluid-card");
      b.type="button";b.dataset.openProduct=p.id;
      const image=el("img");thumbnail(image,p);
      b.append(image,el("strong",name(p)),el("span",money(Math.round(p.price*100))));
      featured.append(b);
    }
    const node=$("fluid-personal");node.replaceChildren();
    const likedIds=new Set(products.filter(p=>engagement.hasLiked(p.id)).map(p=>p.id));
    const viewedIds=new Set(products.filter(p=>engagement.hasSeen(p.id)).map(p=>p.id));
    const views=new Map(products.map(p=>[p.id,engagement.viewCount(p.id)]));
    for(const entry of makeMyFeedPlan({products:feedProducts,likedIds,viewedIds,views,seed:Math.floor(Date.now()/86400000)})){
      const p=index.get(entry.id),b=el("button",undefined,"fluid-card");b.type="button";b.dataset.personalProduct=p.id;
      const image=el("img");thumbnail(image,p);
      b.append(image,el("strong",name(p)),el("span",money(Math.round(p.price*100))));
      b.addEventListener("click",()=>open(p,b));node.append(b);
    }
  }
  function renderPairs(){
    const node=$("fluid-pairs");node.replaceChildren();const used=new Set();
    for(const [a,b] of PAIRS){
      const ps=[index.get(a),index.get(b)];if(ps.some(p=>!p||p.variants?.length))continue;
      const key=[a,b].sort().join("|");if(used.has(key))continue;used.add(key);
      const row=el("article",undefined,"fluid-pair");const media=el("div",undefined,"fluid-pair-media");
      for(const p of ps){const img=el("img");thumbnail(img,p);media.append(img);}
      const total=ps.reduce((sum,p)=>sum+Math.round(p.price*100),0);
      const addPair=el("button",words[lang()].add+" · "+money(total),"cta");addPair.type="button";addPair.dataset.pair=key;
      addPair.addEventListener("click",async()=>{if(busy)return;addPair.disabled=true;try{if(await mutate(d=>addOrderGroup(d,ps.map(p=>({id:p.id,quantity:1})),1,ids))){announce("added");animateCart();}}finally{addPair.disabled=false;}});
      row.append(media,el("h2",ps.map(name).join(" + ")),addPair);node.append(row);
    }
  }
  document.addEventListener("click",e=>{const b=e.target.closest?.("[data-open-product]");const p=index.get(b?.dataset.openProduct);if(p)open(p,b);});
  $("sheet-like").addEventListener("click",()=>{if(!selected)return;engagement.setLiked(selected.id,!engagement.hasLiked(selected.id));renderSheet();});
  function renderChips() {
    chips.replaceChildren();
    for(const c of [{id:"all",name:{[lang()]:t("all")}},...categories]){
      const b=el("button",name(c),"fluid-chip");b.type="button";b.dataset.category=c.id;b.setAttribute("aria-pressed",String(c.id===category));
      b.addEventListener("click",()=>{category=c.id;search.value="";limit=12;renderMenu();chips.querySelector('[data-category="'+c.id+'"]')?.focus({preventScroll:true});});
      chips.append(b);
    }
  }
  function renderMenu() {
    renderChips();search.placeholder=t("search");
    const result=filterProducts(category,search.value,lang());grid.replaceChildren();
    for(const p of result.slice(0,limit)){
      const b=el("button",undefined,"fluid-card");b.type="button";b.dataset.product=p.id;
      const img=el("img");thumbnail(img,p);

      b.append(img,el("strong",name(p)),el("span",money(Math.round(p.price*100))));
      b.addEventListener("click",()=>open(p,b));grid.append(b);
    }
    if(!result.length)grid.append(el("p",t("empty")));
    $("fluid-more").hidden=result.length<=limit;
  }
  search.addEventListener("input",()=>{clearTimeout(searchTimer);searchTimer=setTimeout(()=>{if(search.value.trim())category="all";limit=12;renderMenu();},90);});
  $("fluid-more").addEventListener("click",()=>{limit+=12;renderMenu();});
  function renderSheet(reset=false){
    if(!selected)return;
    const p=selected;
    const liked=engagement.hasLiked(p.id);$("sheet-like").textContent=words[lang()][liked?"unlike":"like"];$("sheet-like").setAttribute("aria-pressed",String(liked));
    $("sheet-name").textContent=name(p);$("sheet-description").textContent=p.description?.[lang()]??"";
    if(reset){$("sheet-image").hidden=false;$("sheet-image").src="../"+p.image;variant.replaceChildren();}
    if(reset||variant.options.length!==(p.variants?.length??0)+1){
      variant.replaceChildren();if(p.variants?.length){const opt=el("option",t("flavor"));opt.value="";variant.append(opt);for(const v of p.variants){const o=el("option",name(v));o.value=v.id;variant.append(o);}}
    }else if(p.variants?.length){variant.options[0].textContent=t("flavor");p.variants.forEach((v,i)=>{variant.options[i+1].textContent=name(v);});}
    $("sheet-variant-label").hidden=!p.variants?.length;
    $("sheet-quantity").value=String(quantity);$("sheet-price").textContent=money(Math.round(p.price*100)*quantity);
    $("sheet-minus").disabled=busy||quantity<=1;$("sheet-plus").disabled=busy||quantity>=99;
    variant.disabled=busy;add.disabled=busy||Boolean(p.variants?.length&&!variant.value);
    $("sheet-status").textContent=sheetMessage?t(sheetMessage):"";
  }
  function open(p,b){if(busy)return;selected=p;quantity=1;sheetMessage="";opener=b;renderSheet(true);sheet.showModal();engagement.recordView(p.id);document.documentElement.classList.add("sheet-open");close.focus({preventScroll:true});safe(()=>telegram?.BackButton?.show());}
  $("sheet-image").addEventListener("error",()=>{$("sheet-image").hidden=true;});
  close.addEventListener("click",()=>sheet.close());
  sheet.addEventListener("click",e=>{if(e.target===sheet)sheet.close();});
  sheet.addEventListener("close",()=>{document.documentElement.classList.remove("sheet-open");opener?.focus({preventScroll:true});if(screen==="home")renderPersonal();safe(()=>{if(screen==="home")telegram?.BackButton?.hide();});});
  let startY;
  close.addEventListener("pointerdown",e=>{startY=e.clientY;close.setPointerCapture?.(e.pointerId);});
  close.addEventListener("pointerup",e=>{if(startY!==undefined&&e.clientY-startY>48)sheet.close();startY=undefined;});
  close.addEventListener("pointercancel",()=>{startY=undefined;});
  $("sheet-minus").addEventListener("click",()=>{quantity=Math.max(1,quantity-1);renderSheet();});
  $("sheet-plus").addEventListener("click",()=>{quantity=Math.min(99,quantity+1);renderSheet();});
  variant.addEventListener("change",()=>renderSheet());
  function announce(key){lastMessage=key;status.textContent=t(key);}
  function animateCart(){shortcut.classList.remove("cart-bump");requestAnimationFrame(()=>requestAnimationFrame(()=>shortcut.classList.add("cart-bump")));safe(()=>telegram?.HapticFeedback?.notificationOccurred("success"));}
  document.addEventListener("visibilitychange",()=>{if(document.hidden)video.pause();});
  async function mutate(fn){
    if(busy)return false;
    busy=true;generation++;renderSheet();renderCart();
    try{
      const result=await transactStoredOrderDraft(fn,ids,{origin:"telegram-fluid"});
      if(!result.applied){announce("limit");sheetMessage="limit";return false;}
      draft=result.draft;return true;
    }catch{announce("error");sheetMessage="error";return false;}
    finally{busy=false;renderSheet();renderCart();}
  }
  add.addEventListener("click",async()=>{
    if(!selected||busy||add.disabled)return;
    const item={id:selected.id,quantity:1,...(selected.variants?.length?{variant:variant.value}:{})};
    const pair=promoPairProducts(pairIndex,selected.id);
    const items=pair ? pair.map(p=>({id:p.id,quantity:1})) : [item];
    if(await mutate(d=>addOrderGroup(d,items,quantity,ids))){announce("added");sheet.close();animateCart();}
  });
  function renderCart(){
    const conflict=getOrderStorageState().legacyConflict;
    cart.replaceChildren();let count=0,total=0;
    let priced;
    if(draft?.groups?.length&&!conflict){
      try{priced=quoteOrderTicket(draft,lang());}catch{total=null;}
      let line=0;
      for(const group of draft.groups){
        const row=el("div",undefined,"fluid-cart-row");
        const label=group.items.map(i=>{const p=index.get(i.id);const v=p?.variants?.find(v=>v.id===i.variant);return name(p)+(v?" · "+name(v):"")+(i.quantity>1?" × "+i.quantity:"");}).join(" + ");
        const text=el("div",undefined,"cart-description");
        text.append(el("strong",label));
        if(priced) text.append(el("span",money(priced.groups[line].lineTotalMinor)));
        line++;
        row.append(text);
        const controls=el("div",undefined,"fluid-stepper");
        for(const [delta,mark] of [[-1,"−"],[1,"+"]]){
          const b=el("button",mark);b.type="button";b.disabled=busy;b.setAttribute("aria-label",mark+" "+label);
          b.addEventListener("click",()=>void mutate(d=>{const g=d.groups.find(g=>g.id===group.id);return updateOrderGroupQuantity(d,group.id,(g?.quantity??0)+delta,ids);}));
          if(delta===1)controls.append(el("span",String(group.quantity)));controls.append(b);
        }
        row.append(controls);cart.append(row);
        count+=group.items.reduce((n,i)=>n+i.quantity*group.quantity,0);
      }
      total=priced?.totalMinor??null;
    }else cart.append(el("p",conflict?t("error"):t("cartEmpty")));
    checkout.updateCart(priced ? draft : null);
    lastCount=count;$("fluid-count").textContent=String(count);
    $("fluid-short-total").textContent=total===null?"":money(total);
    $("fluid-cart-total").textContent=count&&total!==null?t("total")+": "+money(total):"";
    shortcut.hidden=screen==="cart"||count===0;
  }
  async function syncCart(){
    const seq=++generation;
    try{const next=await readLatestStoredOrderDraft(ids);if(seq===generation&&!busy){draft=next;renderCart();}}
    catch{if(seq===generation){draft=null;announce("error");renderCart();}}
  }
  // Existing shared-storage recovery UI, not a second cart.
  createOrderStorageNotice({owner:cart,validIds:ids,getLanguage:lang,getProduct:id=>index.get(id),onResolved:syncCart});
  window.addEventListener("robys:order-change",()=>{if(!busy)void syncCart();});
  window.addEventListener("storage",e=>{engagement.sync(e.key);if(screen==="home"&&!sheet.open)renderPersonal();if(!busy)void syncCart();});
  window.addEventListener("pageshow",()=>void syncCart());
  show(urlScreen());void syncCart();
  return {renderLanguage(){if(screen==="menu")renderMenu();if(screen==="home")renderPersonal();if(screen==="smart")renderPairs();if(sheet.open)renderSheet();renderCart();status.textContent=lastMessage?t(lastMessage):"";}};
}
