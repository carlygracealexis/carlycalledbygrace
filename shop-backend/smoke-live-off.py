#!/usr/bin/env python3
"""Generate/verify large synthetic fixtures. Never display signed URLs or identity tokens."""
import hashlib, json, os, pathlib, subprocess, sys, time, urllib.error, urllib.parse, urllib.request, zipfile
BUCKET="ccbg-digital-shop.firebasestorage.app"
ENDPOINT="https://us-central1-ccbg-digital-shop.cloudfunctions.net/shopLive"
FIXTURES={"CCBG-MUS-9998":("master.mp3","audio/mpeg"),"CCBG-MUS-9999":("collection.zip","application/zip")}
# Two valid reservoir-free silent MP3 frames generated from anullsrc (128 kbps, 44.1 kHz).
# Silence only, no copyrighted music or account data. Repeat to test >gen2 response size.
FRAME=bytes.fromhex("fffb9064000ff00000690000000800000d20000001000001a400000020000034800000044c414d45332e313030").ljust(417,b"\0")
PAIR=FRAME+bytes.fromhex("fffb9264"+FRAME[4:44].hex()).ljust(418,b"\0")
def digest(path):
    with path.open("rb") as f:return hashlib.file_digest(f,"sha256").hexdigest()
def generate(root):
    root.mkdir(parents=True,exist_ok=True)
    mp3=root/"master.mp3"
    mp3.write_bytes(PAIR*18000) # ~15 MB, valid silent frames
    z=root/"collection.zip"
    with zipfile.ZipFile(z,"w",compression=zipfile.ZIP_STORED) as archive:
        for i in (1,2):archive.writestr(f"{i:02d} - Synthetic Silence.mp3",PAIR*7500)
    with zipfile.ZipFile(z) as archive:assert archive.testzip() is None
    manifest={}
    for sku,(name,mime) in FIXTURES.items():
        p=root/name;assert p.stat().st_size>10*1024*1024
        manifest[sku]={"name":name,"mime":mime,"size":p.stat().st_size,"sha256":digest(p)}
    (root/"manifest.json").write_text(json.dumps(manifest))
    print("Synthetic silent MP3 and two-track ZIP generated (>10 MiB each).")
class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,*a,**kw):return None
OPENER=urllib.request.build_opener(NoRedirect)
def request(url,method="GET",headers=None,data=None):
    return OPENER.open(urllib.request.Request(url,method=method,headers=headers or {},data=data),timeout=45)
def status(url,method="GET",headers=None,data=None):
    try:
        with request(url,method,headers,data) as response:return response.status
    except urllib.error.HTTPError as error:return error.code
def assert_denied(url,method="GET",headers=None,data=None):
    assert status(url,method,headers,data) in (401,403), "Access unexpectedly allowed or denial not proven."
def checked_url(row,which,entry,client_js):
    value=row[which]["url"]
    expires=row[which]["expiresAt"]
    # Exercise the actual browser validator against real GCS SDK output, while keeping the bearer private.
    p=subprocess.run(["node","-e","const fs=require('fs'),p=JSON.parse(fs.readFileSync(0,'utf8'));require(p.file).signedDownload(p.response);"],
      input=json.dumps({"file":str(client_js.resolve()),"response":{"mode":"production","status":"COMPLETED","sku":row["sku"],"downloadUrl":value,"expiresAt":expires}}),
      text=True,capture_output=True)
    if p.returncode!=0:raise RuntimeError("Actual signed URL failed production browser validation.")
    u=urllib.parse.urlsplit(value);q=urllib.parse.parse_qs(u.query)
    assert u.scheme=="https" and u.netloc=="storage.googleapis.com"
    assert urllib.parse.unquote(u.path)=="/"+BUCKET+"/private-music/"+row["sku"]+"/"+entry["name"]
    assert q.get("generation")==[row["generation"]]
    assert expires>time.time()*1000
    return value,expires
def verify(root,client_js):
    manifest=json.loads((root/"manifest.json").read_text())
    # IAM must actually deny anonymous requests to the smoke revision before obtaining URLs.
    assert_denied(ENDPOINT+"/smoke","POST",{"Content-Type":"application/json"},b"{}")
    token=subprocess.run(["gcloud","auth","print-identity-token","--quiet"],check=True,capture_output=True,text=True).stdout.strip()
    with request(ENDPOINT+"/smoke","POST",{"Authorization":"Bearer "+token,"Content-Type":"application/json"},b"{}") as response:
        payload=json.loads(response.read(65537))
    del token
    assert payload["mode"]=="production-smoke" and payload["enabled"] is False and payload["scopeDenied"] is True
    rows=payload["fixtures"];assert len(rows)==2 and {r["sku"] for r in rows}==set(FIXTURES)
    shorts=[];longs=[]
    for row in rows:
        sku=row["sku"];entry=manifest[sku];assert row["size"]==entry["size"]
        assert row["path"]=="private-music/"+sku+"/"+entry["name"]
        anonymous="https://storage.googleapis.com/"+BUCKET+"/"+urllib.parse.quote(row["path"],safe="/")
        assert_denied(anonymous,headers={"Range":"bytes=0-0"})
        short,deadline=checked_url(row,"short",entry,client_js)
        assert status(short,headers={"Range":"bytes=0-0"})==206
        shorts.append((short,deadline))
        long,_=checked_url(row,"long",entry,client_js);longs.append((long,row,entry))
        tampered=long.replace("generation="+row["generation"],"generation=1",1)
        assert tampered!=long
        assert_denied(tampered,headers={"Range":"bytes=0-0"})
    for url,row,entry in longs:
        h=hashlib.sha256();size=0
        with request(url) as response:
            assert response.status==200 and response.headers.get_content_type()==entry["mime"]
            while True:
                chunk=response.read(1024*1024)
                if not chunk:break
                size+=len(chunk);assert size<=entry["size"];h.update(chunk)
        assert size==entry["size"] and h.hexdigest()==entry["sha256"]
        print(f'{entry["name"]}: signed download checksum and size verified ({size} bytes).')
    wait=max(0,max(deadline for _,deadline in shorts)/1000-time.time()+3)
    time.sleep(wait)
    for url,_ in shorts:assert_denied(url,headers={"Range":"bytes=0-0"})
    print("PASS: private IAM, anonymous denial, exact generation, signed MP3/ZIP hashes, expired URL denial, actual browser validator.")
    # Private verification proof contains checksums only, no URLs, IDs, or buyer data.
    (root/"smoke-passed.json").write_text(json.dumps({"version":"ccbg-off-v1","verified":True,"manifest":manifest}))
if __name__=="__main__":
    try:
        action=sys.argv[1];root=pathlib.Path(sys.argv[2])
        if action=="generate":generate(root)
        elif action=="verify":verify(root,pathlib.Path(sys.argv[3]))
        else:raise ValueError("Unknown test mode.")
    except Exception:
        print("OFF smoke check failed; no signed URL, token, or provider response displayed.",file=sys.stderr)
        sys.exit(1)
