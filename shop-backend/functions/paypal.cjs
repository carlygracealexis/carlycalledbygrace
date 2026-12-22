"use strict";
const {ShopError}=require("./checkout.cjs");
const SANDBOX="https://api-m.sandbox.paypal.com";
function paypalSandbox(clientId,secret,{fetcher=fetch,now=Date.now,webhookId}={}){
  let token,until=0;
  async function request(path, options){
    try{return await fetcher(SANDBOX+path,{...options,redirect:"error",signal:AbortSignal.timeout(12000)});}
    catch{throw new ShopError(503,"PAYPAL_UNAVAILABLE");}
  }
  async function access(){
    if(token&&until>now())return token;
    const r=await request("/v1/oauth2/token",{
      method:"POST",headers:{Authorization:"Basic "+Buffer.from(clientId+":"+secret).toString("base64"),
        "Content-Type":"application/x-www-form-urlencoded"},body:"grant_type=client_credentials"
    });
    if(!r.ok)throw new ShopError(503,"PAYPAL_UNAVAILABLE");
    const j=await r.json();
    if(typeof j.access_token!=="string")throw new ShopError(503,"PAYPAL_UNAVAILABLE");
    token=j.access_token;until=now()+Math.max(0,(Number(j.expires_in)-60)*1000);
    return token;
  }
  async function orders(suffix,method,body,requestId){
    const headers={Authorization:"Bearer "+await access(),Accept:"application/json",
      "Content-Type":"application/json",Prefer:"return=representation"};
    if(requestId)headers["PayPal-Request-Id"]=requestId;
    const res=await request("/v2/checkout/orders"+suffix,{method,headers,...(body?{body:JSON.stringify(body)}:{})});
    if(!res.ok)throw new ShopError(res.status===422||res.status===409?409:503,"PAYPAL_ORDER_UNAVAILABLE");
    return res.json();
  }
  async function getCapture(id){
    const r=await request("/v2/payments/captures/"+encodeURIComponent(id),{
      method:"GET",headers:{Authorization:"Bearer "+await access(),Accept:"application/json"}
    });
    if(!r.ok)throw new ShopError(503,"PAYPAL_CAPTURE_UNAVAILABLE");
    return r.json();
  }
  async function verifyWebhook(headers,event,raw){
    if(!/^[A-Z0-9]{10,32}$/.test(webhookId||"")||typeof raw!=="string"||Buffer.byteLength(raw)>262144)return false;
    try{if(JSON.stringify(JSON.parse(raw))!==JSON.stringify(event))return false}catch{return false}
    const body={webhook_id:webhookId};
    for(const name of ["auth_algo","cert_url","transmission_id","transmission_sig","transmission_time"]){
      const value=headers["paypal-"+name.replace(/_/g,"-")];
      if(typeof value!=="string"||!value||value.length>4096)return false;
      body[name]=value;
    }
    if(body.auth_algo!=="SHA256withRSA"||!/^https:\/\/api(?:-m)?\.sandbox\.paypal\.com\/v1\/notifications\/certs\/[A-Za-z0-9-]{8,128}$/.test(body.cert_url))return false;
    // Preserve exact event bytes for PayPal postback; never fetch attacker-supplied certificate URLs.
    const payload=JSON.stringify(body).slice(0,-1)+',"webhook_event":'+raw+'}';
    const r=await request("/v1/notifications/verify-webhook-signature",{method:"POST",headers:{Authorization:"Bearer "+await access(),"Content-Type":"application/json",Accept:"application/json"},body:payload});
    if(!r.ok)throw new ShopError(503,"WEBHOOK_VERIFICATION_UNAVAILABLE");
    return (await r.json()).verification_status==="SUCCESS";
  }
  return {getCapture,verifyWebhook,create:(p,r)=>orders("","POST",p,r),get:id=>orders("/"+encodeURIComponent(id),"GET"),
    capture:(id,r)=>orders("/"+encodeURIComponent(id)+"/capture","POST",{},r)};
}
module.exports={paypalSandbox,SANDBOX};
