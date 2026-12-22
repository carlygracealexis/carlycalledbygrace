(() => {
 "use strict";
 const API="https://us-central1-ccbg-digital-shop.cloudfunctions.net/shopSandbox";
 const STORE="ccbg-shop-sandbox-receipts-v1", form=document.querySelector("#recover"), code=document.querySelector("#code");
 const status=document.querySelector("#status"), download=document.querySelector("#download");
 const backup=document.querySelector("#backup"), receipt=document.querySelector("#receipt");
 const regex=/^([A-Z0-9]{10,32})\.([A-Za-z0-9_-]{43})$/;
 let active, busy=false;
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
 const target=document.createElement("iframe");target.hidden=true;target.name="ccbg-recovery-"+crypto.randomUUID();target.title="Private test download";document.body.append(target);
 function deliver(){
  if(!active||Date.now()>=active.expiry){download.hidden=true;status.textContent="This download expired. Recover again for a new 15-minute download.";return;}
  const f=document.createElement("form");f.method="POST";f.action=API+"/download";f.target=target.name;f.hidden=true;
  for(const [name,value] of Object.entries({orderId:active.orderId,claim:active.claim,grantId:active.grantId})){const i=document.createElement("input");i.type="hidden";i.name=name;i.value=value;f.append(i);}
  document.body.append(f);f.submit();f.remove();
 }
 download.addEventListener("click",deliver);
 form.addEventListener("submit",async e=>{
  e.preventDefault();if(busy)return;
  const match=regex.exec(code.value.trim());if(!match){status.textContent="Enter a valid private recovery code.";return;}
  const [,orderId,recoverySecret]=match;
  busy=true;download.hidden=true;active=null;form.querySelector("button").disabled=true;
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
   active={orderId,claim,grantId,expiry:r.expiresAt};
   status.textContent="Original Sandbox payment verified. Downloading your test file; the new download expires in 15 minutes.";
   showReceipt(match[0]);download.hidden=false;deliver();
  }catch{status.textContent="Recovery unavailable. Check the private code and that the original test payment completed. No new payment was made.";}
  finally{busy=false;form.querySelector("button").disabled=false;}
 });
 document.querySelector("#copy").addEventListener("click",async ()=>{
  try{await navigator.clipboard.writeText(receipt.value);status.textContent="Recovery link copied. Keep it private.";}catch{receipt.select();status.textContent="Copy the selected link and keep it private.";}
 });
 list();
})();
