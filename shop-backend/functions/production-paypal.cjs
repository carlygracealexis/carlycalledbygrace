"use strict";
const {checkProduction}=require("./production-preflight.cjs");
const {ShopError}=require("./checkout.cjs");
const BASE="https://api-m.paypal.com";
const ID=/^[A-Z0-9]{10,32}$/;
const fail=(status=503,code="PAYPAL_UNAVAILABLE")=>{throw new ShopError(status,code)};
function transport(config,secret,{fetcher=fetch,now=Date.now}={}){
 if(!checkProduction({...config,liveSalesEnabled:false}).readyForCredentialCheck||typeof secret!=="string"||secret.length<32)
  fail(503,"LIVE_CONFIGURATION_INVALID");
 let token,until=0;
 async function request(path,options){
  let r;
  try{r=await fetcher(BASE+path,{...options,redirect:"error",signal:AbortSignal.timeout(8000)});}catch{fail();}
  if(!r.ok)fail([409,422].includes(r.status)?409:503);
  try{return await r.json()}catch{fail()}
 }
 async function access(){
  if(token&&until>now())return token;
  const r=await request("/v1/oauth2/token",{method:"POST",headers:{Authorization:"Basic "+Buffer.from(config.clientId+":"+secret).toString("base64"),"Content-Type":"application/x-www-form-urlencoded"},body:"grant_type=client_credentials"});
  if(typeof r.access_token!=="string"||r.access_token.length===0||!Number.isFinite(Number(r.expires_in)))fail();
  token=r.access_token;until=now()+Math.max(0,(Number(r.expires_in)-60)*1000);return token;
 }
 async function api(path,method="GET",body,idempotency,rawBody){
  const headers={Authorization:"Bearer "+await access(),Accept:"application/json","Content-Type":"application/json",Prefer:"return=representation"};
  if(idempotency)headers["PayPal-Request-Id"]=idempotency;
  return request(path,{method,headers,...(rawBody!==undefined?{body:rawBody}:body===undefined?{}:{body:JSON.stringify(body)})});
 }
 return {access,api};
}
// OAuth-only preflight: no order endpoint, no payment, no token returned.
async function preflightOAuth(config,secret,options){
 if(!checkProduction(config).readyForCredentialCheck)fail(503,"LIVE_CONFIGURATION_INVALID");
 await transport(config,secret,options).access();
 return {oauthAccepted:true,liveSalesEnabled:false,merchantOwnershipVerified:false};
}
function livePayPal(config,secret,options){
 // This constructor does not activate anything and is never exported as a function.
 // The shop separately refuses create/capture without explicit launch flags.
 const {api}=transport(config,secret,options);
 const path=id=>{if(!ID.test(id||""))fail(400,"INVALID_REQUEST");return encodeURIComponent(id)};
 const canCharge=()=>{if(config.liveSalesEnabled!==true||config.launchApproved!==true)fail(503,"LIVE_SALES_DISABLED")};
 return {
  create:(body,key)=>{canCharge();return api("/v2/checkout/orders","POST",body,key)},
  get:id=>api("/v2/checkout/orders/"+path(id)),
  capture:(id,key)=>{canCharge();return api("/v2/checkout/orders/"+path(id)+"/capture","POST",{},key)},
  getCapture:id=>api("/v2/payments/captures/"+path(id)),
  async noDisputes(id){
   const r=await api("/v1/customer/disputes?disputed_transaction_id="+path(id));
   // Unknown responses or more pages are not interpreted as clearance.
   if(!r||typeof r!=="object"||Array.isArray(r)||Object.keys(r).some(k=>!["items","links"].includes(k))||
      !Array.isArray(r.links)||r.links.some(l=>!l||typeof l.rel!=="string"||l.rel==="next"))return false;
   if(Object.hasOwn(r,"items"))return Array.isArray(r.items)&&r.items.length===0;
   // Official dispute_search permits omitted items (minItems=1). Accept the
   // documented links-only empty representation only with a valid self/first
   // live PayPal disputes link; a bare {}, API error, pagination or 400 denies.
   return r.links.some(l=>["self","first"].includes(l.rel)&&typeof l.href==="string"&&
     /^https:\/\/api(?:-m)?\.paypal\.com\/v1\/customer\/disputes(?:\?[^#]*)?$/.test(l.href));
  },
  async verifyWebhook(headers,event,raw){
   const webhookId=config.webhookId;
   if(typeof webhookId!=="string"||!ID.test(webhookId))fail(503,"LIVE_CONFIGURATION_INVALID");
   if(typeof raw!=="string"||Buffer.byteLength(raw)>262144)fail(403,"WEBHOOK_NOT_VERIFIED");
   try{if(JSON.stringify(JSON.parse(raw))!==JSON.stringify(event))fail(403,"WEBHOOK_NOT_VERIFIED")}catch{fail(403,"WEBHOOK_NOT_VERIFIED")}
   const body={webhook_id:webhookId};
   for(const k of ["auth_algo","cert_url","transmission_id","transmission_sig","transmission_time"]){
    const v=headers["paypal-"+k.replace(/_/g,"-")];
    if(typeof v!=="string"||!v||v.length>4096)fail(403,"WEBHOOK_NOT_VERIFIED");body[k]=v;
   }
   if(body.auth_algo!=="SHA256withRSA"||!/^https:\/\/api(?:-m)?\.paypal\.com\/v1\/notifications\/certs\/[A-Za-z0-9-]{8,128}$/.test(body.cert_url))fail(403,"WEBHOOK_NOT_VERIFIED");
   // Keep original event formatting in the postback. Do not fetch arbitrary certificate URLs.
   const payload=JSON.stringify(body).slice(0,-1)+',"webhook_event":'+raw+'}';
   const r=await api("/v1/notifications/verify-webhook-signature","POST",undefined,undefined,payload);
   return r.verification_status==="SUCCESS";
  }
 };
}
module.exports={preflightOAuth,livePayPal};
