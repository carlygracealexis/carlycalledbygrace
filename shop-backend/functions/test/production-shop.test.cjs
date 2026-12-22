"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {randomBytes,randomUUID}=require("node:crypto");
const {makeProductionShop}=require("../production-checkout.cjs");
const {preflightOAuth,livePayPal}=require("../production-paypal.cjs");
const {makeConfirmation}=require("../confirmation-email.cjs");
const {verifyCapture}=require("../checkout.cjs");
const {makeProductionHandler,makeLiveState}=require("../production-entry.cjs");
const {makeDeliveryAssets}=require("../delivery-assets.cjs");
const config={project:"ccbg-digital-shop",bucket:"ccbg-digital-shop.firebasestorage.app",statePrefix:"shop-state/live/",serviceAccount:"shop-live-runtime@ccbg-digital-shop.iam.gserviceaccount.com",secretName:"PAYPAL_LIVE_CLIENT_SECRET",apiBase:"https://api-m.paypal.com",clientId:"X".repeat(80),merchantId:"OURMERCHANT123",webhookId:"WEBHOOK123456789",liveSalesEnabled:true,launchApproved:true};
const ORDER="0SB2310230432384C",CAP="4VV012984X880724H",SKU="CCBG-MUS-0001",SKU2="CCBG-MUS-0003",SET="CCBG-MUS-0004";
const key=()=>randomBytes(32).toString("base64url");
const products={...require("../products.json"),[SKU2]:{title:"Second Live Track",artist:"Artist",priceCents:299,currency:"USD"},[SET]:{title:"Live Test Set",artist:"Artist",kind:"collection",priceCents:399,currency:"USD",tracks:[SKU,SKU2]}};
const json=x=>({ok:true,json:async()=>x});
const clone=x=>structuredClone(x);
function fixture(overrides={}){
 const c={...config,...overrides},records=new Map(),obs={creates:0,captures:0,inspects:0,revalidates:0,signs:0,mails:0,verifyWebhooks:0};
 let now=1750000000000,o,disputes=false,changedAsset=false,mailFail=false,verifiedWebhook=true;
 const clock=()=>now;
 const state={get:async(k,id)=>records.get(k+"/"+id)||null,putOnce:async(k,id,v)=>{if(!records.has(k+"/"+id))records.set(k+"/"+id,clone(v));return records.get(k+"/"+id)}};
 function paid(){
  o.status="COMPLETED";
  o.payment_source={paypal:{email_address:"verified-buyer@example.test",account_id:"VERIFIEDPAYER"}};
  o.payer={email_address:"verified-buyer@example.test",payer_id:"VERIFIEDPAYER"};
  const a=o.purchase_units[0].amount;
  o.purchase_units[0].payments={captures:[{id:CAP,status:"COMPLETED",amount:{value:a.value,currency_code:a.currency_code},final_capture:true,supplementary_data:{related_ids:{order_id:ORDER}}}]};
 }
 const paypal={
  create:async(p,id)=>{obs.creates++;obs.createKey=id;obs.payload=clone(p);
   o={id:ORDER,intent:p.intent,status:"CREATED",purchase_units:clone(p.purchase_units)};return{id:ORDER}},
  get:async()=>clone(o),capture:async(_,id)=>{obs.captures++;obs.captureKey=id;paid()},
  getCapture:async()=>clone(o.purchase_units[0].payments.captures[0]),
  noDisputes:async()=>!disputes,verifyWebhook:async()=>{obs.verifyWebhooks++;return verifiedWebhook}
 };
 const bucket={file:(path,options)=>({
  getMetadata:async()=>[{generation:changedAsset?"999":"123",size:30000000,contentType:path.endsWith(".zip")?"application/zip":"audio/mpeg",cacheControl:"private, no-store",metadata:{}}],
  getSignedUrl:async options=>{obs.signs++;obs.signature={path,options};return["https://storage.example.test/private-signed-bearer"]}
 })};
 const base=makeDeliveryAssets({bucket,mode:"production",legacyBreakTheJarName:"Break the Jar.mp3",now:clock});
 const assets={inspect:async p=>{obs.inspects++;return base.inspect(p)},revalidate:async p=>{obs.revalidates++;return base.revalidate(p)},signProduction:base.signProduction};
 const receipt=makeConfirmation({state,paypal,verifyCapture,mode:"production",enabled:true,fromEmail:"receipts@mail.carlycalledbygrace.com",apiKey:"re_fake_key_1234",now:clock,fetcher:async(u,op)=>{obs.mails++;obs.mailBody=JSON.parse(op.body);obs.mailKey=op.headers["Idempotency-Key"];return mailFail?{ok:false}:json({id:"fake_receipt_123"})}});
 const keys={v1:key()};
 const shop=makeProductionShop({config:c,paypal,state,assets,receipt,keys,keyId:"v1",products,now:clock});
 const req={sku:SKU,attempt:randomUUID(),claim:key(),priceCents:1,merchantId:"ATTACKER",asset:"private-music/attacker.mp3"};
 return {shop,req,o:()=>o,obs,records,approve:()=>o.status="APPROVED",paid,clock,advance:n=>now+=n,keys,state,paypal,assets,receipt,
  dispute:()=>disputes=true,change:()=>changedAsset=true,mailFail:b=>mailFail=b,unverified:()=>verifiedWebhook=false};
}
test("explicit activation gates both order and capture; test-only SKU denied live",async()=>{
 for(const override of [{liveSalesEnabled:false},{launchApproved:false}]){
  const x=fixture(override);await assert.rejects(x.shop.create(x.req),{code:"LIVE_SALES_DISABLED"});assert.equal(x.obs.creates,0);
 }
 const x=fixture();for(const sku of ["CCBG-MUS-0002","CCBG-MUS-0098","CCBG-MUS-9999"])await assert.rejects(x.shop.create({...x.req,sku}),{code:"PRODUCT_UNAVAILABLE"});
 assert.equal(x.obs.creates,0);
});
test("production uses server price, merchant, asset generation and idempotent order/capture; private buyer email",async()=>{
 const x=fixture();assert.deepEqual(await x.shop.create(x.req),{orderId:ORDER});assert.equal(x.obs.payload.purchase_units[0].amount.value,"1.99");
 assert.equal(x.obs.payload.purchase_units[0].payee.merchant_id,config.merchantId);assert.match(x.obs.createKey,/^new-[a-f0-9]{32}$/);
 await x.shop.create(x.req);assert.equal(x.obs.creates,1);
 await assert.rejects(x.shop.create({...x.req,claim:key()}),{code:"ORDER_CONFLICT"});
 await assert.rejects(x.shop.capture({orderId:ORDER,claim:key()}),{status:403});
 x.approve();const r=await x.shop.capture({orderId:ORDER,claim:x.req.claim});
 assert.equal(r.mode,"production");assert.equal(r.email,"sent");assert.equal(x.obs.captures,1);assert.equal(x.obs.revalidates,1);
 assert.deepEqual(x.obs.mailBody.to,["verified-buyer@example.test"]);assert.doesNotMatch(x.obs.mailBody.subject,/sandbox/i);
 assert.match(x.obs.mailBody.text,/shop-recover.html#/);assert.ok(!x.obs.mailBody.text.includes("shopTest"));assert.ok(!x.obs.mailBody.text.includes("storage.example"));
 const d=await x.shop.download({orderId:ORDER,recoverySecret:r.recoverySecret});
 assert.equal(d.expiresAt,x.clock()+300000);assert.equal(x.obs.signature.path,"private-music/CCBG-MUS-0001/Break the Jar.mp3");assert.equal(x.obs.signature.options.queryParams.generation,"123");
 assert.ok(!JSON.stringify([...x.records]).includes(r.recoverySecret));assert.ok(!JSON.stringify([...x.records]).includes(x.req.claim));
 const again=await x.shop.capture({orderId:ORDER,claim:x.req.claim});assert.equal(again.recoverySecret,r.recoverySecret);assert.equal(x.obs.captures,1);assert.equal(x.obs.mails,1);
});
test("unpaid order, wrong pinned merchant, amount, capture, order or SKU fail closed",async()=>{
 const mutators=[
  o=>o.purchase_units[0].payee.merchant_id="BACKDOORMERCHANT",
  o=>o.purchase_units[0].amount.value="0.01",
  o=>o.purchase_units[0].reference_id=SKU2,
  o=>o.purchase_units[0].custom_id="wrong",
  o=>o.purchase_units[0].payments.captures[0].status="PENDING",
  o=>o.purchase_units[0].payments.captures[0].amount.currency_code="EUR",
  o=>o.purchase_units[0].payments.captures[0].final_capture=false
 ];
 for(const mutate of mutators){const x=fixture();await x.shop.create(x.req);x.paid();mutate(x.o());await assert.rejects(x.shop.capture({orderId:ORDER,claim:x.req.claim}));assert.equal(x.obs.signs,0);assert.equal(x.obs.mails,0)}
 const x=fixture();await x.shop.create(x.req);await assert.rejects(x.shop.capture({orderId:ORDER,claim:x.req.claim}));assert.equal(x.obs.captures,0);
});
test("refunded, disputed, changed asset or revoked purchase never signs again",async()=>{
 for(const mutate of [x=>x.o().purchase_units[0].payments.captures[0].status="REFUNDED",x=>x.o().purchase_units[0].payments.captures[0].status="PARTIALLY_REFUNDED",x=>x.dispute(),x=>x.change()]){
  const x=fixture();await x.shop.create(x.req);x.paid();const r=await x.shop.capture({orderId:ORDER,claim:x.req.claim});mutate(x);
  await assert.rejects(x.shop.download({orderId:ORDER,recoverySecret:r.recoverySecret}));assert.equal(x.obs.signs,0);
 }
 const x=fixture();await x.shop.create(x.req);x.approve();x.change();await assert.rejects(x.shop.capture({orderId:ORDER,claim:x.req.claim}));assert.equal(x.obs.captures,0);
});
test("collection uses immutable private ZIP, correct server price and no 10MB streaming limit",async()=>{
 const x=fixture();await x.shop.create({...x.req,sku:SET});x.approve();
 const r=await x.shop.capture({orderId:ORDER,claim:x.req.claim});
 await x.shop.download({orderId:ORDER,recoverySecret:r.recoverySecret});
 assert.equal(x.obs.payload.purchase_units[0].amount.value,"3.99");assert.equal(x.obs.signature.path,"private-music/"+SET+"/collection.zip");assert.equal(x.obs.signature.options.responseType,"application/zip");assert.equal(x.obs.signature.options.queryParams.generation,"123");
});
test("verified PayPal approval webhook settles after buyer closes tab; retries receipt exactly once",async()=>{
 const x=fixture();await x.shop.create(x.req);x.approve();x.mailFail(true);
 const approved={event_type:"CHECKOUT.ORDER.APPROVED",resource:{id:ORDER}};
 await assert.rejects(x.shop.webhook({},approved),{code:"RECEIPT_RETRY"});
 assert.equal(x.obs.captures,1);assert.equal(x.obs.mails,1);const firstKey=x.obs.mailKey;const firstBody=x.obs.mailBody;
 x.mailFail(false);const completed={event_type:"PAYMENT.CAPTURE.COMPLETED",resource:{id:CAP,supplementary_data:{related_ids:{order_id:ORDER}}}};
 await x.shop.webhook({},completed);assert.equal(x.obs.captures,1);assert.equal(x.obs.mails,2);assert.equal(x.obs.mailKey,firstKey);assert.deepEqual(x.obs.mailBody,firstBody);
 await x.shop.webhook({},completed);assert.equal(x.obs.mails,2);
 const r=await x.shop.capture({orderId:ORDER,claim:x.req.claim});assert.ok(firstBody.text.includes(r.recoverySecret));
});
test("forged events do not charge or revoke; signed refunds and chargebacks block recovery",async()=>{
 const x=fixture();await x.shop.create(x.req);x.approve();x.unverified();
 await assert.rejects(x.shop.webhook({},{event_type:"CHECKOUT.ORDER.APPROVED",resource:{id:ORDER}}),{status:403});assert.equal(x.obs.captures,0);
 for(const event of [{event_type:"PAYMENT.CAPTURE.REFUNDED",resource:{links:[{rel:"up",href:"https://api-m.paypal.com/v2/payments/captures/"+CAP}]}},{event_type:"CUSTOMER.DISPUTE.CREATED",resource:{disputed_transactions:[{seller_transaction_id:CAP}]}}]){
  const y=fixture();await y.shop.create(y.req);y.paid();const r=await y.shop.capture({orderId:ORDER,claim:y.req.claim});await y.shop.webhook({},event);
  await assert.rejects(y.shop.recover({orderId:ORDER,recoverySecret:r.recoverySecret}),{status:403});await assert.rejects(y.shop.download({orderId:ORDER,recoverySecret:r.recoverySecret}),{status:403});
 }
});
test("kill switch blocks new payments but permits verified delivery of already settled orders",async()=>{
 const x=fixture();await x.shop.create(x.req);x.paid();const r=await x.shop.capture({orderId:ORDER,claim:x.req.claim});
 const disabled=makeProductionShop({config:{...config,liveSalesEnabled:false},paypal:x.paypal,state:x.state,assets:x.assets,receipt:x.receipt,keys:x.keys,keyId:"v1",products,now:x.clock});
 await assert.rejects(disabled.create(x.req),{code:"LIVE_SALES_DISABLED"});assert.equal((await disabled.download({orderId:ORDER,recoverySecret:r.recoverySecret})).status,"COMPLETED");
});
test("live OAuth preflight is OAuth-only, no charge, no token exposure; invalid config never contacts PayPal",async()=>{
 const calls=[],fetcher=async(u,o)=>{calls.push(u);return json({access_token:"never-return-this-token",expires_in:300})};
 const disabled={...config,liveSalesEnabled:false};
 assert.deepEqual(await preflightOAuth(disabled,"S".repeat(50),{fetcher}),{oauthAccepted:true,liveSalesEnabled:false,merchantOwnershipVerified:false});
 assert.deepEqual(calls,["https://api-m.paypal.com/v1/oauth2/token"]);
 await assert.rejects(preflightOAuth(config,"S".repeat(50),{fetcher}));assert.equal(calls.length,1);
});
test("disabled live adapter cannot create or capture; signed webhook verification uses fixed host",async()=>{
 const calls=[],fetcher=async(u,o)=>{calls.push({u,o});return json(u.includes("oauth2")?{access_token:"fake",expires_in:300}:{verification_status:"SUCCESS"})};
 const pp=livePayPal({...config,liveSalesEnabled:false},"S".repeat(50),{fetcher});
 assert.throws(()=>pp.create({},"key"),{code:"LIVE_SALES_DISABLED"});assert.throws(()=>pp.capture(ORDER,"key"),{code:"LIVE_SALES_DISABLED"});assert.equal(calls.length,0);
 await assert.rejects(pp.verifyWebhook({},{},"{}"),{status:403});assert.equal(calls.length,0);
 const headers=Object.fromEntries(["auth-algo","cert-url","transmission-id","transmission-sig","transmission-time"].map(k=>["paypal-"+k,"test"]));
 headers["paypal-auth-algo"]="SHA256withRSA";headers["paypal-cert-url"]="https://api.paypal.com/v1/notifications/certs/CERT-012345678";
 assert.equal(await pp.verifyWebhook(headers,{event_type:"test"},'{  "event_type" : "test" }'),true);
 assert.ok(calls[1].o.body.includes('{  "event_type" : "test" }'));
 assert.equal(calls[1].u,"https://api-m.paypal.com/v1/notifications/verify-webhook-signature");
 assert.equal(JSON.parse(calls[1].o.body).webhook_id,config.webhookId);
 assert.equal(calls[1].o.redirect,"error");
});
test("production HTTP boundary uses no-store and strict origin; webhook uses signature gate without CORS",async()=>{
 const x=fixture(),handler=makeProductionHandler(x.shop);
 async function request(path,origin,body,headers={}){
  const out={status:200,headers:{}};
  const req={path,method:"POST",ip:"192.0.2.33",body,rawBody:Buffer.from(JSON.stringify(body)),headers,get:k=>k==="Origin"?origin:undefined};
  const res={set:(k,v)=>{out.headers[k]=v;return res},status:s=>{out.status=s;return res},json:d=>{out.data=d;return res},end:()=>{}};
  await handler(req,res);return out;
 }
 assert.equal((await request("/create","https://malicious.test",x.req)).status,403);
 assert.equal((await request("/create","https://carlycalledbygrace.com",x.req)).headers["Cache-Control"],"private, no-store, max-age=0");
 x.approve();x.unverified();assert.equal((await request("/webhook",undefined,{event_type:"CHECKOUT.ORDER.APPROVED",resource:{id:ORDER}})).status,403);
 assert.equal(x.obs.captures,0);
});
test("live storage state is confined to exact bucket and live paths",async()=>{
 const seen=[],bucket={name:config.bucket,file:p=>{seen.push(p);return {download:async()=>[Buffer.from("{}")]}}};
 assert.throws(()=>makeLiveState({...bucket,name:"planner"}));
 const state=makeLiveState(bucket);await state.get("orders",ORDER);
 await assert.rejects(state.get("sandbox",ORDER));await assert.rejects(state.get("orders","../evil"));
 assert.deepEqual(seen,["shop-state/live/orders/"+ORDER+".json"]);
});

test("production config response only reveals public client ID after both gates",()=>{
 const enabled=fixture();assert.deepEqual(enabled.shop.config(),{mode:"production",enabled:true,approved:true,clientId:config.clientId,currency:"USD"});
 for(const override of [{liveSalesEnabled:false},{launchApproved:false}]){
  const x=fixture(override);assert.deepEqual(x.shop.config(),{mode:"production",enabled:false});assert.equal(x.obs.creates,0);
 }
});
test("exact real capture dispute filter recognizes documented empty representations; unknown body or 400 is never clearance",async()=>{
 const validLink={rel:"self",href:"https://api-m.paypal.com/v1/customer/disputes",method:"GET"};
 for(const [body,expected] of [[{items:[],links:[]},true],[{links:[validLink]},true],[{},false],[{items:[],links:[{rel:"next",href:"https://api-m.paypal.com/v1/customer/disputes?page=2"}]},false],[{items:[{status:"OPEN"}],links:[validLink]},false],[{links:[{rel:"self",href:"https://example.test/disputes"}]},false]]){
  const paths=[];const pp=livePayPal({...config,liveSalesEnabled:false},"S".repeat(50),{fetcher:async u=>{paths.push(u);return json(u.includes("oauth2")?{access_token:"fake",expires_in:300}:body)}});
  assert.equal(await pp.noDisputes(CAP),expected);assert.ok(paths[1].endsWith("?disputed_transaction_id="+CAP));
 }
 let calls=0;const pp=livePayPal({...config,liveSalesEnabled:false},"S".repeat(50),{fetcher:async u=>{calls++;return u.includes("oauth2")?json({access_token:"fake",expires_in:300}):{ok:false,status:400}}});
 await assert.rejects(pp.noDisputes(CAP));assert.equal(calls,2);
});
