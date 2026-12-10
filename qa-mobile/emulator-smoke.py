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
def find(label,timeout=45):
    end=time.monotonic()+timeout
    while time.monotonic()<end:
        try:
            root=tree()
            for n in root.iter("node"):
                if "Unable to load script" in (n.get("text") or ""):
                    raise AssertionError("React Native bundle startup failure")
                if any(v and (v.strip().casefold() == label.casefold() or v.strip().removesuffix(" →").casefold() == label.casefold() or v.strip().casefold().endswith(" "+label.casefold())) for v in (n.get("text"), n.get("content-desc"))):
                    return n
        except (ET.ParseError,subprocess.SubprocessError): pass
        time.sleep(2)
    try:
        print("Visible UI labels:", [(n.get("text"), n.get("content-desc")) for n in tree().iter("node") if n.get("text") or n.get("content-desc")], flush=True)
    except Exception: pass
    raise AssertionError("Missing UI label: "+label)
def tap(label):
    n=find(label)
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
    tap("Dil ru"); find("Собрать заказ")
def english():
    tap("Язык en"); find("Build my order")
def menu():
    tap("Menu"); find("List view")
    # Verify a site-rendered control, not just the native toolbar.
    find("Classic menu",60)
    find("Menu in photos",60)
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
finally:
    try: capture("final")
    except Exception: pass
    try: (OUT/"ui.xml").write_bytes(ET.tostring(tree(),encoding="utf-8"))
    except Exception: pass
    try: (OUT/"logcat.txt").write_bytes(adb("logcat","-d",check=False).stdout)
    except Exception: pass
    (OUT/"results.json").write_text(json.dumps(results,ensure_ascii=False,indent=2))
    print(json.dumps(results,ensure_ascii=False,indent=2))
