(() => {
 "use strict";
 const API="https://us-central1-ccbg-digital-shop.cloudfunctions.net/shopLive";
 const BUCKET="ccbg-digital-shop.firebasestorage.app";
 const SIGNER="shop-live-runtime@ccbg-digital-shop.iam.gserviceaccount.com";
 const SANDBOX_ID="AXpnOuIWPj18v3zR7M4Iiz8Ua7QdKpHBKW7gAw_IVUXJ3SsQYKNv87_jRYjMSZ1fRFt08YT4l83gmval";
 const ID=/^[A-Z0-9]{10,32}$/;
 const CLAIM=/^[A-Za-z0-9_-]{43}$/;
 const SKU=/^CCBG-MUS-[0-9]{4}$/;
 const RECEIPT=/^([A-Z0-9]{10,32})\.([A-Za-z0-9_-]{43})$/;
 function invalid(){throw Error("Secure download unavailable");}
 function approvedConfig(r){
  return r?.mode==="production"&&r.enabled===true&&r.approved===true&&r.currency==="USD"&&typeof r.clientId==="string"&&
   /^[A-Za-z0-9_-]{40,120}$/.test(r.clientId)&&r.clientId!==SANDBOX_ID;
 }
 async function post(path,body={}){
  if(!["/config","/create","/capture","/recover","/download"].includes(path))throw Error("Invalid checkout request");
  const r=await fetch(API+path,{method:"POST",mode:"cors",redirect:"error",credentials:"omit",cache:"no-store",referrerPolicy:"no-referrer",
   headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
  if(!r.ok)throw Error("Checkout unavailable");
  return r.json();
 }
 function signedDownload(r,now=Date.now()){
  if(r?.status!=="COMPLETED"||r.mode!=="production"||!SKU.test(r.sku||"")||
   !Number.isSafeInteger(r.expiresAt)||r.expiresAt<=now||r.expiresAt>now+301000||
   typeof r.downloadUrl!=="string"||r.downloadUrl.length>8192||
   /[\u0000-\u0020\u007f]/.test(r.downloadUrl))invalid();
  const u=new URL(r.downloadUrl);
  if(u.protocol!=="https:"||u.hostname!=="storage.googleapis.com"||u.host!=="storage.googleapis.com"||u.username||u.password||u.hash||
   !r.downloadUrl.startsWith("https://storage.googleapis.com/"))invalid();
  // Check raw path before URL normalization, then decode path segments individually.
  const rawPath=r.downloadUrl.slice("https://storage.googleapis.com".length).split("?")[0];
  if(rawPath!==u.pathname)invalid();
  const seg=u.pathname.split("/").map(s=>decodeURIComponent(s));
  if(seg.length!==5||seg[0]!==""||seg[1]!==BUCKET||seg[2]!=="private-music"||seg[3]!==r.sku)invalid();
  const file=seg[4],isZip=file==="collection.zip";
  if(!isZip&&file!=="master.mp3"&&!(file==="Break the Jar.mp3"&&r.sku==="CCBG-MUS-0001"))invalid();
  const p=u.searchParams;
  const allowed=new Set(["generation","X-Goog-Algorithm","X-Goog-Credential","X-Goog-Date","X-Goog-Expires","X-Goog-SignedHeaders","X-Goog-Signature","response-content-disposition","response-content-type"]);
  for(const k of p.keys())if(!allowed.has(k)||p.getAll(k).length!==1)invalid();
  for(const k of allowed)if(!p.has(k))invalid();
  const date=p.get("X-Goog-Date"),d=/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/.exec(date||"");
  if(!d)invalid();
  const issued=Date.parse(d[1]+"-"+d[2]+"-"+d[3]+"T"+d[4]+":"+d[5]+":"+d[6]+"Z");
  const ttl=Number(p.get("X-Goog-Expires"));
  if(!Number.isFinite(issued)||issued>now+1000||!/^\d{1,3}$/.test(p.get("X-Goog-Expires"))||
   !Number.isSafeInteger(ttl)||ttl<1||ttl>300||issued+ttl*1000<=now||issued+ttl*1000>now+301000||
   Math.abs((issued+ttl*1000)-r.expiresAt)>2000)invalid();
  if(p.get("X-Goog-Algorithm")!=="GOOG4-RSA-SHA256"||p.get("X-Goog-SignedHeaders")!=="host"||
   p.get("X-Goog-Credential")!==SIGNER+"/"+date.slice(0,8)+"/auto/storage/goog4_request"||
   !/^([a-fA-F0-9]{2}){128,512}$/.test(p.get("X-Goog-Signature")||"")||
   !/^[1-9][0-9]{0,24}$/.test(p.get("generation")||""))invalid();
  const ext=isZip?"zip":"mp3";
  if(p.get("response-content-type")!==(isZip?"application/zip":"audio/mpeg")||
   !(new RegExp('^attachment; filename="[a-zA-Z0-9 -]{1,90}\\.'+ext+'"$')).test(p.get("response-content-disposition")||""))invalid();
  // Preserve the original signed bytes; do not rebuild or log the URL.
  return {url:r.downloadUrl,expiresAt:r.expiresAt};
 }
 function randomClaim(){return btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"")}
 function receiptLink(orderId,secret){
  if(!ID.test(orderId||"")||!CLAIM.test(secret||""))throw Error("Private receipt unavailable");
  return "https://carlycalledbygrace.com/shop-recover.html#"+orderId+"."+secret;
 }
 const exported={approvedConfig,post,signedDownload,randomClaim,receiptLink,RECEIPT,ID,CLAIM,SKU};
 if(typeof module==="object"&&module.exports)module.exports=exported;
 else window.CCBG_LIVE_API=Object.freeze(exported);
})();
