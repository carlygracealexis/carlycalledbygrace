"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {Readable}=require("node:stream");
const {randomBytes,randomUUID}=require("node:crypto");
const {makeShop}=require("../checkout.cjs");
const {paypalSandbox}=require("../paypal.cjs");
const {makeHandler,SITE}=require("../http.cjs");
const SKU="CCBG-MUS-0001", ORDER="0SB2310230432384C", CAP="4VV012984X880724H";
const CLAIM=randomBytes(32).toString("base64url");
const req=()=>({sku:SKU,attempt:randomUUID(),claim:CLAIM,value:"0.01",asset:"private-music/anything.mp3"});
const valid={orderId:ORDER,claim:CLAIM};
function st(products){
 const map=new Map(),observed={captureCalls:0,asset:null};
 let now=1_750_000_000_000,order;
 const paypal={
  create:async(x,id)=>{
   observed.createId=id; const units=structuredClone(x.purchase_units);
   units[0].payee={merchant_id:"7abcdefghjklm".toUpperCase()};
   order={id:ORDER,intent:x.intent,status:"CREATED",purchase_units:units};
   return {id:ORDER};
  },
  get:async()=>structuredClone(order),
  getCapture:async()=>structuredClone(order.purchase_units[0].payments?.captures[0]),
  capture:async(_id,key)=>{observed.captureCalls++;observed.captureKey=key;paid();}
 };
 const state={get:async(kind,id)=>map.get(kind+"/"+id)||null,putOnce:async(kind,id,value)=>{
   const k=kind+"/"+id;
   if(!map.has(k))map.set(k,structuredClone(value));
   return map.get(k);
 }};
 const assets={metadata:async()=>({generation:"1234",size:64,contentType:"audio/wav",hasPublicToken:false}),
  open:(path,gen)=>{observed.asset=[path,gen];return Readable.from(Buffer.alloc(64));}};
 const shop=makeShop({paypal,state,assets,now:()=>now,products});
 function paid(){
   order.status="COMPLETED";
   order.purchase_units[0].payments={captures:[{id:CAP,status:"COMPLETED",amount:(({value,currency_code})=>({value,currency_code}))(order.purchase_units[0].amount),final_capture:true}]};
 }
 return {shop, observed,map,assets,approve:()=>{order.status="APPROVED";},paid,getOrder:()=>order,
   advance:(ms)=>{now+=ms;}};
}
test("server chooses SKU, exact price and sandbox-only object; verified order streams private fixture",async()=>{
 const x=st();assert.deepEqual(await x.shop.create(req()),{orderId:ORDER});
 assert.equal(x.getOrder().purchase_units[0].amount.value,"1.99");
 assert.equal(x.getOrder().purchase_units[0].items[0].sku,SKU);
 assert.equal(x.getOrder().purchase_units[0].items[0].category,"DIGITAL_GOODS");
 x.approve();
 const r=await x.shop.capture(valid);
 assert.equal(r.status,"COMPLETED");assert.equal(r.mode,"sandbox");
 assert.equal(x.observed.captureCalls,1);
 const d=await x.shop.download(valid);
 assert.deepEqual(x.observed.asset,["private-shop-test/shared/download-test.wav","1234"]);
 assert.equal(d.size,64);assert.match(d.name,/Sandbox Download Test\.wav$/);
 assert.equal((await x.shop.capture(valid)).expiresAt,r.expiresAt);
 assert.equal(x.observed.captureCalls,1);
 assert.ok(!JSON.stringify([...x.map]).includes(CLAIM));
});
test("denies absent claims, unauthorized order IDs, unpaid/expired downloads and unknown SKUs",async()=>{
 const x=st();await x.shop.create(req());
 await assert.rejects(x.shop.download({...valid,claim:"x".repeat(43)}),{status:403});
 await assert.rejects(x.shop.download({...valid,orderId:"FRAUD1234567"}),{status:403});
 await assert.rejects(x.shop.download(valid),{status:403});
 await assert.rejects(x.shop.capture(valid),{status:409});
 await assert.rejects(x.shop.create({...req(),sku:"CCBG-MUS-9999"}),{status:404});
 x.approve();await x.shop.capture(valid);
 x.advance(15*60*1000);
 await assert.rejects(x.shop.download(valid),{status:410});
 await assert.rejects(x.shop.capture(valid),{status:410});
});
test("rejects mismatched amount, currency, merchant, SKU reference, order binding and pending captures",async()=>{
 const cases=[
  o=>{o.purchase_units[0].payments.captures[0].amount.value="0.01";},
  o=>{o.purchase_units[0].payments.captures[0].amount.currency_code="EUR";},
  o=>{o.purchase_units[0].payee.merchant_id="ATTACKERACCOUNT";},
  o=>{o.purchase_units[0].reference_id="CCBG-MUS-9999";},
  o=>{o.purchase_units[0].custom_id="different";},
  o=>{o.purchase_units[0].payments.captures[0].status="PENDING";},
  o=>{o.purchase_units[0].payments.captures[0].final_capture=false;}
 ];
 for(const change of cases){
  const x=st();await x.shop.create(req());x.paid();change(x.getOrder());
  await assert.rejects(x.shop.capture(valid),e=>[409,502].includes(e.status));
  await assert.rejects(x.shop.download(valid),{status:403});
 }
});
test("asset with a persistent Firebase token cannot be used for checkout",async()=>{
 const x=st();x.assets.metadata=async()=>({generation:"123",size:64,contentType:"audio/wav",hasPublicToken:true});
 await assert.rejects(x.shop.create(req()),{status:503,code:"TEST_FILE_UNAVAILABLE"});
});
test("Sandbox PayPal adapter never calls live hosts; reuses OAuth token and stable idempotency header",async()=>{
 const calls=[];
 const fake=async(url,options)=>{
  calls.push({url,options});
  return {ok:true,json:async()=>url.includes("/oauth2/")?{access_token:"fake-token",expires_in:300}:{id:ORDER}};
 };
 const pp=paypalSandbox("test-id","test-secret",{fetcher:fake});
 await pp.create({intent:"CAPTURE"},"new-123");
 await pp.capture(ORDER,"cap-123");await pp.get(ORDER);
 assert.equal(calls.length,4);
 assert.ok(calls.every(x=>new URL(x.url).hostname==="api-m.sandbox.paypal.com"&&x.options.redirect==="error"));
 assert.equal(calls[2].options.headers["PayPal-Request-Id"],"cap-123");
 assert.equal(calls[2].options.headers.Authorization,"Bearer fake-token");
});
test("HTTP boundary blocks untrusted origins, methods, oversized bodies and repeated traffic",async()=>{
 const handler=makeHandler({create:async()=>({orderId:ORDER})},{limit:1});
 async function request(origin,method="POST",len=20){
  const out={statusCode:200,headers:{}};
  const req={path:"/create",method,ip:"192.0.2.34",body:{},get:n=>n==="Origin"?origin:String(len)};
  const res={set:(n,v)=>{out.headers[n]=v;return res;},status:n=>{out.statusCode=n;return res;},
   json:v=>{out.data=v;},end:()=>{}};
  await handler(req,res);
  return out;
 }
 assert.equal((await request("https://example.test")).statusCode,403);
 assert.equal((await request(SITE,"GET")).statusCode,405);
 assert.equal((await request(SITE,"POST",4096)).statusCode,413);
 assert.equal((await request(SITE,"OPTIONS")).statusCode,204);
 assert.deepEqual((await request(SITE)).data,{orderId:ORDER});
 assert.equal((await request(SITE)).statusCode,429);
});
test("a second catalog entry supplies the price to both player and PayPal, using the same private test fixture",async()=>{
 const {runInNewContext}=require("node:vm");
 const {readFileSync}=require("node:fs");
 const {resolve}=require("node:path");
 const {script}=require("../public-catalog.cjs");
 const next="CCBG-MUS-0099";
 const catalog={...require("../products.json"),[next]:{title:"Synthetic second product",artist:"Test artist",priceCents:349,currency:"USD",preview:"./audio/synthetic-preview.mp3"}};
 const window={}; const output=script(catalog);
 assert.doesNotMatch(output,/private-music|privateObject/);
 runInNewContext(output,{window,URLSearchParams});
 runInNewContext(readFileSync(resolve(__dirname,"../../../gothic-ipod-tracks.js"),"utf8"),{window,URLSearchParams});
 assert.equal(window.CCBG_IPOD_TRACKS.length,13);
 assert.equal(window.CCBG_IPOD_TRACKS.find(track=>track.sku===next)?.priceCents,349);
 assert.equal(window.CCBG_IPOD_TRACKS.find(track=>track.sku===SKU)?.priceCents,199);
 const x=st(catalog);
 await x.shop.create({...req(),sku:next});
 assert.equal(x.getOrder().purchase_units[0].items[0].sku,next);
 assert.equal(x.getOrder().purchase_units[0].amount.value,"3.49");
 x.approve();await x.shop.capture(valid);
 assert.match((await x.shop.download(valid)).name,/^Synthetic second product/);
 assert.deepEqual(x.observed.asset,["private-shop-test/shared/download-test.wav","1234"]);
});

const recoverySecret=randomBytes(32).toString("base64url");
const recoveryReq=()=>({orderId:ORDER,recoverySecret,grantId:randomUUID(),claim:randomBytes(32).toString("base64url")});
test("recovery requires distinct secret, paid receipt, fresh 15 minute grant and never charges again",async()=>{
 const x=st();await x.shop.create({...req(),recoverySecret});
 const r=recoveryReq();
 await assert.rejects(x.shop.recover(r),e=>[403,409].includes(e.status));
 x.approve();
 await assert.rejects(x.shop.capture(valid),{status:403});
 await x.shop.capture({...valid,recoverySecret});
 x.advance(900000);
 await assert.rejects(x.shop.download(valid),{status:410});
 await assert.rejects(x.shop.recover({...r,recoverySecret:CLAIM}),{status:403});
 await assert.rejects(x.shop.recover({...r,claim:recoverySecret}),{status:403});
 await assert.rejects(x.shop.recover({...r,claim:CLAIM}),{status:403});
 const renewed=await x.shop.recover(r);
 assert.equal(renewed.status,"COMPLETED");
 assert.equal(x.observed.captureCalls,1);
 assert.equal((await x.shop.recover(r)).expiresAt,renewed.expiresAt);
 await assert.rejects(x.shop.download({...r,claim:CLAIM}),{status:403});
 assert.equal((await x.shop.download(r)).size,64);
 assert.ok(!JSON.stringify([...x.map]).includes(recoverySecret));
 x.advance(900000);
 await assert.rejects(x.shop.download(r),{status:410});
 await assert.rejects(x.shop.recover(r),{status:410});
 const fresh=recoveryReq();await x.shop.recover(fresh);
 assert.equal((await x.shop.download(fresh)).size,64);
 assert.equal(x.observed.captureCalls,1);
});
test("refunded, pending or mismatched capture cannot renew a purchase",async()=>{
 const x=st();await x.shop.create({...req(),recoverySecret});x.approve();await x.shop.capture({...valid,recoverySecret});
 for(const state of ["REFUNDED","PARTIALLY_REFUNDED","PENDING","DECLINED"]){
  x.getOrder().purchase_units[0].payments.captures[0].status=state;
  await assert.rejects(x.shop.recover(recoveryReq()),e=>[403,409].includes(e.status));
 }
});
test("recovery repairs missing local receipt only if PayPal already completed capture",async()=>{
 const x=st();await x.shop.create({...req(),recoverySecret});x.paid();
 assert.equal((await x.shop.recover(recoveryReq())).status,"COMPLETED");assert.equal(x.observed.captureCalls,0);
});
test("the recovery secret cannot match the initial download claim",async()=>{
 const x=st();await assert.rejects(x.shop.create({...req(),recoverySecret:CLAIM}),{status:400});
});

test("Sandbox collection uses a ZIP fixture and cannot reach any real master",async()=>{
 const sku="CCBG-MUS-0098",catalog={...require("../products.json"),[sku]:{title:"Test Collection",artist:"Test",priceCents:599,currency:"USD",kind:"collection",tracks:[SKU,"CCBG-MUS-0002"],preview:"./audio/synthetic-collection-preview.mp3",sandboxOnly:true}};
 const x=st(catalog);
 x.assets.metadata=async path=>({generation:"1234",size:64,contentType:path.endsWith(".zip")?"application/zip":"audio/wav",hasPublicToken:false});
 await x.shop.create({...req(),sku,recoverySecret});
 x.approve();await x.shop.capture({...valid,recoverySecret});
 const d=await x.shop.download(valid);
 assert.equal(d.contentType,"application/zip");assert.match(d.name,/\.zip$/);
 assert.deepEqual(x.observed.asset,["private-shop-test/shared/download-test.zip","1234"]);
 x.advance(900000);const r=recoveryReq();await x.shop.recover(r);
 assert.equal((await x.shop.download(r)).contentType,"application/zip");
});
