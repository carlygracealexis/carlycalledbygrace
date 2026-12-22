"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {checkProduction}=require("../production-preflight.cjs");
const valid={project:"ccbg-digital-shop",bucket:"ccbg-digital-shop.firebasestorage.app",statePrefix:"shop-state/live/",serviceAccount:"shop-live-runtime@ccbg-digital-shop.iam.gserviceaccount.com",secretName:"PAYPAL_LIVE_CLIENT_SECRET",apiBase:"https://api-m.paypal.com",clientId:"X".repeat(80),merchantId:"123ABC456DEF",liveSalesEnabled:false};
test("valid mock production configuration is diagnostic only and never activates checkout",()=>assert.deepEqual(checkProduction(valid),{readyForCredentialCheck:true,liveSalesEnabled:false,errors:[]}));
for(const [field,bad] of Object.entries({project:"planner",bucket:"public-bucket",statePrefix:"shop-state/sandbox/",serviceAccount:"shop-runtime@ccbg-digital-shop.iam.gserviceaccount.com",secretName:"PAYPAL_SANDBOX_CLIENT_SECRET",apiBase:"https://api-m.sandbox.paypal.com",clientId:"bad",merchantId:"",liveSalesEnabled:true})){
 test("production preflight rejects "+field,()=>{const r=checkProduction({...valid,[field]:bad});assert.equal(r.readyForCredentialCheck,false);assert.equal(r.liveSalesEnabled,false);});
}
