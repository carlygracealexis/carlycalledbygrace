"use strict";

const {createHash,timingSafeEqual}=require("node:crypto");
const ORDER=/^[A-Z0-9]{10,32}$/;
const SECRET=/^[A-Za-z0-9_-]{43}$/;
const EMAIL=/^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/;
const RESEND="https://api.resend.com/emails";
const MAX_RETRY_AGE=23*60*60*1000; // Stay inside Resend's 24-hour provider deduplication window.
const hash=value=>createHash("sha256").update(value).digest("hex");
const validEmail=value=>typeof value==="string"&&value.length<=254&&value===value.trim()&&EMAIL.test(value)&&!value.includes("..");
const validOrder=value=>typeof value==="string"&&value===value.trim()&&ORDER.test(value);
const validSecret=value=>typeof value==="string"&&value.length===43&&SECRET.test(value);
const validHash=value=>typeof value==="string"&&value.length===64&&/^[a-f0-9]{64}$/.test(value);
function authenticatedRecovery(secret,digest) {
  return validSecret(secret)&&validHash(digest)&&timingSafeEqual(Buffer.from(hash(secret),"hex"),Buffer.from(digest,"hex"));
}
function payerEmail(order) {
  if(order?.status!=="COMPLETED")return null;
  const wallet=order.payment_source?.paypal;
  if(!wallet)return null;
  const direct=wallet.email_address, legacy=order.payer?.email_address;
  if(direct!=null&&!validEmail(direct)||legacy!=null&&!validEmail(legacy))return null;
  if(direct&&legacy&&direct.toLowerCase()!==legacy.toLowerCase())return null;
  if(wallet.account_id&&order.payer?.payer_id&&wallet.account_id!==order.payer.payer_id)return null;
  return direct||legacy||null;
}
const esc=value=>String(value).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
function content(mode,saved,to,fromEmail,recoverySecret) {
  const sandbox=mode==="sandbox";
  const title=String(saved.title??"").replace(/[\u0000-\u001f\u007f]/g," ").trim().slice(0,160);
  const url=new URL("https://carlycalledbygrace.com/shop-recover.html");
  if(sandbox)url.searchParams.set("shopTest","1");
  url.hash=saved.orderId+"."+recoverySecret;
  return {
    from:"Carly Called By Grace <"+fromEmail+">",to:[to],
    subject:(sandbox?"[Sandbox test] ":"")+"Your Carly Called By Grace receipt",
    text:[
      sandbox?"Sandbox only: no real payment and no paid music was sent.":"Thank you for your purchase!",
      "",title,"Amount: $"+saved.value+" "+saved.currency,"Order: "+saved.orderId,"",
      "Download my purchase: open the private link below, then choose "+(sandbox?"Recover test download":"Download my purchase")+". You will not be charged again.",
      url.href,"","Keep this email private. Anyone with the recovery link may be able to retrieve the same purchase."
    ].join("\n"),
    html:'<!doctype html><html><body style="margin:0;background:#121011;color:#f4deda;font-family:Georgia,serif"><div style="max-width:560px;margin:auto;padding:24px"><div style="background:#191716;border:1px solid #85222f;padding:24px;border-radius:8px"><h1 style="color:#f9d8e1">Carly Called By Grace</h1><p>'+esc(sandbox?"Sandbox test receipt — no real payment.":"Thank you for your purchase!")+'</p><h2 style="color:#f9d8e1">'+esc(title)+'</h2><p>Amount: $'+esc(saved.value)+' '+esc(saved.currency)+'<br>Order: '+esc(saved.orderId)+'</p><p><a href="'+esc(url.href)+'" style="display:inline-block;padding:14px 20px;background:#85222f;color:#fff;text-decoration:none;border-radius:5px;font-weight:bold">Download My Purchase</a></p><p>Open this private link whenever you need a new download. You will not be charged again.</p><p style="font-size:13px">Keep this receipt private. Anyone with its private link may be able to retrieve your purchase.</p></div></div></body></html>'
  };
}

/**
 * Private server helper, not a public endpoint. Only invoke with a stored paid
 * receipt, original server order record, and corresponding recovery secret.
 * verifyCapture(paypalOrder, saved) must return its strictly validated capture ID.
 * state.get(kind,id) and state.putOnce(kind,id,value) must be durable & atomic.
 * Sandbox uses only sandboxTo (explicit allowlist of exactly one address).
 * No secrets, address, or unredacted provider responses are persisted/logged here.
 */
function makeConfirmation({
  state,paypal,verifyCapture,mode="sandbox",enabled=false,fromEmail,apiKey,sandboxTo,
  fetcher=fetch,now=Date.now
}) {
  return async function confirm({saved,paid,recoverySecret}) {
    if(!enabled)return "disabled";
    if((mode!=="sandbox"&&mode!=="production")||!validEmail(fromEmail)||
      typeof apiKey!=="string"||!/^re_[A-Za-z0-9_-]{6,}$/.test(apiKey)||
      (mode==="sandbox"&&!validEmail(sandboxTo)))return "not-configured";
    if(!validOrder(saved?.orderId)||!validOrder(paid?.captureId)||
      !Number.isFinite(paid.verifiedAt)||!authenticatedRecovery(recoverySecret,saved.recoveryHash)||
      saved.currency!=="USD"||typeof saved.value!=="string"||saved.value!==saved.value.trim()||!/^[0-9]{1,8}\.[0-9]{2}$/.test(saved.value))
      return "not-authorized";
    const orderId=saved.orderId;
    try {
      const sent=await state.get("email-sent",orderId);
      if(sent?.captureId===paid.captureId)return "sent";
      if(sent)return "not-authorized";
      if(now()-paid.verifiedAt>=MAX_RETRY_AGE||paid.verifiedAt>now())return "retry-window-ended";
      const order=await paypal.get(orderId);
      if(order?.status!=="COMPLETED"||order.id!==orderId||verifyCapture(order,saved)!==paid.captureId)return "not-authorized";
      const to=mode==="sandbox"?sandboxTo:payerEmail(order);
      if(!to)return "no-address";
      const message=content(mode,saved,to,fromEmail,recoverySecret);
      const json=JSON.stringify(message),fingerprint=hash(json);
      const intent=await state.putOnce("email-intent",orderId,{
        captureId:paid.captureId,fingerprint,createdAt:now()
      });
      if(intent.captureId!==paid.captureId||intent.fingerprint!==fingerprint)return "not-authorized";
      if(!Number.isFinite(intent.createdAt)||now()-intent.createdAt>=MAX_RETRY_AGE||
        now()-paid.verifiedAt>=MAX_RETRY_AGE)return "retry-window-ended";
      const response=await fetcher(RESEND,{
        method:"POST",redirect:"error",cache:"no-store",signal:AbortSignal.timeout(4000),
        headers:{"Authorization":"Bearer "+apiKey,"Content-Type":"application/json",
          "Idempotency-Key":"ccbg-receipt-"+mode+"-"+orderId+"-"+paid.captureId},
        body:json
      });
      if(!response.ok)return "retry";
      const result=await response.json();
      if(typeof result?.id!=="string"||!(/^[A-Za-z0-9_-]{8,80}$/.test(result.id)))return "retry";
      const confirmed=await state.putOnce("email-sent",orderId,{
        captureId:paid.captureId,providerId:result.id,acceptedAt:now()
      });
      return confirmed.captureId===paid.captureId?"sent":"not-authorized";
    } catch {
      return "retry";
    }
  };
}
module.exports={makeConfirmation,payerEmail};
