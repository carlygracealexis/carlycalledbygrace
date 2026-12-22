(() => {
 "use strict";
 // Explicit build-time activation gate. Change only in a separately approved release.
 const BUILD_APPROVED=false;
 const SDK="https://www.paypal.com/sdk/js";
 const STORE="ccbg-shop-live-pending-v1";
 let sdkPromise,loadedClient;
 function loadSDK(config){
  if(!window.CCBG_LIVE_API.approvedConfig(config))return Promise.reject(Error("Live checkout disabled"));
  if(sdkPromise){
   if(loadedClient!==config.clientId)return Promise.reject(Error("Checkout configuration changed; reload the page"));
   return sdkPromise;
  }
  loadedClient=config.clientId;
  sdkPromise=new Promise((resolve,reject)=>{
   const url=new URL(SDK);
   url.search=new URLSearchParams({"client-id":config.clientId,currency:"USD",intent:"capture",components:"buttons",commit:"true"});
   const script=document.createElement("script");script.src=url.href;script.dataset.namespace="ccbgPayPalLive";script.async=true;
   const done=()=>{clearTimeout(timer);script.onload=script.onerror=null};
   const fail=()=>{done();script.remove();reject(Error("PayPal unavailable"))};
   const timer=setTimeout(fail,12000);
   script.onerror=fail;script.onload=()=>{const pp=window.ccbgPayPalLive;if(typeof pp?.Buttons==="function"){done();resolve(pp)}else fail()};
   document.head.append(script);
  }).catch(e=>{sdkPromise=null;loadedClient=null;throw e});
  return sdkPromise;
 }
 function makeLiveController(root,{approved=BUILD_APPROVED}={}){
  // Neither the public query string nor a test-mode visit can activate live checkout.
  if(approved!==true||new URLSearchParams(window.location.search).has("shopTest"))return null;
  const api=window.CCBG_LIVE_API;if(!api)return null;
  const section=document.createElement("section");section.id="ipod-live-checkout";section.className="ipod-test-checkout";section.hidden=true;
  const button=(name,text)=>{const b=document.createElement("button");b.type="button";b.id=name;b.className="ipod-buy";b.textContent=text;return b};
  const buy=button("ipod-buy-live","Buy"),retry=button("ipod-retry-live","Verify previous purchase"),mount=document.createElement("div"),status=document.createElement("p"),recover=document.createElement("a");
  buy.hidden=true;retry.hidden=true;mount.hidden=true;mount.id="paypal-live-buttons";
  status.id="paypal-live-status";status.setAttribute("role","status");status.setAttribute("aria-live","polite");
  recover.href="./shop-recover.html";recover.rel="noreferrer";recover.textContent="Recover a previous purchase";
  section.append(buy,retry,status,mount,recover);root.append(section);
  let selected,config,active,busy=false,opening=false,rendered=false;
  function readPending(){
   try{
    const p=JSON.parse(sessionStorage.getItem(STORE)||"null");
    if(p&&api.SKU.test(p.sku||"")&&api.CLAIM.test(p.claim||"")&&/^[a-f0-9-]{36}$/i.test(p.attempt||"")&&
     (p.orderId===undefined||api.ID.test(p.orderId)))return p;
   }catch{}
   return null;
  }
  active=readPending();
  function remember(p){
   sessionStorage.setItem(STORE,JSON.stringify(p));active=p;
  }
  function selectable(t){
   return t&&api.SKU.test(t.sku||"")&&!t.sandboxOnly&&t.currency==="USD"&&Number.isSafeInteger(t.priceCents)&&t.priceCents>0;
  }
  function update(){
   if(!config){buy.hidden=true;mount.hidden=true;retry.hidden=!active?.orderId;section.hidden=!active?.orderId;return}
   section.hidden=false;retry.hidden=!active?.orderId;
   const match=selectable(selected)&&(!active||active.sku===selected.sku);
   buy.hidden=!match;
   if(match)buy.textContent="Buy · "+new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"}).format(selected.priceCents/100);
   if(active&&active.sku!==selected?.sku){mount.hidden=true;status.textContent="A previous checkout needs verification. Check that payment before starting a different purchase."}
  }
  async function refresh(){
   try{
    const r=await api.post("/config",{});
    config=api.approvedConfig(r)?r:null;
   }catch{config=null}
   update();return config;
  }
  async function create(){
   if(busy||!selectable(selected)||active&&active.sku!==selected.sku)throw Error("Checkout unavailable");
   const stableSKU=selected.sku,gate=await refresh();
   if(!gate||!selectable(selected)||selected.sku!==stableSKU||loadedClient!==gate.clientId)throw Error("Checkout unavailable");
   busy=true;try{
    // Keep the same attempt through network uncertainty. Never repeat a charge by minting a second order.
    if(!active)remember({sku:stableSKU,attempt:crypto.randomUUID(),claim:api.randomClaim()});
    if(active.orderId)return active.orderId;
    const result=await api.post("/create",{sku:active.sku,attempt:active.attempt,claim:active.claim});
    if(typeof result?.orderId!=="string"||!api.ID.test(result.orderId))throw Error("Order unavailable");
    remember({...active,orderId:result.orderId});update();return active.orderId;
   }finally{busy=false}
  }
  async function finish(orderId){
   if(busy||!active?.orderId||active.orderId!==orderId)return;
   busy=true;buy.disabled=true;retry.disabled=true;
   status.textContent="Verifying your payment. Please do not pay again.";
   try{
    const r=await api.post("/capture",{orderId:active.orderId,claim:active.claim});
    if(r?.status!=="COMPLETED"||r.mode!=="production"||!api.CLAIM.test(r.recoverySecret||""))throw Error("Verification incomplete");
    const link=api.receiptLink(active.orderId,r.recoverySecret);
    sessionStorage.removeItem(STORE);active=null;
    // Put no recovery key into checkout DOM or persistent local storage. Transfer
    // directly to the first-party recovery page, which immediately removes the fragment.
    window.location.replace(link);
   }catch{status.textContent="We could not finish verifying this payment. Check your receipt email or select Verify previous purchase. Do not make another payment."}
   finally{busy=false;buy.disabled=false;retry.disabled=false;update()}
  }
  buy.addEventListener("click",async()=>{
   if(opening||busy||!selectable(selected))return;
   opening=true;
   try{
    const gate=await refresh();if(!gate){status.textContent="Checkout is not available.";return}
    if(active&&active.sku!==selected.sku)return;
    mount.hidden=false;
    if(rendered)return;
    status.textContent="Loading secure PayPal checkout…";
    const pp=await loadSDK(gate);
    const buttons=pp.Buttons({
     fundingSource:pp.FUNDING.PAYPAL,
     style:{layout:"vertical",color:"silver",shape:"rect",label:"paypal"},
     createOrder:()=>create(),
     onApprove:data=>finish(data.orderID),
     onCancel:()=>{status.textContent="Checkout closed. If you approved a payment, verify the existing purchase or check your receipt email."},
     onError:()=>{status.textContent="Checkout could not finish. Check your receipt email or verify the existing purchase before paying again."}
    });
    if(!buttons.isEligible())throw Error("PayPal unavailable");
    await buttons.render(mount);rendered=true;status.textContent="Review and approve your purchase in PayPal.";
   }catch{mount.replaceChildren();mount.hidden=true;status.textContent="PayPal could not load. Try again later."}
   finally{opening=false}
  });
  retry.addEventListener("click",()=>{if(active?.orderId)finish(active.orderId)});
  const ready=refresh();
  return {ready,select(track){selected=track;update();return !!(config&&selectable(track)&&(!active||active.sku===track.sku))}};
 }
 // Normal deployed/default code does not mount, request configuration, load any SDK or create orders.
 window.CCBG_IPOD_LIVE=root=>makeLiveController(root,{approved:BUILD_APPROVED});
})();
