"use strict";
const {ShopError}=require("./checkout.cjs");
const SANDBOX="https://api-m.sandbox.paypal.com";
function paypalSandbox(clientId,secret,{fetcher=fetch,now=Date.now}={}){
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
  return {getCapture,create:(p,r)=>orders("","POST",p,r),get:id=>orders("/"+encodeURIComponent(id),"GET"),
    capture:(id,r)=>orders("/"+encodeURIComponent(id)+"/capture","POST",{},r)};
}
module.exports={paypalSandbox,SANDBOX};
