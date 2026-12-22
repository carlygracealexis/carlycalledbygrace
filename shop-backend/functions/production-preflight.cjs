"use strict";
const SANDBOX_ID="AXpnOuIWPj18v3zR7M4Iiz8Ua7QdKpHBKW7gAw_IVUXJ3SsQYKNv87_jRYjMSZ1fRFt08YT4l83gmval";
// This is a diagnostic only. A successful preflight must never turn on sales.
function checkProduction(c={}){
 const checks={
  project:c.project==="ccbg-digital-shop",
  bucket:c.bucket==="ccbg-digital-shop.firebasestorage.app",
  state:c.statePrefix==="shop-state/live/",
  serviceAccount:c.serviceAccount==="shop-live-runtime@ccbg-digital-shop.iam.gserviceaccount.com",
  secret:c.secretName==="PAYPAL_LIVE_CLIENT_SECRET",
  api:c.apiBase==="https://api-m.paypal.com",
  client:typeof c.clientId==="string"&&/^[A-Za-z0-9_-]{40,120}$/.test(c.clientId)&&c.clientId!==SANDBOX_ID,
  merchant:typeof c.merchantId==="string"&&/^[A-Z0-9]{6,24}$/.test(c.merchantId),
  disabled:c.liveSalesEnabled===false
 };
 const errors=Object.keys(checks).filter(k=>!checks[k]);
 return {readyForCredentialCheck:errors.length===0,liveSalesEnabled:false,errors};
}
module.exports={checkProduction};
