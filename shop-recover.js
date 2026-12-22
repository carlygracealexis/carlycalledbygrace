(() => {
 "use strict";
 if(!["1","2"].includes(new URLSearchParams(location.search).get("shopTest")))return;
 const API="https://us-central1-ccbg-digital-shop.cloudfunctions.net/shopSandbox";
 const STORE="ccbg-shop-sandbox-receipts-v1", form=document.querySelector("#recover"), code=document.querySelector("#code");
 const status=document.querySelector("#status"), download=document.querySelector("#download");
 const backup=document.querySelector("#backup"), receipt=document.querySelector("#receipt");
 const regex=/^([A-Z0-9]{10,32})\.([A-Za-z0-9_-]{43})$/;
 let active, busy=false, downloading=false, saveURL, cleanupTimer;
 const fragment=location.hash.slice(1);
 if(fragment)history.replaceState(null,"",location.pathname+location.search);
 if(!regex.test(fragment)&&fragment)status.textContent="That recovery code is invalid.";
 else if(fragment){code.value=fragment;showReceipt(fragment);}
 function showReceipt(value){
  receipt.value=location.origin+location.pathname+"?shopTest=1#"+value;
  backup.hidden=false;
 }
 function newClaim(){
  return btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))))
   .replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");
 }
 async function post(path,body){
  const res=await fetch(API+path,{method:"POST",mode:"cors",redirect:"error",credentials:"omit",cache:"no-store",
   headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
  if(!res.ok)throw Error("Unavailable");
  return res.json();
 }
 function list(){
  const ul=document.querySelector("#receipts");ul.replaceChildren();
  try{
   const rows=Object.values(JSON.parse(localStorage.getItem(STORE)||"{}"));
   for(const row of rows.reverse()){
    const value=row.orderId+"."+row.recoverySecret;
    if(!regex.test(value))continue;
    const li=document.createElement("li"),b=document.createElement("button");
    b.type="button";b.textContent=(row.paid?"Recover":"Check pending")+" · "+(row.sku||"Music")+" · "+row.orderId;
    b.addEventListener("click",()=>{code.value=value;showReceipt(value);status.textContent="Select Recover test download.";});
    li.append(b);ul.append(li);
   }
  }catch{}
  document.querySelector("#saved").hidden=!ul.children.length;
 }
 const save=document.querySelector("#save-file");
 function clearFile(){
  if(saveURL)URL.revokeObjectURL(saveURL);
  saveURL=undefined;save.removeAttribute("href");save.hidden=true;
  clearTimeout(cleanupTimer);
 }
 function expired(){
  clearFile();download.hidden=true;
  status.textContent="This download expired. Recover again for a new 15-minute download.";
 }
 async function deliver(){
  if(downloading)return;
  if(!active||Date.now()>=active.expiry){expired();return;}
  const grant=active;
  downloading=true;download.disabled=true;form.querySelector("button").disabled=true;
  status.textContent="Retrieving your verified test file…";
  clearFile();
  try{
   // A no-referrer HTML form navigation may send Origin: null. Explicit
   // CORS fetch preserves the site's Origin and lets us report actual errors.
   const res=await fetch(API+"/download",{method:"POST",mode:"cors",redirect:"error",credentials:"omit",cache:"no-store",
     headers:{"Content-Type":"application/json"},body:JSON.stringify({orderId:grant.orderId,claim:grant.claim,grantId:grant.grantId})});
   if(res.status===410){expired();return;}
   if(!res.ok)throw Error("Download unavailable");
   const type=(res.headers.get("Content-Type")||"").split(";")[0].toLowerCase();
   if(!["audio/wav","application/zip"].includes(type))throw Error("Unexpected file type");
   const blob=await res.blob();
   if(blob.size<1||blob.size>1048576||active!==grant||Date.now()>=grant.expiry){expired();return;}
   const ext=type==="application/zip"?"zip":"wav";
   const title=String(grant.title||"CCBG").replace(/[^a-z0-9 -]/gi,"").slice(0,100).trim()||"CCBG";
   saveURL=URL.createObjectURL(blob);
   save.href=saveURL;save.download=title+" - Sandbox Download Test."+ext;save.hidden=false;
   cleanupTimer=setTimeout(expired,Math.max(0,grant.expiry-Date.now()));
   status.textContent="Original Sandbox payment verified. Test file ready ("+Math.ceil(blob.size/1024)+" KB). If it does not save automatically, click Save test file below.";
   save.click();
  }catch{
   status.textContent="The test file could not be downloaded. Click Download test file again to retry. No new payment was made.";
  }finally{downloading=false;download.disabled=false;form.querySelector("button").disabled=false;}
 }
 save.addEventListener("click",e=>{if(!active||Date.now()>=active.expiry||!saveURL){e.preventDefault();expired();}});
 download.addEventListener("click",deliver);
 form.addEventListener("submit",async e=>{
  e.preventDefault();if(busy||downloading)return;
  const match=regex.exec(code.value.trim());if(!match){status.textContent="Enter a valid private recovery code.";return;}
  const [,orderId,recoverySecret]=match;
  busy=true;download.hidden=true;clearFile();active=null;form.querySelector("button").disabled=true;
  status.textContent="Checking the original Sandbox payment…";
  try{
   // If checkout was interrupted, only the original browser has the initial
   // claim. Resume a pending verified capture, never create another order.
   let rows={},pending;
   try{rows=JSON.parse(localStorage.getItem(STORE)||"{}");pending=rows[orderId];}catch{}
   if(pending&&!pending.paid&&pending.recoverySecret===recoverySecret&&pending.claim){
    try{const settled=await post("/capture",{orderId,claim:pending.claim,recoverySecret});
     if(settled.status==="COMPLETED"){rows[orderId]={...pending,paid:true,claim:undefined};localStorage.setItem(STORE,JSON.stringify(rows));list();}
    }catch{} // recover still handles an already settled order if capture expiry passed.
   }
   const claim=newClaim(),grantId=crypto.randomUUID();
   const r=await post("/recover",{orderId,recoverySecret,claim,grantId});
   if(r.mode!=="sandbox"||r.status!=="COMPLETED"||!Number.isFinite(r.expiresAt)||r.expiresAt<=Date.now())throw Error("Unavailable");
   active={orderId,claim,grantId,expiry:r.expiresAt,title:r.title};
   status.textContent="Original Sandbox payment verified. Downloading your test file; the new download expires in 15 minutes.";
   showReceipt(match[0]);download.hidden=false;await deliver();
  }catch{status.textContent="Recovery unavailable. Check the private code and that the original test payment completed. No new payment was made.";}
  finally{busy=false;form.querySelector("button").disabled=false;}
 });
 document.querySelector("#copy").addEventListener("click",async ()=>{
  try{await navigator.clipboard.writeText(receipt.value);status.textContent="Recovery link copied. Keep it private.";}catch{receipt.select();status.textContent="Copy the selected link and keep it private.";}
 });
 list();
})();
