import pathlib, subprocess, time, re, xml.etree.ElementTree as ET, json
OUT=pathlib.Path("evidence"); OUT.mkdir(exist_ok=True)
PKG="com.safal207.robyscoffeehouse.mobile"
results=[]
def adb(*args,check=True):
    return subprocess.run(["adb",*args],check=check,capture_output=True,timeout=60)
def capture(name):
    (OUT/(name+".png")).write_bytes(adb("exec-out","screencap","-p").stdout)
def tree():
    adb("shell","uiautomator","dump","/sdcard/robys-ui.xml")
    return ET.fromstring(adb("exec-out","cat","/sdcard/robys-ui.xml").stdout)
def find(label,timeout=45,resource_id=False):
    end=time.monotonic()+timeout
    while time.monotonic()<end:
        try:
            root=tree()
            for n in root.iter("node"):
                if "Unable to load script" in (n.get("text") or ""):
                    raise AssertionError("React Native bundle startup failure")
                if resource_id:
                    if n.get("resource-id") == label or (n.get("resource-id") or "").endswith("/"+label):
                        assert n.get("clickable") == "true", n.attrib
                        return n
                elif any(v and v.strip().removesuffix(" →").casefold() == label.casefold() for v in (n.get("text"), n.get("content-desc"))):
                    return n
        except (ET.ParseError,subprocess.SubprocessError): pass
        time.sleep(2)
    try:
        print("Visible UI labels:", [(n.get("text"), n.get("content-desc")) for n in tree().iter("node") if n.get("text") or n.get("content-desc")], flush=True)
    except Exception: pass
    raise AssertionError("Missing UI label: "+label)
def tap(label,resource_id=False):
    n=find(label,resource_id=resource_id)
    print("Tap:",label,n.attrib,flush=True)
    x1,y1,x2,y2=map(int,re.findall(r"\d+",n.attrib["bounds"]))
    adb("shell","input","tap",str((x1+x2)//2),str((y1+y2)//2))
def step(name,fn):
    try:
        fn(); capture(name)
        results.append({"name":name,"status":"PASS"})
    except Exception as e:
        results.append({"name":name,"status":"FAIL","error":str(e)})
        raise
def install():
    p=adb("install","-r","apk/robys-test.apk")
    assert b"Success" in p.stdout,p.stdout
def launch():
    adb("shell","monkey","-p",PKG,"-c","android.intent.category.LAUNCHER","1")
    find("Siparişimi oluştur",60)
def russian():
    tap("robys-lang-ru",True); find("Собрать заказ")
def english():
    tap("robys-lang-en",True); find("Build my order")
def menu():
    tap("robys-tab-menu",True); find("List view")
    assert find("robys-tab-menu",resource_id=True).get("selected") == "true"
    # Verify a site-rendered control, not just the native toolbar.
    assert find("List",60).get("clickable") == "true"
    find("Menu in photos",60)
    find("My order: 0, 0 ₺",60)
def discover():
    tap("robys-tab-discover",True)
    find("Roby's Taste Journey | Discover the Menu",60)
    assert find("robys-tab-discover",resource_id=True).get("selected") == "true"
    tap("robys-lang-ru",True)
    find("Roby's Taste Journey | Знакомство с меню",60)
    tap("robys-lang-en",True)
    find("Roby's Taste Journey | Discover the Menu",60)
    tap("robys-tab-home",True)
    find("Build my order")
def add_espresso():
    tap("robys-tab-menu", True)
    find("My order: 0, 0 ₺", 60)
    # Scroll the actual feed, avoiding its sticky header and cart bar.
    # A WebView exposes off-screen buttons with empty or clipped bounds.
    for _ in range(12):
        root=tree()
        pane=next(n for n in root.iter("node") if n.get("class")=="android.webkit.WebView")
        left,top,right,bottom=map(int,re.findall(r"-?\d+",pane.get("bounds")))
        h=bottom-top
        assert h > 0
        for n in pane.iter("node"):
            if "+ Add to order: Espresso, 110 ₺" not in (n.get("text"),n.get("content-desc")):
                continue
            x1,y1,x2,y2=map(int,re.findall(r"-?\d+",n.get("bounds")))
            y=(y1+y2)//2
            if x2>x1 and y2>y1 and top+.24*h < y < top+.87*h:
                assert n.get("enabled")=="true" and n.get("clickable")=="true"
                adb("shell","input","tap",str((x1+x2)//2),str(y))
                find("My order: 1, 110 ₺",30)
                return
        x=str((left+right)//2)
        adb("shell","input","swipe",x,str(int(top+.77*h)),x,str(int(top+.42*h)),"620")
    raise AssertionError("Espresso add control did not become reachable")
def reload_cart():
    tap("Reload")
    find("Menu in photos",60)
    find("My order: 1, 110 ₺",60)
    tap("My order: 1, 110 ₺")
    find("Order summary")
    find("Espresso")
    find("Continue to payment at counter · 110 ₺")
def cashier():
    tap("Continue to payment at counter · 110 ₺")
    find("Sipariş numarası")
    find("Kasada ödeme bekleniyor")
    find("Espresso")
    find("110 ₺")
    find("Siparişi düzenle")
def back():
    adb("shell","input","keyevent","4")
    find("Build my order",45)
try:
    adb("logcat","-c")
    step("01-install",install)
    step("02-launch",launch)
    step("03-russian",russian)
    step("04-english",english)
    step("05-menu",menu)
    step("06-back",back)
    step("07-discover-localization",discover)
    step("08-add-espresso",add_espresso)
    step("09-cart-after-reload",reload_cart)
    step("10-cashier-display",cashier)
finally:
    try: capture("final")
    except Exception: pass
    try: (OUT/"ui.xml").write_bytes(ET.tostring(tree(),encoding="utf-8"))
    except Exception: pass
    try: (OUT/"logcat.txt").write_bytes(adb("logcat","-d",check=False).stdout)
    except Exception: pass
    (OUT/"results.json").write_text(json.dumps(results,ensure_ascii=False,indent=2))
    print(json.dumps(results,ensure_ascii=False,indent=2))
