from playwright.sync_api import sync_playwright, expect
from urllib.parse import urlencode
from pathlib import Path
import datetime, json, os, time
base=Path(__file__).resolve().parent
host="https://carlycalledbygrace.com"
api="https://us-central1-ccbg-digital-shop.cloudfunctions.net"
bucket="ccbg-digital-shop.firebasestorage.app"
order="0SB2310230432384C"
secret="A"*43
def signed():
    now=datetime.datetime.now(datetime.timezone.utc).replace(microsecond=0)
    date=now.strftime("%Y%m%dT%H%M%SZ")
    values={"generation":"123456","X-Goog-Algorithm":"GOOG4-RSA-SHA256","X-Goog-Credential":f"shop-live-runtime@ccbg-digital-shop.iam.gserviceaccount.com/{date[:8]}/auto/storage/goog4_request","X-Goog-Date":date,"X-Goog-Expires":"300","X-Goog-SignedHeaders":"host","X-Goog-Signature":"a"*512,"response-content-disposition":'attachment; filename="Break the Jar.mp3"',"response-content-type":"audio/mpeg"}
    return {"mode":"production","status":"COMPLETED","sku":"CCBG-MUS-0001","expiresAt":int(now.timestamp()*1000)+300000,"downloadUrl":f"https://storage.googleapis.com/{bucket}/private-music/CCBG-MUS-0001/Break%20the%20Jar.mp3?"+urlencode(values)}
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path=str(base.parent/"ccbg-shop-dec22/chrome/chromium"),headless=True,args=["--no-sandbox","--no-zygote","--single-process","--use-gl=angle","--use-angle=swiftshader","--in-process-gpu"],env={**os.environ,"LD_LIBRARY_PATH":str(base.parent/"ccbg-shop-dec22/chrome")})
    page=b.new_page(viewport={"width":390,"height":844},accept_downloads=True)
    requests=[];files=[];bad=[True];unexpected=[]
    def route(r):
        u=r.request.url
        if u.startswith(host+"/"):
            name=u.split("?")[0].split("/")[-1]
            if name in ["shop-recover.html","shop-recover.js","shop-recover-live.js","ccbg-live-api.js"]:
                r.fulfill(status=200,content_type="text/html" if name.endswith(".html") else "application/javascript",body=(base/name).read_text());return
            r.fulfill(status=404,body="");return
        if u.startswith(api+"/shopLive/") or u.startswith(api+"/shopSandbox/"):
            headers={"access-control-allow-origin":host,"access-control-allow-headers":"content-type","access-control-allow-methods":"POST, OPTIONS"}
            if r.request.method=="OPTIONS":r.fulfill(status=204,headers=headers);return
            assert r.request.headers.get("origin")==host
            assert "referer" not in r.request.headers
            requests.append((u.split("/")[-2],u.split("/")[-1],json.loads(r.request.post_data)))
            if u.endswith("/shopLive/download"):
                data=signed()
                if bad[0]:
                    bad[0]=False;data["downloadUrl"]=data["downloadUrl"].replace("storage.googleapis.com","attacker.test")
                r.fulfill(status=200,headers={**headers,"content-type":"application/json"},body=json.dumps(data));return
            if u.endswith("/shopSandbox/recover"):
                r.fulfill(status=200,headers={**headers,"content-type":"application/json"},body=json.dumps({"mode":"sandbox","status":"COMPLETED","title":"Sandbox Test","expiresAt":int(time.time()*1000)+900000}));return
            if u.endswith("/shopSandbox/download"):
                r.fulfill(status=200,headers={**headers,"content-type":"audio/wav"},body=b"RIFF"+b"\0"*32040);return
        if u.startswith("https://storage.googleapis.com/"+bucket+"/private-music/CCBG-MUS-0001/"):
            files.append(u);assert "referer" not in r.request.headers
            r.fulfill(status=200,headers={"content-type":"audio/mpeg","content-disposition":'attachment; filename="Break the Jar.mp3"'},body=b"ID3"+b"\0"*2048);return
        unexpected.append(u);r.fulfill(status=404,body="")
    page.route("**/*",route)
    page.goto(host+"/shop-recover.html#"+order+"."+secret)
    expect(page.locator("#status")).to_contain_text("Your receipt is ready")
    assert "#" not in page.url
    assert page.evaluate("localStorage.length===0 && sessionStorage.length===0")
    assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
    assert not requests and not files
    page.get_by_role("button",name="Download My Purchase").click()
    expect(page.locator("#status")).to_contain_text("Could not release")
    assert not files and not unexpected
    with page.expect_download() as download:page.get_by_role("button",name="Download My Purchase").click()
    assert download.value.suggested_filename=="Break the Jar.mp3"
    assert Path(download.value.path()).stat().st_size==2051
    assert requests[-1][2]=={"orderId":order,"recoverySecret":secret}
    expect(page.locator("#status")).to_contain_text("Purchase verified")
    assert page.evaluate("localStorage.length===0 && sessionStorage.length===0")
    assert page.locator("a[href^='https://storage.googleapis.com']").count()==0
    with page.expect_download() as renew:page.get_by_role("button",name="Get a new download").click()
    assert renew.value.suggested_filename=="Break the Jar.mp3"
    assert all(x[:2]==("shopLive","download") for x in requests)
    assert not unexpected
    print("PASS: clean-browser receipt, no auto-fetch, fragment removed, malicious host rejected, valid private MP3 and renewal downloaded, no referrer or persistent signed URL/secret.")
    requests.clear();files.clear();unexpected.clear()
    page.goto(host+"/shop-recover.html?shopTest=1#"+order+"."+secret)
    expect(page.locator("#backup")).to_be_visible()
    assert "#" not in page.url
    with page.expect_download() as d:page.get_by_role("button",name="Recover test download").click()
    assert d.value.suggested_filename=="Sandbox Test - Sandbox Download Test.wav"
    assert Path(d.value.path()).stat().st_size==32044
    assert all(x[0]=="shopSandbox" for x in requests)
    assert not unexpected
    print("PASS: historical Sandbox recovery fragment and WAV path unchanged; no production API call.")
    b.close()
