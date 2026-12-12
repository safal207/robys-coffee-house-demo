import assert from "node:assert/strict";
import { chromium } from "playwright";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { once } from "node:events";
import { resolve, extname } from "node:path";
const root=process.cwd();
const manifest=JSON.parse(await readFile("integrity-manifest.json","utf8"));
const paths=new Set(manifest.files.map(f=>f.path));
const mime={".html":"text/html",".js":"text/javascript",".css":"text/css",".svg":"image/svg+xml",".webp":"image/webp",".jpg":"image/jpeg",".png":"image/png",".mp4":"video/mp4"};
const server=createServer(async(req,res)=>{
  try{const u=new URL(req.url,"http://localhost");let p=u.pathname.slice(1);if(p.endsWith("/"))p+="index.html";if(!paths.has(p))throw Error("not found");
    res.writeHead(200,{"Content-Type":mime[extname(p)]??"application/octet-stream"});res.end(await readFile(resolve(root,p)));
  }catch{res.writeHead(404);res.end();}
});
server.listen(0,"127.0.0.1");await once(server,"listening");
let browser;
try{
  browser=await chromium.launch({headless:true});
  for(const width of [320,390,430]){
    const context=await browser.newContext({viewport:{width,height:844},isMobile:true,hasTouch:true,reducedMotion:"reduce"});
    const page=await context.newPage();const errors=[];
    page.on("pageerror",e=>errors.push(e.message));
    await page.route("https://telegram.org/js/telegram-web-app.js",r=>r.abort());
    const perfStart=Date.now();
    await page.goto("http://127.0.0.1:"+server.address().port+"/telegram/?lang=ru");
    await page.locator("#fluid-personal [data-personal-product]").first().waitFor();
    const initialMs=Date.now()-perfStart;
    const navStart=Date.now();
    await page.locator(".dock [data-screen=menu]").click();
    const navMs=Date.now()-navStart;
    await page.locator('[data-category="hot-coffee"]').click();
    await page.locator('[data-product="hot-coffee:cappuccino"]').click();
    await page.locator("#sheet-like").click();
    assert.equal(await page.locator("#sheet-like").getAttribute("aria-pressed"),"true");
    const addStart=Date.now();
    await page.locator("#sheet-add").click();
    await page.locator("#product-sheet").waitFor({state:"hidden"});
    await page.locator("#fluid-cart-shortcut").waitFor({state:"visible"});
    const addMs=Date.now()-addStart;
    assert.equal(await page.locator("#fluid-count").textContent(),"1");
    assert.equal(await page.locator("#fluid-short-total").textContent(),"180 ₺");
    await page.locator("#fluid-cart-shortcut").click();
    await page.locator(".fluid-cart-row").waitFor();
    await page.locator(".fluid-stepper button").last().click();
    await page.waitForFunction(()=>document.querySelector("#fluid-count").textContent==="2");
    assert.match(await page.locator("#fluid-cart-total").textContent(),/360/);
    await page.reload();
    await page.waitForFunction(()=>document.querySelector("#fluid-count").textContent==="2");
    await page.locator(".dock [data-screen=menu]").click();
    await page.locator('[data-category="cold-coffee"]').click();
    await page.locator('[data-product="cold-coffee:milkshake"]').click();
    assert.equal(await page.locator("#sheet-add").isDisabled(),true);
    await page.locator("#sheet-variant").selectOption("vanilla");
    assert.equal(await page.locator("#sheet-add").isEnabled(),true);
    await page.keyboard.press("Escape");
    await page.locator("#product-sheet").waitFor({state:"hidden"});
    await page.locator("[data-lang=en]").click();
    assert.equal(await page.locator("html").getAttribute("lang"),"en");
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    await page.locator(".dock [data-screen=home]").click();
    assert.equal(await page.locator("#fluid-dessert-video").getAttribute("preload"),"none");
    assert.equal(await page.locator("#fluid-dessert-video").getAttribute("src"),"../src/products/sets-v1/iced-san-sebastian-pairing-preview.mp4");
    assert.ok(await page.locator('[data-personal-product="hot-coffee:cappuccino"]').count());
    await page.locator('[data-screen-panel=home] [data-screen=smart]').first().click();
    await page.locator("[data-pair]").first().click();
    await page.waitForFunction(()=>document.querySelector("#fluid-count").textContent==="4");
    assert.equal(await page.evaluate(()=>performance.getEntriesByType("navigation").length),1);
    console.log("FLUID_PERF "+JSON.stringify({width,initialMs,navMs,addMs,resourceBytes:await page.evaluate(()=>performance.getEntriesByType("resource").reduce((n,r)=>n+(r.transferSize||0),0))}));
    await page.reload();
    await page.waitForFunction(()=>document.querySelector("#fluid-count").textContent==="4");
    assert.equal(await page.locator("html").getAttribute("lang"),"en");
    assert.deepEqual(errors,[]);
    await context.close();console.log("PASS fluid E2E "+width+"px");
  }
  for(const [lang,width,pair,price] of [["tr",320,"cool-lime-macaron",220],["ru",390,"iced-san-sebastian",370],["en",430,"cool-lime-macaron",220]]){
    const context=await browser.newContext({viewport:{width,height:760},isMobile:true,hasTouch:true});
    const page=await context.newPage();
    page.setDefaultTimeout(6000);
    const errors=[],writes=[];
    page.on("pageerror",err=>errors.push(err.message));
    page.on("request",r=>{if(r.method()!=="GET"||r.url().includes("/api/"))writes.push(r.url());});
    await page.route("https://telegram.org/**",r=>r.abort());
    await page.goto("http://127.0.0.1:"+server.address().port+"/telegram/?lang="+lang+"#tgWebAppVersion=8.0");
    const id="pairing-offers:"+pair+"-pairing";
    const card=page.locator('#featured-pairs [data-open-product="'+id+'"]');
    assert.equal(await card.locator("span").innerText(),price+" ₺");
    await card.tap();
    assert.equal(await page.locator("#sheet-price").textContent(),price+" ₺");
    assert.equal(await page.locator("#fluid-count").textContent(),"0");
    await page.locator("#sheet-add").tap();
    await page.locator("#fluid-cart-shortcut").tap();
    await page.locator("#show-cashier").waitFor();
    assert.equal(await page.locator("#fluid-count").textContent(),"2");
    const counter=page.locator("#cashier-preview[open]");
    for(const n of [1,2]){
      if(n===2){
        await page.locator(".fluid-stepper button").last().tap();
        await page.waitForFunction(()=>document.querySelector("#fluid-count").textContent==="4");
        await page.reload();
      }
      await page.locator("#show-cashier").tap();
      await counter.waitFor();
      assert.equal(await counter.locator(".order-ticket-total strong").innerText(),price*n+" ₺");
      assert.equal(await counter.locator(".order-counter-card").count(),2);
      assert.equal(await counter.locator(".order-ticket-status").innerText(),"Kasada ödeme bekleniyor");
      assert.equal(await counter.locator(".order-ticket-qr").count(),0);
      assert.ok(await counter.evaluate(n=>n.scrollWidth<=n.clientWidth));
      await counter.locator(".order-checkout-close").tap();
    }
    for(const count of ["2","0"]){
      await page.locator(".fluid-stepper button").first().tap();
      await page.waitForFunction(c=>document.querySelector("#fluid-count").textContent===c,count);
    }
    assert.equal(await page.locator("#show-cashier").isVisible(),false);
    await page.locator(".dock [data-screen=menu]").tap();
    await page.locator('[data-category="desserts"]').tap();
    await page.locator("#fluid-search").fill("cappuccino");
    await page.locator('[data-product="hot-coffee:cappuccino"]').waitFor();
    assert.equal(new URL(page.url()).hash,"#tgWebAppVersion=8.0");
    assert.deepEqual(writes,[]);
    assert.deepEqual(errors,[]);
    await context.close();
    console.log("PASS guest pair, cashier, edit, reload, empty, search, zero submissions",lang,width);
  }
}finally{await browser?.close();await new Promise(r=>server.close(r));}
