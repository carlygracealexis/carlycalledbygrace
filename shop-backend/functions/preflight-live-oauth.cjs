"use strict";
// Operator-only, OAuth-only; never logs credentials, access tokens, or API payloads.
// Supply the live secret through stdin, not an argument, environment var, or Git.
const {preflightOAuth}=require("./production-paypal.cjs");
async function main(){
 const cfg={
  project:"ccbg-digital-shop",bucket:"ccbg-digital-shop.firebasestorage.app",
  statePrefix:"shop-state/live/",serviceAccount:"shop-live-runtime@ccbg-digital-shop.iam.gserviceaccount.com",
  secretName:"PAYPAL_LIVE_CLIENT_SECRET",apiBase:"https://api-m.paypal.com",
  clientId:process.env.CCBG_PAYPAL_LIVE_CLIENT_ID,merchantId:process.env.CCBG_PAYPAL_LIVE_MERCHANT_ID,
  liveSalesEnabled:false
 };
 if(process.stdin.isTTY)throw Error("Provide the secret directly from Secret Manager via a pipeline.");
 let secret="";
 for await(const bytes of process.stdin){secret+=bytes.toString();if(secret.length>4096)throw Error("Invalid secret input");}
 const result=await preflightOAuth(cfg,secret.trim());
 console.log(JSON.stringify(result));
}
main().catch(()=>{console.error("Live OAuth preflight failed; sales remain disabled. Check the live app credentials and Secret Manager access.");process.exitCode=1});
