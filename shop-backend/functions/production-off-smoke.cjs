"use strict";
const {onRequest}=require("firebase-functions/v2/https");
const {Storage}=require("@google-cloud/storage");
const {makeDeliveryAssets}=require("./delivery-assets.cjs");
const PROJECT="ccbg-digital-shop",BUCKET="ccbg-digital-shop.firebasestorage.app";
const runtime="shop-live-runtime@ccbg-digital-shop.iam.gserviceaccount.com";
const fixtures=[
 {sku:"CCBG-MUS-9998",title:"CCBG Synthetic MP3",kind:"track"},
 {sku:"CCBG-MUS-9999",title:"CCBG Synthetic ZIP",kind:"collection"}
];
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
// The smoke revision is IAM-private and accepts only these immutable synthetic fixtures.
exports.shopLive=onRequest({region:"us-central1",serviceAccount:runtime,minInstances:0,maxInstances:1,
 concurrency:1,timeoutSeconds:60,memory:"256MiB",invoker:"private"},async(req,res)=>{
 res.set("Cache-Control","private, no-store, max-age=0");res.set("Referrer-Policy","no-referrer");
 if(!(await projectMatches())||
   process.env.CCBG_LIVE_SETUP!=="ccbg-off-v1"||process.env.CCBG_LIVE_PHASE!=="smoke"||
   process.env.CCBG_LIVE_SALES_ENABLED!=="false"||process.env.CCBG_LAUNCH_APPROVED!=="false")
  return res.status(503).json({error:"LIVE_SALES_DISABLED"});
 if(req.path==="/config"&&req.method==="POST")return res.json({mode:"production",enabled:false});
 if(req.path!=="/smoke"||req.method!=="POST")return res.status(503).json({error:"LIVE_SALES_DISABLED"});
 try{
  const bucket=new Storage({projectId:PROJECT}).bucket(BUCKET),assets=makeDeliveryAssets({bucket,mode:"production"});
  const denied=async fn=>{try{await fn();return false}catch(e){return Number(e.code)===403}};
  // Existing known synthetic sandbox fixture plus bucket listing must be forbidden.
  if(!await denied(()=>bucket.file("private-shop-test/shared/download-test.wav").getMetadata())||
     !await denied(()=>bucket.getFiles({maxResults:1,autoPaginate:false})))return res.status(503).json({error:"SCOPE_NOT_PROVEN"});
  const result=[];
  for(const fixture of fixtures){
   const asset=await assets.inspect(fixture);
   if(asset.size<=10*1024*1024)return res.status(503).json({error:"FIXTURE_TOO_SMALL"});
   const long=await assets.signProduction(asset,Date.now()+300000);
   const short=await assets.signProduction(asset,Date.now()+25000);
   result.push({sku:fixture.sku,path:asset.path,size:asset.size,generation:asset.generation,long,short});
  }
  return res.json({mode:"production-smoke",enabled:false,scopeDenied:true,fixtures:result});
 }catch{return res.status(503).json({error:"SIGNING_SMOKE_FAILED"})}
});
