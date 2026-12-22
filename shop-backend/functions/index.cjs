"use strict";
const {onRequest}=require("firebase-functions/v2/https");
const {defineSecret}=require("firebase-functions/params");
const {Storage}=require("@google-cloud/storage");
const {makeShop,ShopError,verifyCapture}=require("./checkout.cjs");
const {makeConfirmation}=require("./confirmation-email.cjs");
const {deriveSandboxRecovery,makeSandboxWebhook}=require("./sandbox-webhook.cjs");
const {paypalSandbox}=require("./paypal.cjs");
const {makeHandler}=require("./http.cjs");
const PROJECT="ccbg-digital-shop";
const BUCKET="ccbg-digital-shop.firebasestorage.app";
const SANDBOX_CLIENT_ID="AXpnOuIWPj18v3zR7M4Iiz8Ua7QdKpHBKW7gAw_IVUXJ3SsQYKNv87_jRYjMSZ1fRFt08YT4l83gmval";
const apiSecret=defineSecret("PAYPAL_SANDBOX_CLIENT_SECRET");
const mailSecret=defineSecret("CCBG_RESEND_API_KEY");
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
  if(!["private-shop-test/shared/download-test.wav","private-shop-test/shared/download-test.zip"].includes(path))throw new ShopError(403,"DOWNLOAD_NOT_AUTHORIZED");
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
  secrets:[apiSecret,mailSecret],minInstances:0,maxInstances:1,concurrency:8,timeoutSeconds:60,memory:"256MiB",invoker:"public"
},(req,res)=>{
  const active=process.env.GCLOUD_PROJECT||process.env.GOOGLE_CLOUD_PROJECT;
  if(active!==PROJECT)return res.status(503).json({error:"PROJECT_NOT_ENABLED"});
  if(!handler){
    const webhookId=process.env.CCBG_SANDBOX_WEBHOOK_ID;
    const paypal=paypalSandbox(SANDBOX_CLIENT_ID,apiSecret.value(),{webhookId});
    // Sandbox receipts go only to the operator's explicitly configured test
    // inbox, not to an address supplied by a visitor or the Sandbox buyer.
    const enabled=process.env.CCBG_SANDBOX_EMAIL_ENABLED==="true";
    const confirmEmail=makeConfirmation({state,paypal,verifyCapture,enabled,mode:"sandbox",
      fromEmail:"receipts@mail.carlycalledbygrace.com",
      sandboxTo:process.env.CCBG_SANDBOX_RECEIPT_TO,
      apiKey:enabled?mailSecret.value():undefined});
    const ticketHash=process.env.CCBG_SANDBOX_WEBHOOK_TICKET_HASH;
    const parityEnabled=enabled&&process.env.CCBG_SANDBOX_WEBHOOK_PARITY_ENABLED==="true"
      &&/^[A-Z0-9]{10,32}$/.test(webhookId||"")&&/^[a-f0-9]{64}$/.test(ticketHash||"");
    const deriveRecovery=parityEnabled?deriveSandboxRecovery(apiSecret.value()):undefined;
    const parity=parityEnabled?{ticketHash,deriveRecovery}:null;
    const webhook=parityEnabled?makeSandboxWebhook({paypal,state,confirmEmail,deriveRecovery}):undefined;
    handler=makeHandler(makeShop({paypal,state,assets,confirmEmail,parity}),{webhook});
  }
  return handler(req,res);
});
