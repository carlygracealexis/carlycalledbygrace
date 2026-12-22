"use strict";
const {createHash,createHmac,hkdfSync,timingSafeEqual}=require("node:crypto");
const {ShopError,verifyCapture}=require("./checkout.cjs");
const ID=/^[A-Z0-9]{10,32}$/;
const HASH=/^[a-f0-9]{64}$/;
const CLAIM=/^[A-Za-z0-9_-]{43}$/;
const fail=(status,code)=>{throw new ShopError(status,code)};
const sha=value=>createHash("sha256").update(value).digest("hex");
function deriveSandboxRecovery(sandboxSecret){
 // Only test orders: derive a domain-separated HMAC key from the existing
 // Sandbox credential, never production credentials and no extra secret version.
 if(typeof sandboxSecret!=="string"||sandboxSecret.length<32)fail(503,"WEBHOOK_TEST_UNAVAILABLE");
 const key=Buffer.from(hkdfSync("sha256",Buffer.from(sandboxSecret),Buffer.from("CCBG Sandbox Webhook Parity"),Buffer.from("recovery-v1"),32));
 return saved=>{
  if(saved?.receiptMode!=="webhook-parity"||!ID.test(saved.orderId||"")||!/^[a-f0-9]{32}$/.test(saved.ref||""))fail(503,"WEBHOOK_TEST_UNAVAILABLE");
  return createHmac("sha256",key).update("ccbg/sandbox/parity/v1:"+saved.orderId+":"+saved.ref).digest("base64url");
 };
}
function makeSandboxWebhook({paypal,state,confirmEmail,deriveRecovery,now=Date.now}){
 return async function webhook(headers,event,raw){
  if(!event||typeof event!=="object"||Array.isArray(event)||typeof event.event_type!=="string"||await paypal.verifyWebhook(headers,event,raw)!==true)
    fail(403,"WEBHOOK_NOT_VERIFIED");
  // Never auto-capture—even a genuine approved event is ignored. The user must approve a Sandbox payment first.
  if(event.event_type!=="PAYMENT.CAPTURE.COMPLETED")return {accepted:true};
  const r=event.resource,orderId=r?.supplementary_data?.related_ids?.order_id;
  if(!ID.test(orderId||"")||!ID.test(r?.id||"")||r.status!=="COMPLETED"||r.final_capture!==true)fail(403,"WEBHOOK_CAPTURE_INVALID");
  const saved=await state.get("orders",orderId);
  if(!saved||saved.receiptMode!=="webhook-parity")return {accepted:true}; // no impact on existing Sandbox orders
  if(saved.orderId!==orderId||saved.sku!=="CCBG-MUS-0001"||r.amount?.value!==saved.value||r.amount?.currency_code!==saved.currency||
     (r.payee?.merchant_id&&r.payee.merchant_id!==saved.merchant))fail(403,"WEBHOOK_CAPTURE_INVALID");
  const order=await paypal.get(orderId);
  const captureId=verifyCapture(order,saved);
  if(captureId!==r.id)fail(403,"WEBHOOK_CAPTURE_INVALID");
  const capture=await paypal.getCapture(captureId);
  if(capture?.id!==captureId||capture.status!=="COMPLETED"||capture.final_capture!==true||
    capture.amount?.value!==saved.value||capture.amount?.currency_code!==saved.currency||
    (capture.supplementary_data?.related_ids?.order_id&&capture.supplementary_data.related_ids.order_id!==orderId)||
    (capture.payee?.merchant_id&&capture.payee.merchant_id!==saved.merchant))fail(403,"WEBHOOK_CAPTURE_INVALID");
  const recoverySecret=deriveRecovery(saved);
  if(!CLAIM.test(recoverySecret)||!HASH.test(saved.recoveryHash||"")||!timingSafeEqual(Buffer.from(sha(recoverySecret),"hex"),Buffer.from(saved.recoveryHash,"hex")))
   fail(503,"WEBHOOK_TEST_KEY_MISMATCH");
  const verifiedAt=now();
  const paid=await state.putOnce("paid",orderId,{captureId,verifiedAt,expiresAt:verifiedAt+15*60*1000});
  if(paid.captureId!==captureId)fail(403,"WEBHOOK_CAPTURE_INVALID");
  // Receipt recipient remains the existing fixed authorized Sandbox test inbox.
  // Return non-2xx on a transient receipt failure so PayPal redelivers.
  const result=await confirmEmail({saved,paid,recoverySecret}).catch(()=>"retry");
  if(result!=="sent")fail(503,"WEBHOOK_RECEIPT_RETRY");
  const proof=await state.putOnce("webhook-proof",orderId,{captureId,signatureVerified:true,receiptSent:true,verifiedAt});
  if(proof.captureId!==captureId||proof.signatureVerified!==true||proof.receiptSent!==true)fail(503,"WEBHOOK_PROOF_FAILED");
  return {accepted:true};
 };
}
module.exports={deriveSandboxRecovery,makeSandboxWebhook};
