(()=>{
 "use strict";
 const API="https://us-central1-ccbg-digital-shop.cloudfunctions.net/shopSandbox";
 const CLIENT="AXpnOuIWPj18v3zR7M4Iiz8Ua7QdKpHBKW7gAw_IVUXJ3SsQYKNv87_jRYjMSZ1fRFt08YT4l83gmval";
 const TOKEN=/^[A-Za-z0-9_-]{43}$/,ID=/^[A-Z0-9]{10,32}$/;
 const STORE="ccbg-sandbox-webhook-parity-pending-v1",by=id=>document.getElementById(id),status=by("status"),start=by("start"),retry=by("retry"),checkout=by("checkout");
 let ticket=location.hash.slice(1),pending,busy=false,loaded=false,polls=0,timer;
 if(ticket)history.replaceState(null,"",location.pathname+location.search);
 try{
  const saved=JSON.parse(sessionStorage.getItem(STORE)||"null");
  if(TOKEN.test(ticket)){
   if(saved?.ticket!==ticket){pending={ticket,attempt:crypto.randomUUID(),claim:btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"")};sessionStorage.setItem(STORE,JSON.stringify(pending))}
   else pending=saved;
  }else if(!ticket&&saved&&TOKEN.test(saved.ticket)&&TOKEN.test(saved.claim))pending=saved;
 }catch{}
 ticket="";
 if(!pending||!TOKEN.test(pending.ticket)||!TOKEN.test(pending.claim)){status.textContent="Use the private one-time test link provided during setup.";return}
 start.hidden=false;retry.hidden=!pending.orderId;
 status.textContent=pending.orderId?"Resume this test purchase or verify it. Do not start another payment.":"Ready for one simulated purchase.";
 async function post(path,body){
  const r=await fetch(API+path,{method:"POST",mode:"cors",redirect:"error",credentials:"omit",cache:"no-store",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
  if(!r.ok)throw Error("Sandbox operation unavailable");return r.json();
 }
 async function observe(){
  if(!pending.orderId)return;
  try{
   const p=await post("/parity-status",{orderId:pending.orderId,claim:pending.claim});
   if(p?.mode==="sandbox"&&p.webhookVerified===true&&p.receiptSent===true){
    status.textContent="PASS: PayPal webhook signature and completed capture verified. Receipt sent by the server, not your browser. Check your Gmail.";
    start.hidden=true;retry.hidden=true;checkout.hidden=true;sessionStorage.removeItem(STORE);return;
   }
  }catch{}
  if(++polls<30)timer=setTimeout(observe,2000);
  else status.textContent="Still waiting for the genuine PayPal webhook. Check your test inbox or try verification again. No new payment is needed.";
 }
 async function finish(id){
  if(busy||!pending.orderId||id!==pending.orderId)return;
  busy=true;retry.disabled=true;start.disabled=true;clearTimeout(timer);
  status.textContent="Checking Sandbox payment; no browser receipt send will run…";
  try{
   const r=await post("/capture",{orderId:id,claim:pending.claim});
   if(r?.mode!=="sandbox"||r.status!=="COMPLETED"||r.email!=="webhook-pending")throw Error("Unverified parity response");
   status.textContent="Simulated payment verified. Waiting for the genuine PayPal webhook email. You can close this tab.";
   checkout.hidden=true;start.hidden=true;retry.hidden=false;polls=0;observe();
  }catch{status.textContent="Payment not confirmed. Verify this same test purchase before attempting anything else."}
  finally{busy=false;retry.disabled=false;start.disabled=false}
 }
 retry.addEventListener("click",()=>finish(pending.orderId));
 start.addEventListener("click",async()=>{
  if(loaded||busy)return;busy=true;start.disabled=true;
  try{
   const sdk=await new Promise((resolve,reject)=>{
    const url=new URL("https://www.sandbox.paypal.com/sdk/js");
    url.search=new URLSearchParams({"client-id":CLIENT,currency:"USD",intent:"capture",components:"buttons",commit:"true"});
    const script=document.createElement("script");script.src=url.href;script.dataset.namespace="ccbgWebhookSandbox";script.async=true;
    script.onload=()=>window.ccbgWebhookSandbox?.Buttons?resolve(window.ccbgWebhookSandbox):reject(Error("Unavailable"));script.onerror=()=>reject(Error("Unavailable"));
    document.head.append(script);
   });
   const buttons=sdk.Buttons({
    fundingSource:sdk.FUNDING.PAYPAL,
    createOrder:async()=>{
     if(pending.orderId)return pending.orderId;
     const r=await post("/create",{sku:"CCBG-MUS-0001",attempt:pending.attempt,claim:pending.claim,receiptMode:"webhook-parity",parityTicket:pending.ticket});
     if(!ID.test(r?.orderId||""))throw Error("Order unavailable");
     pending.orderId=r.orderId;sessionStorage.setItem(STORE,JSON.stringify(pending));retry.hidden=false;return r.orderId;
    },
    onApprove:data=>finish(data.orderID),
    onCancel:()=>{status.textContent="Checkout closed. Verify or resume the same test purchase if needed."},
    onError:()=>{status.textContent="Sandbox checkout could not finish. Verify the existing test before paying again."}
   });
   if(!buttons.isEligible())throw Error("Sandbox unavailable");
   await buttons.render(checkout);loaded=true;start.hidden=true;status.textContent="Use your PayPal Sandbox Personal test account.";
  }catch{status.textContent="Sandbox SDK could not load. Retry this same test."}
  finally{busy=false;start.disabled=false}
 });
})();
