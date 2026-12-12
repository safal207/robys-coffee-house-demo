import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { chromium } from "playwright";
const base = "http://127.0.0.1:8080/";
const apk = "https://github.com/safal207/robys-coffee-house-demo/releases/download/robys-mobile-v1.0.0/Robys-Coffee-House.apk";
const out = ".artifacts/mobile-download-page";
const labels = { tr:"Android uygulamasını indir (.apk)", en:"Download for Android (.apk)", ru:"Скачать для Android (.apk)" };
await mkdir(out,{recursive:true});
const browser = await chromium.launch();
const results = [];
try {
  for (const width of [320,360,390,430]) {
    const page = await browser.newPage({viewport:{width,height:800},deviceScaleFactor:1,isMobile:true,hasTouch:true});
    try {
      const errors = [];
      page.on("pageerror", e => errors.push(e.message));
      await page.route("https://**/*",route=>route.abort());
      for (const [lang,label] of Object.entries(labels)) {
        await page.goto(base+"?lang="+lang,{waitUntil:"domcontentloaded"});
        const home = page.locator("#android-download");
        assert.equal(await home.count(),1,"One homepage download link");
        await page.waitForFunction(l=>document.querySelector("#android-download").hash==="#"+l,lang);
        await home.tap();
        await page.waitForURL("**/app-download.html#"+lang);
        const section=page.locator('section[lang="'+lang+'"]');
        const link=section.getByRole("link",{name:label,exact:true});
        assert.equal(await link.getAttribute("href"),apk);
        assert.equal(await page.locator(".download:visible").count(),1);
        assert.doesNotMatch(await page.locator("body").innerText(),/QR/i);
        for (const target of [link,section.locator(".web"),...await page.locator("nav a").all()]) {
          const rect=await target.boundingBox();
          assert(rect && rect.height>=44 && rect.width>=44 && rect.x>=0 && rect.x+rect.width<=width+1,"Accessible tap target");
        }
        assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),"No horizontal overflow");
        await page.locator(".hero").evaluate(img=>img.decode());
        await page.screenshot({path:out+"/"+width+"-"+lang+".png"});
        for (const next of Object.keys(labels)) {
          await page.locator('nav a[href="#'+next+'"]').tap();
          await page.waitForURL("**/app-download.html#"+next);
          assert.equal(await page.locator('section:visible').getAttribute("lang"),next);
        }
        await page.locator('nav a[href="#'+lang+'"]').tap();
        await section.locator('.web').tap();
        await page.waitForURL("**/menu-feed.html?view=feed&lang="+lang);
        await page.waitForFunction(l=>document.documentElement.lang===l && document.querySelector(".feed-card"),lang);
        results.push({width,lang,status:"PASS",scope:"Navigation, layout, APK target and web menu. No APK downloaded."});
      }
      assert.deepEqual(errors,[]);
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
