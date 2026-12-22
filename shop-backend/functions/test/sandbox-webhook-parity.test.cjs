"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),{randomUUID,randomBytes,createHash}=require("node:crypto");
const {makeShop,verifyCapture}=require("../checkout.cjs"),{makeSandboxWebhook,deriveSandboxRecovery}=require("../sandbox-webhook.cjs"),
 {makeConfirmation}=require("../confirmation-email.cjs"),{makeHandler}=require("../http.cjs"),{paypalSandbox}=require("../paypal.cjs"),{register,EVENT,URL}=require("../register-sandbox-webhook.cjs");
const ORDER="0SB2310230432384C",CAP="4VV012984X880724H",MERCHANT="TESTMERCHANT123",SKU="CCBG-MUS-0001";
const key=()=>randomBytes(32).toString("base64url"),hash=x=>createHash("sha256").update(x).digest("hex");
function fixture({enabled=true}={}){
 let order,validSignature=true,failMail=false,now=1750000000000;
 const map=new Map(),obs={capture:0,create:0,mail:0,verified:0,get:0};
 const state={get:async(k,id)=>map.get(k+"/"+id)||null,putOnce:async(k,id,v)=>{const key=k+"/"+id;if(!map.has(key))map.set(key,structuredClone(v));return map.get(key)}};
 const paid=()=>{order.status="COMPLETED";let a=order.purchase_units[0].amount;
  order.purchase_units[0].payments={captures:[{id:CAP,status:"COMPLETED",amount:{value:a.value,currency_code:a.currency_code},final_capture:true,supplementary_data:{related_ids:{order_id:ORDER}},payee:{merchant_id:MERCHANT}}]}};
 const paypal={
  create:async p=>{obs.create++;order={id:ORDER,intent:p.intent,status:"CREATED",purchase_units:structuredClone(p.purchase_units)};order.purchase_units[0].payee={merchant_id:MERCHANT};return{id:ORDER}},
  get:async()=>{obs.get++;return structuredClone(order)},
  capture:async()=>{obs.capture++;paid()},
  getCapture:async()=>structuredClone(order.purchase_units[0].payments.captures[0]),
  verifyWebhook:async()=>{obs.verified++;return validSignature}
 };
 const assets={metadata:async()=>({generation:"123",size:64,contentType:"audio/wav",hasPublicToken:false}),open:()=>({})};
 const receipt=makeConfirmation({state,paypal,verifyCapture,mode:"sandbox",enabled:true,fromEmail:"receipts@mail.carlycalledbygrace.com",apiKey:"re_fake_123456",sandboxTo:"approved-test@example.test",now:()=>now,
  fetcher:async(u,o)=>{obs.mail++;obs.mailBody=JSON.parse(o.body);obs.idempotency=o.headers["Idempotency-Key"];return failMail?{ok:false}:{ok:true,json:async()=>({id:"fake-provider-123"})}}});
 const ticket=key(),deriveRecovery=deriveSandboxRecovery("sandbox-only-fake-secret-1234567890"),parity=enabled?{ticketHash:hash(ticket),deriveRecovery}:null;
 const shop=makeShop({paypal,state,assets,now:()=>now,confirmEmail:receipt,parity});
 const webhook=makeSandboxWebhook({paypal,state,confirmEmail:receipt,deriveRecovery,now:()=>now});
 const req={sku:SKU,attempt:randomUUID(),claim:key(),receiptMode:"webhook-parity",parityTicket:ticket};
 const event=()=>({event_type:"PAYMENT.CAPTURE.COMPLETED",resource:{id:CAP,status:"COMPLETED",final_capture:true,amount:{value:"1.99",currency_code:"USD"},payee:{merchant_id:MERCHANT},supplementary_data:{related_ids:{order_id:ORDER}}}});
 return{shop,webhook,req,obs,map,paid,event,approve:()=>order.status="APPROVED",badSignature:()=>validSignature=false,failMail:v=>failMail=v};
}
test("parity is optional, exact one-time ticket and first SKU; existing order API no behavior change",async()=>{
 for(const [x,patch] of [[fixture({enabled:false}),{}],[fixture(),{parityTicket:key()}],[fixture(),{sku:"CCBG-MUS-0002"}],[fixture(),{recoverySecret:key()}]]){await assert.rejects(x.shop.create({...x.req,...patch}),{status:403});assert.equal(x.obs.create,0)}
 const x=fixture();await x.shop.create(x.req);await assert.rejects(x.shop.create({...x.req,attempt:randomUUID()}),{status:409});
 assert.equal(x.obs.create,1);
 const saved=x.map.get("orders/"+ORDER);assert.equal(saved.receiptMode,"webhook-parity");assert.match(saved.recoveryHash,/^[a-f0-9]{64}$/);assert.ok(!JSON.stringify([...x.map]).includes(x.req.parityTicket));
});
test("verified genuine completed event alone sends receipt, even if browser did not finish after capture",async()=>{
 const x=fixture();await x.shop.create(x.req);x.approve();
 const c=await x.shop.capture({orderId:ORDER,claim:x.req.claim});assert.equal(c.email,"webhook-pending");
 assert.equal(x.obs.capture,1);assert.equal(x.obs.mail,0);assert.ok(!Object.hasOwn(c,"recoverySecret"));
 let p=await x.shop.parityStatus({orderId:ORDER,claim:x.req.claim});assert.deepEqual(p,{mode:"sandbox",paid:true,webhookVerified:false,receiptSent:false});
 await x.webhook({},x.event(),"raw");assert.equal(x.obs.capture,1);assert.equal(x.obs.mail,1);
 p=await x.shop.parityStatus({orderId:ORDER,claim:x.req.claim});assert.deepEqual(p,{mode:"sandbox",paid:true,webhookVerified:true,receiptSent:true});
 assert.deepEqual(x.obs.mailBody.to,["approved-test@example.test"]);
 const match=/#([A-Z0-9]{10,32})\.([A-Za-z0-9_-]{43})/.exec(x.obs.mailBody.text);assert.equal(match[1],ORDER);
 assert.ok(!JSON.stringify([...x.map]).includes(match[2]));assert.ok(x.obs.mailBody.text.includes("shopTest=1"));
 await x.webhook({},x.event(),"raw");assert.equal(x.obs.mail,1);
 const claim=key(),grantId=randomUUID();
 const recovered=await x.shop.recover({orderId:ORDER,recoverySecret:match[2],claim,grantId});
 assert.equal(recovered.status,"COMPLETED");assert.equal(x.obs.capture,1);assert.equal(x.obs.mail,1);
 assert.equal((await x.shop.download({orderId:ORDER,claim,grantId})).size,64);
});
test("completed webhook repairs durable paid record after payment happened, not by auto-capturing",async()=>{
 const x=fixture();await x.shop.create(x.req);x.paid();
 await x.webhook({},x.event(),"raw");assert.equal(x.obs.capture,0);assert.equal(x.obs.mail,1);
 assert.equal((await x.shop.parityStatus({orderId:ORDER,claim:x.req.claim})).receiptSent,true);
});
test("approved webhook never charges, forged/wrong completed event never sends receipt",async()=>{
 const x=fixture();await x.shop.create(x.req);x.approve();await x.webhook({},{event_type:"CHECKOUT.ORDER.APPROVED",resource:{id:ORDER}},"raw");assert.equal(x.obs.capture,0);assert.equal(x.obs.mail,0);
 x.badSignature();await assert.rejects(x.webhook({},x.event(),"raw"),{status:403});
 for(const mutate of [e=>e.resource.amount.value="0.01",e=>e.resource.id="ATTACKERCAP123",e=>e.resource.payee.merchant_id="WRONGMERCHANT",e=>e.resource.status="PENDING",e=>e.resource.final_capture=false]){
  const y=fixture();await y.shop.create(y.req);y.paid();const e=y.event();mutate(e);
  await assert.rejects(y.webhook({},e,"raw"));assert.equal(y.obs.mail,0);assert.equal(y.obs.capture,0);
 }
});
test("non-parity orders retain browser receipt path; genuine webhook ignores them",async()=>{
 const x=fixture(),oldSecret=key(),oldClaim=key();await x.shop.create({sku:SKU,attempt:randomUUID(),claim:oldClaim,recoverySecret:oldSecret});x.approve();
 const r=await x.shop.capture({orderId:ORDER,claim:oldClaim,recoverySecret:oldSecret});assert.equal(r.email,"sent");assert.equal(x.obs.mail,1);
 await x.webhook({},x.event(),"raw");assert.equal(x.obs.mail,1);assert.equal(x.obs.capture,1);
 await assert.rejects(x.shop.parityStatus({orderId:ORDER,claim:oldClaim}),{status:403});
});
test("temporary receipt failure requires webhook retry, never another payment; provider idempotency stable",async()=>{
 const x=fixture();await x.shop.create(x.req);x.paid();x.failMail(true);
 await assert.rejects(x.webhook({},x.event(),"raw"),{code:"WEBHOOK_RECEIPT_RETRY"});
 const first=x.obs.idempotency;x.failMail(false);await x.webhook({},x.event(),"raw");
 assert.equal(x.obs.capture,0);assert.equal(x.obs.mail,2);assert.equal(x.obs.idempotency,first);
});
test("Sandbox PayPal webhook verification preserves exact event JSON, pins Sandbox host and registered ID",async()=>{
 const calls=[],hook="WEBHOOK123456789",fetcher=async(u,o)=>{calls.push({u,o});return{ok:true,json:async()=>u.includes("oauth2")?{access_token:"fake",expires_in:300}:{verification_status:"SUCCESS"}}};
 const pp=paypalSandbox("fake-client","S".repeat(50),{fetcher,webhookId:hook});
 const headers={"paypal-auth-algo":"SHA256withRSA","paypal-cert-url":"https://api.sandbox.paypal.com/v1/notifications/certs/CERT-12345678","paypal-transmission-id":"test","paypal-transmission-sig":"test","paypal-transmission-time":"test"};
 assert.equal(await pp.verifyWebhook(headers,{event_type:"test"},'{  "event_type" : "test" }'),true);
 assert.ok(calls[1].o.body.includes('{  "event_type" : "test" }'));assert.equal(JSON.parse(calls[1].o.body).webhook_id,hook);
 assert.ok(calls.every(c=>c.u.startsWith("https://api-m.sandbox.paypal.com/")));
 assert.equal(await pp.verifyWebhook({...headers,"paypal-cert-url":"https://api.paypal.com/v1/notifications/certs/CERT-12345678"},{event_type:"test"},'{"event_type":"test"}'),false);
 assert.equal(await pp.verifyWebhook(headers,{event_type:"other"},'{"event_type":"test"}'),false);
 assert.equal(calls.length,2);
});
test("webhook HTTP boundary requires raw event independent of browser CORS, no auto-payment route",async()=>{
 const x=fixture(),handler=makeHandler(x.shop,{webhook:x.webhook});
 function post(body,rawBody){
  const out={status:200},res={set(){return res},removeHeader(){},status(n){out.status=n;return res},json(v){out.body=v;return out}};
  return handler({path:"/webhook",method:"POST",get:()=>undefined,headers:{},body,rawBody},res).then(()=>out);
 }
 assert.equal((await post({},undefined)).status,400);
 x.badSignature();const body={event_type:"CHECKOUT.ORDER.APPROVED",resource:{id:ORDER}};
 assert.equal((await post(body,Buffer.from(JSON.stringify(body)))).status,403);assert.equal(x.obs.capture,0);
});
test("registration only uses fixed Sandbox OAuth and webhook config, no duplicate, no payment endpoint",async()=>{
 const hook={id:"WEBHOOK123456789",url:URL,event_types:[{name:EVENT}]};
 for(const existing of [[],[hook]]){
  const calls=[],fetcher=async(u,o)=>{calls.push({u,o});return{ok:true,json:async()=>u.includes("oauth2")?{access_token:"fake"}:u.endsWith("/webhooks")?(o.method==="GET"?{webhooks:existing}:hook):hook}};
  assert.equal(await register("S".repeat(50),{fetcher}),hook.id);
  assert.equal(calls.filter(c=>c.o.method==="POST"&&!c.u.includes("oauth2")).length,existing.length?0:1);
  assert.ok(calls.every(c=>c.u.startsWith("https://api-m.sandbox.paypal.com/")&&!c.u.includes("orders")));
 }
});
