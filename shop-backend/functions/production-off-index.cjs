"use strict";
const {onRequest}=require("firebase-functions/v2/https");
const {defineSecret}=require("firebase-functions/params");
const {Storage}=require("@google-cloud/storage");
const {buildProductionRuntime}=require("./production-entry.cjs");
const PROJECT="ccbg-digital-shop",BUCKET="ccbg-digital-shop.firebasestorage.app",SITE="https://carlycalledbygrace.com";
const runtime="shop-live-runtime@ccbg-digital-shop.iam.gserviceaccount.com";
const paypalSecret=defineSecret("PAYPAL_LIVE_CLIENT_SECRET"),resendSecret=defineSecret("CCBG_RESEND_API_KEY"),recovery=defineSecret("CCBG_LIVE_RECOVERY_KEY_V1");
let handler;
// Direct GCF may omit Firebase's project env vars. Resolve the actual local
// metadata project once on cold start; no external egress, fail closed.
let verifiedMetadataProject;
function projectMatches(){
 const declared=process.env.GCLOUD_PROJECT||process.env.GOOGLE_CLOUD_PROJECT;
 if(declared)return declared===PROJECT;
 if(verifiedMetadataProject===true)return true;
 return fetch("http://metadata.google.internal/computeMetadata/v1/project/project-id",{
  headers:{"Metadata-Flavor":"Google"},redirect:"error",signal:AbortSignal.timeout(1500)
 }).then(async r=>{
  const ok=r.ok&&r.headers.get("Metadata-Flavor")==="Google"&&(await r.text()).trim()===PROJECT;
  if(ok)verifiedMetadataProject=true;
  return ok;
 }).catch(()=>false);
}
// This revision contains no smoke route or enable switch. Even misconfigured environment flags fail closed.
exports.shopLive=onRequest({region:"us-central1",serviceAccount:runtime,secrets:[paypalSecret,resendSecret,recovery],
 minInstances:0,maxInstances:1,concurrency:8,timeoutSeconds:60,memory:"256MiB",invoker:"public"},(req,res)=>{
 const matched=projectMatches();
 return typeof matched==="boolean"?handle(req,res,matched):matched.then(ok=>handle(req,res,ok));
});
function handle(req,res,projectOk){
 res.set("Cache-Control","private, no-store, max-age=0");res.set("X-Content-Type-Options","nosniff");res.set("Referrer-Policy","no-referrer");
 if(!projectOk||
   process.env.CCBG_LIVE_SETUP!=="ccbg-off-v1"||process.env.CCBG_LIVE_PHASE!=="disabled"||
   process.env.CCBG_LIVE_SALES_ENABLED!=="false"||process.env.CCBG_LAUNCH_APPROVED!=="false")
  return res.status(503).json({error:"LIVE_SALES_DISABLED"});
 const path=req.path.replace(/\/$/,"");
 if(path!=="/webhook"){
  const origin=req.get("Origin");if(origin!==SITE)return res.status(403).json({error:"ORIGIN_NOT_ALLOWED"});
  res.set("Access-Control-Allow-Origin",SITE);res.set("Vary","Origin");res.set("Access-Control-Allow-Headers","Content-Type");res.set("Access-Control-Allow-Methods","POST, OPTIONS");
  if(req.method==="OPTIONS")return res.status(204).end();
  if(req.method!=="POST")return res.status(405).json({error:"METHOD_NOT_ALLOWED"});
  if(path==="/config")return res.json({mode:"production",enabled:false});
  return res.status(503).json({error:"LIVE_SALES_DISABLED"}); // cannot create, capture, recover or sign
 }
 const webhookId=process.env.CCBG_PAYPAL_WEBHOOK_ID;
 if(!/^[A-Z0-9]{10,32}$/.test(webhookId||""))return res.status(503).json({error:"LIVE_WEBHOOK_NOT_CONFIGURED"});
 // Registration is staged with no webhook ID. Once bound, verify authentic notifications but never capture in this OFF revision.
 if(!handler){
  const config={project:PROJECT,bucket:BUCKET,statePrefix:"shop-state/live/",serviceAccount:runtime,
   secretName:"PAYPAL_LIVE_CLIENT_SECRET",apiBase:"https://api-m.paypal.com",clientId:process.env.CCBG_PAYPAL_LIVE_CLIENT_ID,
   merchantId:process.env.CCBG_PAYPAL_LIVE_MERCHANT_ID,webhookId,liveSalesEnabled:false,launchApproved:false};
  try{handler=buildProductionRuntime({config,bucket:new Storage({projectId:PROJECT}).bucket(BUCKET),
   paypalSecret:paypalSecret.value(),resendSecret:resendSecret.value(),recoveryKeys:{v1:recovery.value()},recoveryKeyId:"v1"})}
  catch{return res.status(503).json({error:"LIVE_CONFIGURATION_INVALID"})}
 }
 return handler(req,res);
}
