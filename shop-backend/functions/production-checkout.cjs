"use strict";
const {createHash,createHmac,timingSafeEqual}=require("node:crypto");
const {ShopError,verifyOrder,verifyCapture,orderPayload}=require("./checkout.cjs");
const {checkProduction}=require("./production-preflight.cjs");
const defaultCatalog=require("./products.json");
const ID=/^[A-Z0-9]{10,32}$/;
const CLAIM=/^[A-Za-z0-9_-]{43}$/;
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const SKU=/^CCBG-MUS-[0-9]{4}$/;
const HASH=/^[a-f0-9]{64}$/;
const KEY_ID=/^[A-Za-z0-9_-]{1,40}$/;
const FIVE=300000, TWO_HOURS=7200000;
const fail=(status,code)=>{throw new ShopError(status,code)};
const sha=s=>createHash("sha256").update(s).digest("hex");
const matches=(raw,expected)=>typeof raw==="string"&&CLAIM.test(raw)&&typeof expected==="string"&&HASH.test(expected)&&timingSafeEqual(Buffer.from(sha(raw),"hex"),Buffer.from(expected,"hex"));
const denied=()=>fail(403,"DOWNLOAD_NOT_AUTHORIZED");
const sameAmount=(a,s)=>a?.currency_code===s.currency&&a?.value===s.value;
function makeProductionShop({config,paypal,state,assets,receipt,keys,keyId,products=defaultCatalog,now=Date.now}){
 if(!checkProduction({...config,liveSalesEnabled:false}).readyForCredentialCheck||!KEY_ID.test(keyId||"")||
  !keys||typeof receipt!=="function"||!paypal||!state||!assets)fail(503,"LIVE_CONFIGURATION_INVALID");
 function key(id){
  if(!KEY_ID.test(id||"")||!Object.hasOwn(keys,id)||typeof keys[id]!=="string"||!CLAIM.test(keys[id]))fail(503,"RECOVERY_KEY_UNAVAILABLE");
  const secret=Buffer.from(keys[id],"base64url");if(secret.length!==32)fail(503,"RECOVERY_KEY_UNAVAILABLE");return secret;
 }
 key(keyId);
 const active=()=>config.liveSalesEnabled===true&&config.launchApproved===true;
 function enable(){if(!active())fail(503,"LIVE_SALES_DISABLED")}
 function recovery(saved){
  return createHmac("sha256",key(saved.keyId)).update("ccbg/live/recovery/v1:"+saved.orderId+":"+saved.ref).digest("base64url");
 }
 function product(sku){
  if(!SKU.test(sku||"")||!Object.hasOwn(products,sku))fail(404,"PRODUCT_UNAVAILABLE");
  const p=products[sku],kind=p.kind||"track";
  if(p.sandboxOnly||p.currency!=="USD"||!Number.isSafeInteger(p.priceCents)||p.priceCents<1||p.priceCents>999999||typeof p.title!=="string"||typeof p.artist!=="string"||
    !["track","collection"].includes(kind)||(kind==="collection"&&(!Array.isArray(p.tracks)||p.tracks.length<2||new Set(p.tracks).size!==p.tracks.length||p.tracks.some(s=>!SKU.test(s)||!Object.hasOwn(products,s)||products[s].sandboxOnly||products[s].kind==="collection"))))
   fail(404,"PRODUCT_UNAVAILABLE");
  return {sku,title:p.title,artist:p.artist,kind,value:(p.priceCents/100).toFixed(2),currency:p.currency};
 }
 async function create({sku,attempt,claim}){
  enable();if(typeof attempt!=="string"||!UUID.test(attempt)||typeof claim!=="string"||!CLAIM.test(claim))fail(400,"INVALID_REQUEST");
  const p=product(sku);
  const ref=sha("live:"+attempt).slice(0,32),claimHash=sha(claim);
  // Persist immutable SKU, cost, asset generation and claim before creating the PayPal order.
  let reservation=await state.get("attempts",ref);
  if(!reservation){
   const asset=await assets.inspect(p);
   reservation=await state.putOnce("attempts",ref,{...p,asset,ref,claimHash,keyId,merchant:config.merchantId,createdAt:now()});
  }
  if(reservation.sku!==p.sku||reservation.claimHash!==claimHash||reservation.ref!==ref||reservation.merchant!==config.merchantId)fail(409,"ORDER_CONFLICT");
  if(now()-reservation.createdAt>TWO_HOURS)fail(410,"CHECKOUT_EXPIRED");
  const existing=await state.get("attempt-orders",ref);
  if(existing){
   const saved=await state.get("orders",existing.orderId);
   if(!saved||!matches(claim,saved.claimHash)||saved.ref!==ref||saved.sku!==sku)fail(409,"ORDER_CONFLICT");
   return {orderId:saved.orderId};
  }
  const payload=orderPayload(reservation,ref);payload.purchase_units[0].description=reservation.title+" by "+reservation.artist;
  payload.purchase_units[0].payee={merchant_id:config.merchantId};
  const made=await paypal.create(payload,"new-"+ref);
  if(!ID.test(made?.id||""))fail(502,"PAYMENT_NOT_VERIFIED");
  const saved={...reservation,orderId:made.id};
  saved.recoveryHash=sha(recovery(saved));
  verifyOrder(await paypal.get(made.id),saved); // pinned merchant, never learned from response
  const stored=await state.putOnce("orders",saved.orderId,saved);
  if(stored.ref!==saved.ref||stored.claimHash!==claimHash||stored.merchant!==config.merchantId)fail(409,"ORDER_CONFLICT");
  const link=await state.putOnce("attempt-orders",ref,{orderId:saved.orderId});
  if(link.orderId!==saved.orderId)fail(409,"ORDER_CONFLICT");
  return {orderId:saved.orderId};
 }
 async function getSaved(orderId){
  if(typeof orderId!=="string"||!ID.test(orderId))denied();
  const saved=await state.get("orders",orderId);
  if(!saved||saved.orderId!==orderId||saved.merchant!==config.merchantId||typeof saved.asset!=="object")denied();
  return saved;
 }
 async function unblocked(saved,captureId){
  if(await state.get("blocked-orders",saved.orderId)||await state.get("blocked-captures",captureId))denied();
 }
 async function verifyPaid(saved,{captureExpected}={}){
  const order=await paypal.get(saved.orderId),captureId=verifyCapture(order,saved);
  if(captureExpected&&captureId!==captureExpected)denied();
  await unblocked(saved,captureId);
  const c=await paypal.getCapture(captureId);
  if(c?.id!==captureId||c.status!=="COMPLETED"||c.final_capture!==true||!sameAmount(c.amount,saved)||
    (c.supplementary_data?.related_ids?.order_id&&c.supplementary_data.related_ids.order_id!==saved.orderId)||
    (c.payee?.merchant_id&&c.payee.merchant_id!==saved.merchant))denied();
  if(await paypal.noDisputes(captureId)!==true)denied(); // unknown/disputed is not entitled
  await unblocked(saved,captureId);
  const paid=await state.putOnce("paid",saved.orderId,{captureId,verifiedAt:now()});
  if(paid.captureId!==captureId||!Number.isFinite(paid.verifiedAt))denied();
  return paid;
 }
 async function send(saved,paid){
  // Key derivation makes this callable on a verified webhook without a browser.
  // Existing idempotent sender persists email-intent/sent in the separate live prefix.
  return receipt({saved,paid,recoverySecret:recovery(saved)}).catch(()=>"retry");
 }
 async function settle(saved,{allowCapture=false,captureExpected}={}){
  if(allowCapture){
   const o=await paypal.get(saved.orderId);verifyOrder(o,saved);
   if(o.status==="APPROVED"){
    enable();if(now()-saved.createdAt>TWO_HOURS)fail(410,"CHECKOUT_EXPIRED");
    if(await state.get("blocked-orders",saved.orderId))denied();
    await assets.revalidate(saved.asset); // no charge if the promised generation is gone
    try{await paypal.capture(saved.orderId,"cap-"+saved.ref)}catch(e){if(!(e instanceof ShopError)||![409,503].includes(e.status))throw e}
   }
  }
  const paid=await verifyPaid(saved,{captureExpected});
  return {paid,email:await send(saved,paid)};
 }
 async function capture({orderId,claim}){
  const saved=await getSaved(orderId);if(!matches(claim,saved.claimHash))denied();
  const {email}=await settle(saved,{allowCapture:true});
  return {status:"COMPLETED",mode:"production",email,recoverySecret:recovery(saved)};
 }
 async function download({orderId,recoverySecret}){
  const saved=await getSaved(orderId);if(!matches(recoverySecret,saved.recoveryHash))denied();
  const paid=await verifyPaid(saved);
  const info=await assets.signProduction(saved.asset,now()+FIVE);
  await unblocked(saved,paid.captureId);
  if(typeof info?.url!=="string"||!Number.isFinite(info.expiresAt)||info.expiresAt<=now()||info.expiresAt>now()+FIVE)denied();
  return {status:"COMPLETED",mode:"production",sku:saved.sku,downloadUrl:info.url,expiresAt:info.expiresAt};
 }
 async function recover({orderId,recoverySecret}){
  const saved=await getSaved(orderId);if(!matches(recoverySecret,saved.recoveryHash))denied();
  const paid=await verifyPaid(saved);
  const email=await send(saved,paid);
  return {status:"COMPLETED",mode:"production",title:saved.title,email};
 }
 function relatedOrder(resource){return resource?.supplementary_data?.related_ids?.order_id}
 function relatedCapture(resource){
  // IDs only; no external links fetched. Refund webhooks may identify the capture via rel=up.
  const id=resource?.supplementary_data?.related_ids?.capture_id;
  if(ID.test(id||""))return id;
  for(const l of Array.isArray(resource?.links)?resource.links:[]){
   if(l?.rel!=="up"||typeof l.href!=="string")continue;
   const m=/^https:\/\/api(?:-m)?\.paypal\.com\/v2\/payments\/captures\/([A-Z0-9]{10,32})$/.exec(l.href);
   if(m)return m[1];
  }
 }
 async function webhook(headers,event,raw){
  if(!event||typeof event!=="object"||Array.isArray(event)||typeof event.event_type!=="string")denied();
  if(await paypal.verifyWebhook(headers,event,raw)!==true)denied();
  const type=event.event_type,r=event.resource||{},orderId=type.startsWith("CHECKOUT.")?r.id:relatedOrder(r);
  const block=async(kind,id)=>{if(ID.test(id||""))await state.putOnce(kind,id,{blocked:true,at:now()})};
  if(["PAYMENT.CAPTURE.REFUNDED","PAYMENT.CAPTURE.REVERSED","PAYMENT.CAPTURE.DENIED","PAYMENT.CAPTURE.DECLINED","CHECKOUT.PAYMENT-APPROVAL.REVERSED"].includes(type)){
   await block("blocked-orders",orderId);
   const id=type==="PAYMENT.CAPTURE.REFUNDED"?relatedCapture(r):r.id;
   if(!type.startsWith("CHECKOUT."))await block("blocked-captures",id);
   return {accepted:true};
  }
  if(["CUSTOMER.DISPUTE.CREATED","CUSTOMER.DISPUTE.UPDATED","CUSTOMER.DISPUTE.RESOLVED"].includes(type)){
   for(const t of Array.isArray(r.disputed_transactions)?r.disputed_transactions:[])await block("blocked-captures",t.seller_transaction_id);
   return {accepted:true}; // permanent denial until independently reviewed; no automatic restore
  }
  if(!["CHECKOUT.ORDER.APPROVED","PAYMENT.CAPTURE.COMPLETED"].includes(type)||!ID.test(orderId||""))return {accepted:true};
  const saved=await state.get("orders",orderId);
  if(!saved)return {accepted:true}; // not a purchase from this checkout
  if(saved.merchant!==config.merchantId||saved.orderId!==orderId)denied();
  if(type==="CHECKOUT.ORDER.APPROVED"&&!active())return {accepted:true}; // kill switch prevents charge
  if(type==="PAYMENT.CAPTURE.COMPLETED"&&!ID.test(r.id||""))denied();
  try{
   const {email}=await settle(saved,{allowCapture:type==="CHECKOUT.ORDER.APPROVED",captureExpected:type==="PAYMENT.CAPTURE.COMPLETED"?r.id:undefined});
   // PayPal retries non-2xx. Once the sender accepts, the durable idempotency marker stops repeats.
   if(email!=="sent")fail(503,"RECEIPT_RETRY");
  }catch(e){
   if(e instanceof ShopError&&[403,410].includes(e.status))return {accepted:true};
   throw e;
  }
  return {accepted:true};
 }
 const getConfig=()=>active()?{mode:"production",enabled:true,approved:true,clientId:config.clientId,currency:"USD"}:{mode:"production",enabled:false};
 return {create,capture,recover,download,webhook,config:getConfig};
}
module.exports={makeProductionShop};
