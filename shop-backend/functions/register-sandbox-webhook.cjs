"use strict";
const BASE="https://api-m.sandbox.paypal.com",URL="https://us-central1-ccbg-digital-shop.cloudfunctions.net/shopSandbox/webhook";
const CLIENT_ID="AXpnOuIWPj18v3zR7M4Iiz8Ua7QdKpHBKW7gAw_IVUXJ3SsQYKNv87_jRYjMSZ1fRFt08YT4l83gmval";
const EVENT="PAYMENT.CAPTURE.COMPLETED";
async function register(secret,{fetcher=fetch}={}){
 if(typeof secret!=="string"||secret.length<32)throw Error("Sandbox credential unavailable.");
 async function ask(path,method,headers,body){
  let response;try{response=await fetcher(BASE+path,{method,headers,...(body===undefined?{}:{body}),redirect:"error",signal:AbortSignal.timeout(12000)})}catch{throw Error("Sandbox PayPal connection unavailable.")}
  if(!response.ok)throw Error("Sandbox webhook setup HTTP "+response.status+"; no payment action.");
  return response.json();
 }
 const token=await ask("/v1/oauth2/token","POST",{Authorization:"Basic "+Buffer.from(CLIENT_ID+":"+secret).toString("base64"),"Content-Type":"application/x-www-form-urlencoded"},"grant_type=client_credentials");
 if(typeof token?.access_token!=="string"||!token.access_token)throw Error("Sandbox OAuth failed.");
 const headers={Authorization:"Bearer "+token.access_token,"Content-Type":"application/json",Accept:"application/json"};
 const list=await ask("/v1/notifications/webhooks","GET",headers);
 if(!Array.isArray(list?.webhooks)||list.links?.some(l=>l.rel==="next"))throw Error("Sandbox webhook listing incomplete; no duplicate created.");
 const same=list.webhooks.filter(w=>w.url===URL);
 if(same.length>1)throw Error("Duplicate Sandbox webhook URL; review before proceeding.");
 const hook=same[0]||await ask("/v1/notifications/webhooks","POST",headers,JSON.stringify({url:URL,event_types:[{name:EVENT}]}));
 if(!/^[A-Z0-9]{10,32}$/.test(hook?.id||""))throw Error("Sandbox webhook ID missing.");
 const verified=await ask("/v1/notifications/webhooks/"+hook.id,"GET",headers);
 if(verified?.id!==hook.id||verified.url!==URL||!Array.isArray(verified.event_types)||!verified.event_types.some(e=>e.name===EVENT))throw Error("Sandbox completed-capture subscription not verified.");
 return hook.id;
}
if(require.main===module){
 (async()=>{
  if(process.stdin.isTTY||!process.argv[2])throw Error("Use the secure setup command.");
  let secret="";for await(const chunk of process.stdin){secret+=chunk.toString();if(secret.length>4096)throw Error("Invalid credential length.")}
  const id=await register(secret.trim());
  require("node:fs").writeFileSync(process.argv[2],id+"\n",{mode:0o600});
  console.log("Exact Sandbox completed-capture webhook registered and verified. No order or payment.");
 })().catch(e=>{console.error(e.message);process.exitCode=1});
}
module.exports={register,URL,EVENT};
