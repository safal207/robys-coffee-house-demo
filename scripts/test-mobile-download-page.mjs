import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { chromium } from "playwright";
const base = "http://127.0.0.1:8080/";
const apk = "https://github.com/safal207/robys-coffee-house-demo/releases/download/robys-mobile-v1.0.0/Robys-Coffee-House.apk";
const out = ".artifacts/mobile-download-page";
await mkdir(out,{recursive:true});
const browser = await chromium.launch();
const results = [];
try {
  for (const width of [320,360,390,430]) {
    const page = await browser.newPage({viewport:{width,height:800},deviceScaleFactor:1});
    try {
      const errors = [];
      page.on("pageerror", e => errors.push(e.message));
      await page.goto(base,{waitUntil:"domcontentloaded"});
      const home = page.locator('a[href="app-download.html"]');
      assert.equal(await home.count(),1,"One homepage download link");
      assert(await home.isVisible(),"Homepage link must be visible");
      await home.click();
      await page.waitForURL("**/app-download.html");
      for (const [lang,label] of [["tr","Android uygulamasını indir (.apk)"],["en","Download for Android (.apk)"],["ru","Скачать для Android (.apk)"]]) {
        const section=page.locator("#"+lang);
        const link=section.getByRole("link",{name:label,exact:true});
        assert.equal(await link.getAttribute("href"),apk);
        assert.equal(await section.getAttribute("lang"),lang);
        await page.locator('nav a[href="#'+lang+'"]').click();
        await page.waitForURL("**/app-download.html#"+lang);
        assert(await link.isVisible(),lang+" download control is visible");
        const rect=await link.boundingBox();
        assert(rect && rect.height>=44 && rect.x>=0 && rect.x+rect.width<=width+1,"Accessible tap target");
        assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),"No horizontal overflow");
        await page.screenshot({path:out+"/"+width+"-"+lang+".png"});
      }
      assert.equal(await page.locator('a.download').count(),3);
      assert.deepEqual(errors,[]);
      results.push({width,status:"PASS",scope:"Navigation, layout and exact link target; public APK availability not verified"});
    } catch (e) {
      results.push({width,status:"FAIL",error:String(e)});
      await page.screenshot({path:out+"/"+width+"-failure.png"}).catch(()=>{});
      throw e;
    } finally {await page.close();}
  }
} finally {
  await browser.close();
  await writeFile(out+"/results.json",JSON.stringify(results,null,2));
}
