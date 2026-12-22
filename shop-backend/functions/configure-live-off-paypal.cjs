"use strict";
const {randomBytes}=require("node:crypto");
const {checkProduction}=require("./production-preflight.cjs");
const BASE="https://api-m.paypal.com";
const URL="https://us-central1-ccbg-digital-shop.cloudfunctions.net/shopLive/webhook";
const EVENTS=["CHECKOUT.ORDER.APPROVED","CHECKOUT.PAYMENT-APPROVAL.REVERSED","PAYMENT.CAPTURE.COMPLETED","PAYMENT.CAPTURE.REFUNDED","PAYMENT.CAPTURE.REVERSED","PAYMENT.CAPTURE.DENIED","CUSTOMER.DISPUTE.CREATED","CUSTOMER.DISPUTE.UPDATED","CUSTOMER.DISPUTE.RESOLVED"];
const ID=/^[A-Z0-9]{10,32}$/;
function fail(message){throw Error(message)}
function configFromEnv(env=process.env){
 return{project:"ccbg-digital-shop",bucket:"ccbg-digital-shop.firebasestorage.app",statePrefix:"shop-state/live/",
  serviceAccount:"shop-live-runtime@ccbg-digital-shop.iam.gserviceaccount.com",secretName:"PAYPAL_LIVE_CLIENT_SECRET",apiBase:BASE,
  clientId:env.CCBG_PAYPAL_LIVE_CLIENT_ID,merchantId:env.CCBG_PAYPAL_LIVE_MERCHANT_ID,liveSalesEnabled:false};
}
async function configureOff(config,secret,{fetcher=fetch,register=false}={}){
 if(!checkProduction(config).readyForCredentialCheck||typeof secret!=="string"||secret.length<32)fail("Invalid disabled live configuration.");
 async function request(path,method,headers,body){
  let response;
  try{response=await fetcher(BASE+path,{method,headers,...(body===undefined?{}:{body}),redirect:"error",signal:AbortSignal.timeout(12000)})}
  catch{fail("PayPal connection unavailable; live checkout remains disabled.")}
  if(!response.ok)fail("PayPal "+method+" capability check returned HTTP "+response.status+"; live checkout remains disabled.");
  try{return await response.json()}catch{fail("Unexpected PayPal response; live checkout remains disabled.")}
 }
 const oauth=await request("/v1/oauth2/token","POST",{
  Authorization:"Basic "+Buffer.from(config.clientId+":"+secret).toString("base64"),"Content-Type":"application/x-www-form-urlencoded"
 },"grant_type=client_credentials");
 if(typeof oauth?.access_token!=="string"||!oauth.access_token)fail("Live OAuth verification failed.");
 const headers={Authorization:"Bearer "+oauth.access_token,Accept:"application/json","Content-Type":"application/json"};
 // Query exactly one random, synthetic transaction ID. Never query the merchant's real transactions or print data.
 const synthetic="Z"+randomBytes(8).toString("hex").toUpperCase();
 const disputes=await request("/v1/customer/disputes?disputed_transaction_id="+synthetic+"&page_size=1","GET",headers);
 // Require the same empty, non-paginated shape that the production fulfillment verifier expects.
 if(!Array.isArray(disputes?.items)||disputes.items.length!==0||!Array.isArray(disputes.links)||disputes.links.some(l=>l.rel==="next"))
  fail("Disputes access accepted but response shape was not an empty filtered result. No records displayed; review before activation.");
 const status={oauthAccepted:true,disputesFilteredQueryAccepted:true,liveSalesEnabled:false,merchantOwnershipVerified:false};
 if(!register)return status;
 const list=await request("/v1/notifications/webhooks","GET",headers);
 if(!Array.isArray(list?.webhooks)||list.links?.some(l=>l.rel==="next"))fail("Webhook list incomplete; refusing to create duplicate.");
 const own=list.webhooks.filter(w=>w.url===URL);
 if(own.length>1)fail("More than one webhook already points to the exact CCBG endpoint; review manually.");
 let webhook=own[0];
 if(!webhook){
  webhook=await request("/v1/notifications/webhooks","POST",headers,JSON.stringify({url:URL,event_types:EVENTS.map(name=>({name}))}));
 }
 if(!ID.test(webhook?.id||""))fail("Webhook registration did not return a usable ID.");
 const confirmed=await request("/v1/notifications/webhooks/"+webhook.id,"GET",headers);
 const subscribed=new Set(Array.isArray(confirmed?.event_types)?confirmed.event_types.map(e=>e.name):[]);
 if(confirmed?.id!==webhook.id||confirmed.url!==URL||!EVENTS.every(e=>subscribed.has(e)))
  fail("Exact CCBG webhook missing required event subscriptions; no other webhook changed.");
 return {...status,webhookId:confirmed.id,webhookVerified:true};
}
if(require.main===module){
 (async()=>{
  const mode=process.argv[2];
  if(!["check","register"].includes(mode)||process.stdin.isTTY)fail("Use the checked setup script and pipe the secret from Secret Manager.");
  let secret="";for await(const chunk of process.stdin){secret+=chunk.toString();if(secret.length>4096)fail("Invalid secret input.")}
  const status=await configureOff(configFromEnv(),secret.trim(),{register:mode==="register"});
  if(mode==="register"){
   const fs=require("node:fs"),out=process.argv[3];if(!out)fail("Missing private output file.");
   fs.writeFileSync(out,status.webhookId+"\n",{mode:0o600});delete status.webhookId;
  }
  console.log(JSON.stringify(status));
 })().catch(e=>{console.error(e.message);process.exitCode=1});
}
module.exports={configureOff,configFromEnv,EVENTS,URL};
