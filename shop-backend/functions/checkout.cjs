"use strict";

const {createHash, randomUUID, timingSafeEqual}=require("node:crypto");
const catalog=require("./products.json");
const SKU=/^CCBG-MUS-[0-9]{4}$/;
const ORDER=/^[A-Z0-9]{10,32}$/;
const CLAIM=/^[A-Za-z0-9_-]{43}$/;
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const MERCHANT=/^[A-Z0-9]{6,24}$/;
const WINDOW=15*60*1000, CHECKOUT_WINDOW=2*60*60*1000;
class ShopError extends Error {
  constructor(status, code){super(code);this.status=status;this.code=code;}
}
const fail=(status,code)=>{throw new ShopError(status,code);};
const hash=s=>createHash("sha256").update(s).digest("hex");
const money=(value,currency)=>({value,currency_code:currency});
const matched=(actual,o)=>actual?.value===o.value&&actual?.currency_code===o.currency;
const validSKU=s=>typeof s==="string"&&SKU.test(s);
const validOrder=s=>typeof s==="string"&&ORDER.test(s);
const validClaim=s=>typeof s==="string"&&CLAIM.test(s);
function verifiedClaim(raw, expected){
  return validClaim(raw)&&typeof expected==="string"&&/^[a-f0-9]{64}$/.test(expected)&&
    timingSafeEqual(Buffer.from(hash(raw),"hex"),Buffer.from(expected,"hex"));
}
const TEST_ASSET="private-shop-test/shared/download-test.wav", TEST_ZIP="private-shop-test/shared/download-test.zip";
function productFor(sku,catalog){
  if(!validSKU(sku)||!Object.hasOwn(catalog,sku))fail(404,"PRODUCT_UNAVAILABLE");
  const p=catalog[sku];
  if(!Number.isSafeInteger(p.priceCents)||p.priceCents<1||p.currency!=="USD")fail(503,"PRODUCT_UNAVAILABLE");
  // Never authorize a real /private-music object with a simulated payment.
  const kind=p.kind||"track";
  if(!["track","collection"].includes(kind)||
    (kind==="collection"&&(!Array.isArray(p.tracks)||p.tracks.length<2||new Set(p.tracks).size!==p.tracks.length||
      p.tracks.some(member=>!validSKU(member)||!Object.hasOwn(catalog,member)||catalog[member].kind==="collection"))))
    fail(503,"PRODUCT_UNAVAILABLE");
  return {sku,title:p.title,artist:p.artist,currency:p.currency,value:(p.priceCents/100).toFixed(2),
    kind,asset:kind==="collection"?TEST_ZIP:TEST_ASSET};
}
function orderPayload(p, ref){
  return {
    intent:"CAPTURE",
    purchase_units:[{
      reference_id:p.sku,custom_id:ref,description:p.title+" by "+p.artist+" (Sandbox)",
      amount:{...money(p.value,p.currency),breakdown:{item_total:money(p.value,p.currency)}},
      items:[{name:p.title,sku:p.sku,description:p.artist,quantity:"1",category:"DIGITAL_GOODS",unit_amount:money(p.value,p.currency)}]
    }],
    payment_source:{paypal:{experience_context:{shipping_preference:"NO_SHIPPING",user_action:"PAY_NOW"}}}
  };
}
function verifyOrder(order, saved){
  const units=order?.purchase_units;
  if(order?.id!==saved.orderId||order.intent!=="CAPTURE"||!Array.isArray(units)||units.length!==1)
    fail(502,"PAYMENT_NOT_VERIFIED");
  const unit=units[0];
  if(unit.reference_id!==saved.sku||unit.custom_id!==saved.ref||!matched(unit.amount,saved)||
    unit.payee?.merchant_id!==saved.merchant||!MERCHANT.test(saved.merchant||""))
    fail(502,"PAYMENT_NOT_VERIFIED");
  return unit;
}
function verifyCapture(order,saved){
  const unit=verifyOrder(order,saved);
  const c=unit.payments?.captures;
  if(order.status!=="COMPLETED"||!Array.isArray(c)||c.length!==1||c[0].status!=="COMPLETED")
    fail(409,"PAYMENT_NOT_COMPLETED");
  if(!validOrder(c[0].id)||!matched(c[0].amount,saved)||c[0].final_capture!==true)
    fail(502,"PAYMENT_NOT_VERIFIED");
  return c[0].id;
}
function makeShop({paypal,state,assets,now=Date.now,products=catalog,confirmEmail=async()=>"disabled",parity=null}){
  async function create({sku,attempt,claim,recoverySecret,receiptMode,parityTicket}){
    if(!validClaim(claim)||typeof attempt!=="string"||!UUID.test(attempt))fail(400,"INVALID_REQUEST");
    if(recoverySecret!==undefined&&(!validClaim(recoverySecret)||recoverySecret===claim))fail(400,"INVALID_REQUEST");
    const p=productFor(sku,products),claimHash=hash(claim);
    const webhookMode=receiptMode==="webhook-parity";
    if(receiptMode!==undefined&&!webhookMode)fail(400,"INVALID_REQUEST");
    if(webhookMode){
      if(!parity||sku!=="CCBG-MUS-0001"||recoverySecret!==undefined||!verifiedClaim(parityTicket,parity.ticketHash))fail(403,"WEBHOOK_TEST_NOT_AUTHORIZED");
      // One ticket, one new test attempt. Retry same attempt only; other orders are not migrated.
      const reserved=await state.putOnce("parity-tickets",parity.ticketHash,{attempt,claimHash,createdAt:now()});
      if(reserved.attempt!==attempt||reserved.claimHash!==claimHash)fail(409,"WEBHOOK_TEST_ALREADY_USED");
    }else if(parityTicket!==undefined)fail(400,"INVALID_REQUEST");
    let recoveryHash=recoverySecret===undefined?null:hash(recoverySecret);
    const asset=await assets.metadata(p.asset);
    if(!asset?.generation||asset.contentType!==(p.kind==="collection"?"application/zip":"audio/wav")||!Number.isSafeInteger(asset.size)||asset.size<1||asset.size>1048576||asset.hasPublicToken)
      fail(503,"TEST_FILE_UNAVAILABLE");
    const ref=hash(attempt+":"+claimHash+":"+sku+(recoveryHash?":"+recoveryHash:"")+(webhookMode?":webhook-parity":"")).slice(0,32);
    const made=await paypal.create(orderPayload(p,ref),"new-"+ref);
    if(!validOrder(made?.id))fail(502,"PAYMENT_UNAVAILABLE");
    const fresh=await paypal.get(made.id);
    const merchant=fresh.purchase_units?.[0]?.payee?.merchant_id;
    const saved={...p,ref,merchant,orderId:made.id,claimHash,recoveryHash,generation:asset.generation,size:asset.size,createdAt:now()};
    if(webhookMode){
      saved.receiptMode="webhook-parity";
      const derived=parity.deriveRecovery(saved);
      if(!validClaim(derived)||derived===claim)fail(503,"WEBHOOK_TEST_UNAVAILABLE");
      recoveryHash=hash(derived);saved.recoveryHash=recoveryHash;
    }
    verifyOrder(fresh,saved);
    const stored=await state.putOnce("orders",saved.orderId,saved);
    if(!verifiedClaim(claim,stored.claimHash)||stored.sku!==saved.sku||stored.ref!==ref||
      stored.currency!==saved.currency||stored.value!==saved.value||stored.merchant!==saved.merchant||
      (stored.recoveryHash||null)!==recoveryHash||stored.receiptMode!==saved.receiptMode)
      fail(409,"ORDER_CONFLICT");
    return {orderId:stored.orderId};
  }
  async function owned(orderId,claim){
    if(!validOrder(orderId)||!validClaim(claim))fail(403,"DOWNLOAD_NOT_AUTHORIZED");
    const saved=await state.get("orders",orderId);
    if(!saved||!verifiedClaim(claim,saved.claimHash))fail(403,"DOWNLOAD_NOT_AUTHORIZED");
    return saved;
  }
  async function capture({orderId,claim,recoverySecret}){
    const saved=await owned(orderId,claim);
    const webhookMode=saved.receiptMode==="webhook-parity";
    if(webhookMode){
      if(!parity||recoverySecret!==undefined||!verifiedClaim(parity.deriveRecovery(saved),saved.recoveryHash))fail(403,"DOWNLOAD_NOT_AUTHORIZED");
    }else if(saved.recoveryHash&&!verifiedClaim(recoverySecret,saved.recoveryHash))fail(403,"DOWNLOAD_NOT_AUTHORIZED");
    let paid=await state.get("paid",orderId);
    if(!paid){
      if(now()-saved.createdAt>CHECKOUT_WINDOW)fail(410,"CHECKOUT_EXPIRED");
      let order=await paypal.get(orderId);
      verifyOrder(order,saved);
      if(order.status==="APPROVED"){
        // PayPal idempotency key is deterministic across retries and concurrent requests.
        try{await paypal.capture(orderId,"cap-"+saved.ref);}catch(e){
          if(!(e instanceof ShopError)||e.status<409||e.status>599)throw e;
        }
        order=await paypal.get(orderId);
      }
      const captureId=verifyCapture(order,saved);
      const verifiedAt=now();
      paid=await state.putOnce("paid",orderId,{captureId,verifiedAt,expiresAt:verifiedAt+WINDOW});
      if(paid.captureId!==captureId)fail(502,"PAYMENT_NOT_VERIFIED");
    }
    if(!Number.isFinite(paid.expiresAt)||paid.expiresAt<=now())fail(410,"DOWNLOAD_EXPIRED");
    // This designated test must prove that only the genuine completed-capture webhook
    // initiated the email. Do not invoke confirmation or reveal the derived key here.
    const email=webhookMode?"webhook-pending":saved.recoveryHash?await confirmEmail({saved,paid,recoverySecret}).catch(()=>"retry"):"disabled";
    return {status:"COMPLETED",expiresAt:paid.expiresAt,mode:"sandbox",email};
  }
  async function recover({orderId,recoverySecret,grantId,claim}){
    if(!validOrder(orderId)||!validClaim(recoverySecret)||!validClaim(claim)||
      recoverySecret===claim||typeof grantId!=="string"||!UUID.test(grantId))
      fail(403,"DOWNLOAD_NOT_AUTHORIZED");
    const saved=await state.get("orders",orderId);
    if(!saved||!verifiedClaim(recoverySecret,saved.recoveryHash)||verifiedClaim(claim,saved.claimHash))
      fail(403,"DOWNLOAD_NOT_AUTHORIZED");
    let paid=await state.get("paid",orderId);
    // An expired initial download is deliberately not reusable. A recovered
    // grant is independent and requires the entitlement secret and a fresh
    // check of the exact completed capture (including any later refund).
    const order=await paypal.get(orderId);
    const captureId=verifyCapture(order,saved);
    if(paid&&captureId!==paid.captureId)fail(403,"DOWNLOAD_NOT_AUTHORIZED");
    const capture=await paypal.getCapture(captureId);
    if(capture?.id!==captureId||capture.status!=="COMPLETED"||!matched(capture.amount,saved)||
      (capture.supplementary_data?.related_ids?.order_id&&capture.supplementary_data.related_ids.order_id!==orderId))
      fail(403,"DOWNLOAD_NOT_AUTHORIZED");
    // If PayPal completed capture before durable receipt write failed, recover
    // the entitlement from PayPal directly. Never capture an approved order here.
    if(!paid){
      const verifiedAt=now();
      paid=await state.putOnce("paid",orderId,{captureId,verifiedAt,expiresAt:verifiedAt+WINDOW});
      if(paid.captureId!==captureId)fail(403,"DOWNLOAD_NOT_AUTHORIZED");
    }
    const id=orderId+"-"+grantId;
    const grant=await state.putOnce("recoveries",id,{orderId,captureId,claimHash:hash(claim),expiresAt:now()+WINDOW});
    if(grant.orderId!==orderId||grant.captureId!==captureId||!verifiedClaim(claim,grant.claimHash))
      fail(403,"DOWNLOAD_NOT_AUTHORIZED");
    if(!Number.isFinite(grant.expiresAt)||grant.expiresAt<=now())fail(410,"DOWNLOAD_EXPIRED");
    const email=saved.receiptMode==="webhook-parity"?"webhook-only":await confirmEmail({saved,paid,recoverySecret}).catch(()=>"retry");
    return {mode:"sandbox",status:"COMPLETED",expiresAt:grant.expiresAt,title:saved.title,email};
  }
  async function download({orderId,claim,grantId}){
    let saved, entitlement;
    if(grantId!==undefined){
      if(!validOrder(orderId)||!validClaim(claim)||typeof grantId!=="string"||!UUID.test(grantId))
        fail(403,"DOWNLOAD_NOT_AUTHORIZED");
      const grant=await state.get("recoveries",orderId+"-"+grantId);
      if(!grant||grant.orderId!==orderId||!verifiedClaim(claim,grant.claimHash))
        fail(403,"DOWNLOAD_NOT_AUTHORIZED");
      saved=await state.get("orders",orderId);
      const paid=await state.get("paid",orderId);
      if(!saved||!paid||grant.captureId!==paid.captureId)fail(403,"DOWNLOAD_NOT_AUTHORIZED");
      entitlement=grant;
    }else{
      saved=await owned(orderId,claim);
      entitlement=await state.get("paid",orderId);
    }
    if(!entitlement||!validOrder(entitlement.captureId))fail(403,"DOWNLOAD_NOT_AUTHORIZED");
    if(!Number.isFinite(entitlement.expiresAt)||entitlement.expiresAt<=now())fail(410,"DOWNLOAD_EXPIRED");
    const collection=saved.kind==="collection";
    if(saved.asset!==(collection?TEST_ZIP:TEST_ASSET))fail(403,"DOWNLOAD_NOT_AUTHORIZED");
    const ext=collection?"zip":"wav";
    return {stream:assets.open(saved.asset,saved.generation),size:saved.size,
      contentType:collection?"application/zip":"audio/wav",
      name:saved.title.replace(/[^a-z0-9 -]/gi,"")+" - Sandbox Download Test."+ext};
  }
  async function parityStatus({orderId,claim}){
    const saved=await owned(orderId,claim);
    if(saved.receiptMode!=="webhook-parity")fail(403,"NOT_WEBHOOK_TEST");
    const paid=await state.get("paid",orderId),proof=await state.get("webhook-proof",orderId);
    const verified=!!(paid&&proof&&proof.captureId===paid.captureId&&proof.signatureVerified===true&&proof.receiptSent===true);
    return {mode:"sandbox",paid:!!paid,webhookVerified:verified,receiptSent:verified};
  }
  return {create,capture,recover,download,parityStatus};
}
module.exports={makeShop,orderPayload,verifyOrder,verifyCapture,ShopError,randomUUID};
