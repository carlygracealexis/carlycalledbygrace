"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),vm=require("node:vm"),fs=require("node:fs");
const {configureOff,EVENTS,URL}=require("../configure-live-off-paypal.cjs");
const C={project:"ccbg-digital-shop",bucket:"ccbg-digital-shop.firebasestorage.app",statePrefix:"shop-state/live/",serviceAccount:"shop-live-runtime@ccbg-digital-shop.iam.gserviceaccount.com",secretName:"PAYPAL_LIVE_CLIENT_SECRET",apiBase:"https://api-m.paypal.com",clientId:"X".repeat(80),merchantId:"MERCHANT123ABC",liveSalesEnabled:false};
const webhook={id:"WEBHOOK123456789",url:URL,event_types:EVENTS.map(name=>({name}))};
function fake({existing=[],disputes={items:[],links:[]},details=webhook}={}){
 const calls=[];
 const fetcher=async(u,o)=>{
  calls.push({u,o});const path=new globalThis.URL(u).pathname;
  const data=path.endsWith("/oauth2/token")?{access_token:"fake-secret"}:
   path.endsWith("/customer/disputes")?disputes:
   path.endsWith("/notifications/webhooks")?(o.method==="GET"?{webhooks:existing}:webhook):details;
  return{ok:true,json:async()=>data};
 };
 return{calls,fetcher};
}
test("OFF capability check is OAuth and single filtered synthetic Disputes query only; no output token or transactions",async()=>{
 const x=fake(),r=await configureOff(C,"S".repeat(50),{fetcher:x.fetcher});
 assert.deepEqual(r,{oauthAccepted:true,disputesFilteredQueryAccepted:true,disputesProbe:"recent-filter",runtimeExactDisputeQueryVerified:false,liveSalesEnabled:false,merchantOwnershipVerified:false});
 assert.equal(x.calls.length,2);assert.equal(x.calls[0].o.method,"POST");assert.equal(x.calls[1].o.method,"GET");
 const q=new globalThis.URL(x.calls[1].u).searchParams;assert.equal(q.has("disputed_transaction_id"),false);assert.ok(Date.parse(q.get("create_time_after"))<=Date.now());assert.equal(q.get("page_size"),"1");
 assert.ok(x.calls.every(c=>c.o.redirect==="error"&&c.u.startsWith("https://api-m.paypal.com/")));
});
test("never registers using enabled config or malformed/unbounded dispute response",async()=>{
 for(const [c,disputes] of [[{...C,liveSalesEnabled:true},undefined],[C,{items:[{},{}],links:[]}],[C,{unexpected:"private"}]]){
  const x=fake({disputes});await assert.rejects(configureOff(c,"S".repeat(50),{fetcher:x.fetcher,register:true}));
  assert.ok(x.calls.every(r=>!r.u.includes("notifications")));
 }
});
test("400 on recent filter retries one bounded page; never outputs items or treats them as clear",async()=>{
 const calls=[];
 const fetcher=async(u,o)=>{calls.push({u,o});if(u.includes("oauth2"))return{ok:true,json:async()=>({access_token:"fake"})};
  if(u.includes("create_time_after"))return{ok:false,status:400};
  return{ok:true,json:async()=>({items:[{private:"not-returned"}],links:[{rel:"next",href:"not-followed"}]})};
 };
 const r=await configureOff(C,"S".repeat(50),{fetcher});
 assert.equal(r.disputesProbe,"bounded-fallback");assert.equal(r.runtimeExactDisputeQueryVerified,false);
 assert.equal(calls.length,3);assert.ok(calls[2].u.endsWith("?page_size=1"));assert.ok(!JSON.stringify(r).includes("private"));
});
test("403 on Disputes capability stops without fallback",async()=>{
 let count=0;await assert.rejects(configureOff(C,"S".repeat(50),{fetcher:async u=>{count++;return u.includes("oauth2")?{ok:true,json:async()=>({access_token:"fake"})}:{ok:false,status:403}}}));
 assert.equal(count,2);
});
test("registers exact listener once and verifies all specific subscriptions; preserves unrelated URL",async()=>{
 const x=fake({existing:[{id:"SOMEOTHER12345",url:"https://other.example.test/webhook",event_types:[]} ]});
 const r=await configureOff(C,"S".repeat(50),{register:true,fetcher:x.fetcher});assert.equal(r.webhookVerified,true);
 const writes=x.calls.filter(c=>c.o.method==="POST"&&!c.u.includes("oauth2"));assert.equal(writes.length,1);
 assert.deepEqual(JSON.parse(writes[0].o.body),{url:URL,event_types:EVENTS.map(name=>({name}))});
 assert.ok(x.calls.every(c=>!c.u.includes("/orders")&&!c.u.includes("/capture")&&!c.u.includes("SOMEOTHER12345")));
});
test("existing exact webhook is verified without creation; duplicate or missing subscriptions stop",async()=>{
 const x=fake({existing:[webhook]});assert.equal((await configureOff(C,"S".repeat(50),{register:true,fetcher:x.fetcher})).webhookVerified,true);
 assert.equal(x.calls.filter(c=>c.o.method==="POST").length,1);
 for(const bad of [{existing:[webhook,webhook]},{existing:[webhook],details:{...webhook,event_types:[]}}]){
  const x=fake(bad);await assert.rejects(configureOff(C,"S".repeat(50),{register:true,fetcher:x.fetcher}));assert.equal(x.calls.filter(c=>c.o.method==="POST").length,1);
 }
});
function offFixture(bind=""){
 const env={GCLOUD_PROJECT:"ccbg-digital-shop",CCBG_LIVE_SETUP:"ccbg-off-v1",CCBG_LIVE_PHASE:"disabled",CCBG_LIVE_SALES_ENABLED:"false",CCBG_LAUNCH_APPROVED:"false",CCBG_PAYPAL_WEBHOOK_ID:bind};
 const exports={},calls=[],opts=[];
 vm.runInNewContext(fs.readFileSync(require.resolve("../production-off-index.cjs"),"utf8"),{process:{env},exports,require:n=>{
  if(n==="firebase-functions/v2/https")return{onRequest:(o,fn)=>{opts.push(o);return fn}};
  if(n==="firebase-functions/params")return{defineSecret:()=>({value:()=>"stub-secret"})};
  if(n==="@google-cloud/storage")return{Storage:class{bucket(){return {}}}};
  if(n==="./production-entry.cjs")return{buildProductionRuntime:({config})=>{calls.push(config);return()=>{}}};
  throw Error(n);
 }});
 function request(path){
  const out={status:200},res={set(){return res},status(n){out.status=n;return res},json(x){out.body=x;return out},end(){return out}};
  exports.shopLive({path,method:"POST",get:()=> "https://carlycalledbygrace.com"},res);return out;
 }
 return{request,calls,env,opts};
}
test("OFF wrapper public config safe without webhook ID, all live charge and download routes hard denied",()=>{
 const x=offFixture();assert.equal(JSON.stringify(x.request("/config").body),'{"mode":"production","enabled":false}');
 for(const path of ["/create","/capture","/recover","/download","/smoke","/webhook"])assert.equal(x.request(path).status,503);
 assert.equal(x.calls.length,0);x.env.CCBG_LIVE_SALES_ENABLED="true";assert.equal(x.request("/create").status,503);
 const y=offFixture("WEBHOOK123456789");for(const path of ["/create","/capture","/download","/recover","/smoke"])assert.equal(y.request(path).status,503);
 y.request("/webhook");assert.equal(y.calls.length,1);assert.equal(y.calls[0].liveSalesEnabled,false);assert.equal(y.calls[0].launchApproved,false);
});
