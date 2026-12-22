"use strict";
const {ShopError,verifyCapture}=require("./checkout.cjs");
const {makeProductionShop}=require("./production-checkout.cjs");
const {livePayPal}=require("./production-paypal.cjs");
const {makeDeliveryAssets}=require("./delivery-assets.cjs");
const {makeConfirmation}=require("./confirmation-email.cjs");
const KINDS=new Set(["attempts","attempt-orders","orders","paid","email-intent","email-sent","blocked-orders","blocked-captures"]);
const PATH_ID=/^[A-Za-z0-9]{10,64}$/;
const LIVE_PREFIX="shop-state/live/";
const SITE="https://carlycalledbygrace.com";
function makeLiveState(bucket){
 if(bucket.name!=="ccbg-digital-shop.firebasestorage.app")throw new Error("LIVE_BUCKET_INVALID");
 const file=(kind,id)=>{if(!KINDS.has(kind)||!PATH_ID.test(id||""))throw new Error("LIVE_STATE_PATH_INVALID");return bucket.file(LIVE_PREFIX+kind+"/"+id+".json")};
 const state={
  async get(kind,id){try{const [bytes]=await file(kind,id).download();return JSON.parse(bytes.toString("utf8"))}catch(e){if(Number(e.code)===404)return null;throw e}},
  async putOnce(kind,id,value){
   try{await file(kind,id).save(JSON.stringify(value),{resumable:false,contentType:"application/json",preconditionOpts:{ifGenerationMatch:0},metadata:{cacheControl:"private, no-store"}});return value}
   catch(e){if(Number(e.code)!==412)throw e;const prior=await state.get(kind,id);if(!prior)throw new ShopError(503,"CHECKOUT_RETRY");return prior}
  }
 };
 return state;
}
function makeProductionHandler(shop,{clock=Date.now,limit=30}={}){
 const counters=new Map();
 return async (req,res)=>{
  res.set("Cache-Control","private, no-store, max-age=0");res.set("X-Content-Type-Options","nosniff");res.set("Referrer-Policy","no-referrer");
  const route=req.path.replace(/\/$/,""),isWebhook=route==="/webhook";
  if(!isWebhook){
   if(req.get("Origin")!==SITE)return res.status(403).json({error:"ORIGIN_NOT_ALLOWED"});
   res.set("Access-Control-Allow-Origin",SITE);res.set("Vary","Origin");res.set("Access-Control-Allow-Headers","Content-Type");res.set("Access-Control-Allow-Methods","POST, OPTIONS");
   if(!["/create","/capture","/recover","/download","/config"].includes(route))return res.status(404).json({error:"NOT_FOUND"});
   if(req.method==="OPTIONS")return res.status(204).end();
  }
  if(req.method!=="POST")return res.status(405).json({error:"METHOD_NOT_ALLOWED"});
  const max=isWebhook?262144:2048;
  if(req.rawBody?.length>max||Number(req.get("Content-Length"))>max)return res.status(413).json({error:"INVALID_REQUEST"});
  let body=req.body,raw;
  if(isWebhook){
   if(!Buffer.isBuffer(req.rawBody)||req.rawBody.length===0)return res.status(400).json({error:"WEBHOOK_RAW_BODY_REQUIRED"});
   try{raw=new TextDecoder("utf-8",{fatal:true}).decode(req.rawBody);body=JSON.parse(raw)}catch{return res.status(400).json({error:"INVALID_REQUEST"})}
  }
  if(!body||typeof body!=="object"||Array.isArray(body))return res.status(400).json({error:"INVALID_REQUEST"});
  // Limit browser and webhook traffic independently, so public checkout can't starve PayPal's webhook queue.
  const minute=Math.floor(clock()/60000),id=(isWebhook?"webhook:":"browser:")+(req.ip||"unknown");
  let slot=counters.get(id);
  if(!slot||slot.minute!==minute){
   if(counters.size>=1024)for(const [k,v] of counters)if(v.minute!==minute)counters.delete(k);
   if(counters.size>=1024&&!counters.has(id))return res.status(429).json({error:"RETRY_LATER"});
   slot={minute,count:0};counters.set(id,slot);
  }
  if(++slot.count>(isWebhook?limit*4:limit))return res.status(429).json({error:"RETRY_LATER"});
  try{
   if(isWebhook)return res.json(await shop.webhook(req.headers||{},body,raw));
   return res.json(await shop[route.slice(1)](body));
  }catch(e){return res.status(e instanceof ShopError?e.status:503).json({error:e instanceof ShopError?e.code:"TEMPORARILY_UNAVAILABLE"})}
 };
}
// A factory, NOT an exported Firebase Cloud Function. Explicit deployment + activation approvals are still required.
function buildProductionRuntime({config,bucket,paypalSecret,resendSecret,recoveryKeys,recoveryKeyId,fetcher=fetch}){
 if(config.project!=="ccbg-digital-shop"||bucket.name!==config.bucket||typeof config.webhookId!=="string"||!(/^[A-Z0-9]{10,32}$/).test(config.webhookId)||
  typeof resendSecret!=="string"||!/^re_[A-Za-z0-9_-]{6,}$/.test(resendSecret))throw new Error("LIVE_CONFIGURATION_INVALID");
 const state=makeLiveState(bucket),paypal=livePayPal(config,paypalSecret,{fetcher});
 const assets=makeDeliveryAssets({bucket,mode:"production",legacyBreakTheJarName:"Break the Jar.mp3"});
 const receipt=makeConfirmation({state,paypal,verifyCapture,mode:"production",enabled:true,fromEmail:"receipts@mail.carlycalledbygrace.com",apiKey:resendSecret,fetcher});
 return makeProductionHandler(makeProductionShop({config,state,paypal,assets,receipt,keys:recoveryKeys,keyId:recoveryKeyId}));
}
module.exports={makeLiveState,makeProductionHandler,buildProductionRuntime};
