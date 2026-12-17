"use strict";
const {onRequest}=require("firebase-functions/v2/https");
const {defineSecret}=require("firebase-functions/params");
const {Storage}=require("@google-cloud/storage");
const {makeShop,ShopError}=require("./checkout.cjs");
const {paypalSandbox}=require("./paypal.cjs");
const {makeHandler}=require("./http.cjs");
const PROJECT="ccbg-digital-shop";
const BUCKET="ccbg-digital-shop.firebasestorage.app";
const SANDBOX_CLIENT_ID="AXpnOuIWPj18v3zR7M4Iiz8Ua7QdKpHBKW7gAw_IVUXJ3SsQYKNv87_jRYjMSZ1fRFt08YT4l83gmval";
const apiSecret=defineSecret("PAYPAL_SANDBOX_CLIENT_SECRET");
const bucket=new Storage({projectId:PROJECT}).bucket(BUCKET);
const kindPath=(kind,id)=>bucket.file("shop-state/sandbox/"+kind+"/"+id+".json");
const state={
  async get(kind,id){
    try {
      const [bytes]=await kindPath(kind,id).download();
      return JSON.parse(bytes.toString("utf8"));
    }catch(e){if(Number(e.code)===404)return null;throw e;}
  },
  async putOnce(kind,id,record){
    try {
      await kindPath(kind,id).save(JSON.stringify(record),{
        resumable:false,contentType:"application/json",preconditionOpts:{ifGenerationMatch:0},
        metadata:{cacheControl:"private, no-store"}
      });
      return record;
    }catch(e){
      if(Number(e.code)!==412)throw e;
      const prior=await state.get(kind,id);
      if(!prior)throw new ShopError(503,"CHECKOUT_RETRY");
      return prior;
    }
  }
};
function assetPath(path){
  if(!/^private-shop-test\/CCBG-MUS-[0-9]{4}\/download-test\.wav$/.test(path))throw new ShopError(403,"DOWNLOAD_NOT_AUTHORIZED");
  return path;
}
const assets={
  async metadata(path){
    try{
      const [m]=await bucket.file(assetPath(path)).getMetadata();
      return {generation:m.generation,size:Number(m.size),contentType:m.contentType,
        hasPublicToken:!!m.metadata?.firebaseStorageDownloadTokens};
    }catch(e){if(Number(e.code)===404)return null;throw e;}
  },
  open(path,generation){return bucket.file(assetPath(path),{generation}).createReadStream();}
};
let handler;
exports.shopSandbox=onRequest({
  region:"us-central1",serviceAccount:"shop-runtime@ccbg-digital-shop.iam.gserviceaccount.com",
  secrets:[apiSecret],minInstances:0,maxInstances:1,concurrency:8,timeoutSeconds:60,memory:"256MiB",invoker:"public"
},(req,res)=>{
  const active=process.env.GCLOUD_PROJECT||process.env.GOOGLE_CLOUD_PROJECT;
  if(active!==PROJECT)return res.status(503).json({error:"PROJECT_NOT_ENABLED"});
  if(!handler)handler=makeHandler(makeShop({paypal:paypalSandbox(SANDBOX_CLIENT_ID,apiSecret.value()),state,assets}));
  return handler(req,res);
});
