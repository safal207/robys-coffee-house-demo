import assert from "node:assert/strict";
import { chromium } from "playwright";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { once } from "node:events";
import { resolve, extname } from "node:path";
const root=process.cwd();
const manifest=JSON.parse(await readFile("integrity-manifest.json","utf8"));
const paths=new Set(manifest.files.map(f=>f.path));
const mime={".html":"text/html",".js":"text/javascript",".css":"text/css",".svg":"image/svg+xml",".webp":"image/webp",".jpg":"image/jpeg",".png":"image/png"};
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
    await page.goto("http://127.0.0.1:"+server.address().port+"/telegram/?lang=ru");
    await page.locator(".dock [data-screen=menu]").click();
    await page.locator('[data-category="hot-coffee"]').click();
    await page.locator('[data-product="hot-coffee:cappuccino"]').click();
    await page.locator("#sheet-add").click();
    await page.locator("#product-sheet").waitFor({state:"hidden"});
    await page.locator("#fluid-cart-shortcut").waitFor({state:"visible"});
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
    assert.deepEqual(errors,[]);
    await context.close();console.log("PASS fluid E2E "+width+"px");
  }
}finally{await browser?.close();await new Promise(r=>server.close(r));}
