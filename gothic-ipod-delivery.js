(() => {
 "use strict";
 // Leave off until secure Sandbox backend deployment and acceptance checks.
 const mode = new URLSearchParams(window.location.search).get("shopTest");
 const ENABLE_SANDBOX_DELIVERY = mode === "1" || mode === "2";
 const RECOVERY = mode === "2";
 const STORE="ccbg-shop-sandbox-receipts-v1";
 const API="https://us-central1-ccbg-digital-shop.cloudfunctions.net/shopSandbox";
 function newClaim(){
  return btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))))
   .replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");
 }
 async function post(path,body){
  const res=await fetch(API+path,{method:"POST",mode:"cors",redirect:"error",credentials:"omit",cache:"no-store",
   headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
  if(!res.ok)throw Error("Sandbox operation unavailable");
  return res.json();
 }
 window.CCBG_MUSIC_DELIVERY=(root,status)=>{
  if(!ENABLE_SANDBOX_DELIVERY)return null;
  let active,busy=false,expiry=0;
  function remember(receipt){
   const prior=JSON.parse(localStorage.getItem(STORE)||"{}");
   prior[receipt.orderId]=receipt;
   localStorage.setItem(STORE,JSON.stringify(prior));
  }
  const recoveryLink=document.createElement("a");
  if(RECOVERY){
   recoveryLink.href="./shop-recover.html?shopTest=1";
   recoveryLink.className="ipod-buy";
   recoveryLink.textContent="Recover a previous test purchase";
   recoveryLink.rel="noreferrer";
   root.append(recoveryLink);
  }
  const button=document.createElement("button");
  button.type="button";
  button.textContent="Download test file again";
  button.className="ipod-buy";
  button.hidden=true;
  status.after(button);
  if(RECOVERY)button.after(recoveryLink);
  const target=document.createElement("iframe");
  target.name="ccbg-test-download-"+crypto.randomUUID();
  target.title="Sandbox delivery";
  target.hidden=true;
  root.append(target);
  function download(){
   if(!active||Date.now()>=expiry){
    button.hidden=true;
    status.textContent="This Sandbox download has expired.";
    return;
   }
   const form=document.createElement("form");
   form.method="POST";
   form.action=API+"/download";
   form.target=target.name;
   form.hidden=true;
   for(const [name,value] of Object.entries({orderId:active.orderId,claim:active.claim})){
    const input=document.createElement("input");
    input.type="hidden";input.name=name;input.value=value;form.append(input);
   }
   root.append(form);form.submit();form.remove();
  }
  async function finish(){
   if(!active||busy)return;
   busy=true;
   button.hidden=true;
   status.textContent="Verifying the Sandbox payment…";
   try{
    const r=await post("/capture",{orderId:active.orderId,claim:active.claim,...(RECOVERY?{recoverySecret:active.recoverySecret}:{})});
    if(r.status!=="COMPLETED"||r.mode!=="sandbox"||!Number.isFinite(r.expiresAt)||r.expiresAt<=Date.now())
     throw Error("Unverified payment");
    expiry=r.expiresAt;
    if(RECOVERY){
     try{remember({...active,paid:true,claim:undefined});}catch{}
     recoveryLink.href="./shop-recover.html?shopTest=1#"+active.orderId+"."+active.recoverySecret;
     recoveryLink.textContent="Save or recover this test purchase";
    }
    status.textContent="Sandbox payment verified. Your test file downloads automatically and is available for up to 15 minutes. No song or real payment.";
    button.textContent="Download test file again";
    button.hidden=false;
    download();
   }catch{
    status.textContent="Sandbox verification couldn’t finish. Retry verification before making another test payment.";
    button.textContent="Retry verification";
    button.hidden=false;
   }finally{busy=false;}
  }
  button.addEventListener("click",()=>expiry?download():finish());
  return {
   async create(sku){
    if(busy)throw Error("Verification already running");
    active=null;expiry=0;button.hidden=true;
    const claim=newClaim(),attempt=crypto.randomUUID(),recoverySecret=RECOVERY?newClaim():undefined;
    if(RECOVERY){
     // Do not start a payable order if the browser cannot retain its recovery receipt.
     const probe=STORE+"-probe";
     localStorage.setItem(probe,"1");localStorage.removeItem(probe);
    }
    const r=await post("/create",{sku,attempt,claim,...(RECOVERY?{recoverySecret}:{})});
    if(typeof r.orderId!=="string"||!/^([A-Z0-9]{10,32})$/.test(r.orderId))throw Error("Sandbox order unavailable");
    active={orderId:r.orderId,claim,sku,...(RECOVERY?{recoverySecret}: {})};
    if(RECOVERY)remember(active);
    return active.orderId;
   },
   approve(data){
    if(!active||data.orderID!==active.orderId)throw Error("Unexpected Sandbox order");
    return finish();
   }
  };
 };
})();

