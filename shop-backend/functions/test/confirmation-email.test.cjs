"use strict";
const {test}=require("node:test");
const assert=require("node:assert/strict");
const {createHash}=require("node:crypto");
const {makeConfirmation,payerEmail}=require("../confirmation-email.cjs");
const recoverySecret="q".repeat(43);
const id="ABCDEF123456";
const paypalId="CAPTURE12345";
const hash=raw=>createHash("sha256").update(raw).digest("hex");
const make=overrides=>{
  const stored=new Map(),requests=[];
  const order={id,status:"COMPLETED",payment_source:{paypal:{email_address:"buyer@example.com",account_id:"payer123"}},
    payer:{email_address:"buyer@example.com",payer_id:"payer123"}};
  let now=4000000;
  const state={
    get:async(kind,id)=>stored.get(kind+"/"+id),
    putOnce:async(kind,id,value)=>{
      const key=kind+"/"+id;
      if(!stored.has(key))stored.set(key,value);
      return stored.get(key);
    }
  };
  let ok=true,getCount=0,captureCorrect=true;
  const confirm=makeConfirmation({state,enabled:true,mode:"sandbox",sandboxTo:"recipient@example.com",
    fromEmail:"receipts@mail.carlycalledbygrace.com",apiKey:"re_test_only",now:()=>now,
    paypal:{get:async orderId=>{assert.equal(orderId,id);getCount++;return order;}},
    verifyCapture:order=>{assert.equal(order.id,id);if(!captureCorrect)throw Error("Rejected");return paypalId;},
    fetcher:async(url,opts)=>{requests.push({url,opts});return {ok,json:async()=>({id:"76543210-1234-4345-9876-000000000026"})};},
    ...overrides});
  const receipt={saved:{orderId:id,title:"Break the Jar",value:"1.99",currency:"USD",recoveryHash:hash(recoverySecret)},
    paid:{verifiedAt:now,captureId:paypalId},recoverySecret};
  return {confirm,receipt,requests,order,stored,setNow:value=>now=value,setOk:value=>ok=value,
    getCount:()=>getCount,rejectCapture:()=>captureCorrect=false};
};
test("sandbox sends only to explicitly configured test inbox with a fragment recovery link",async()=>{
  const m=make();
  assert.equal(await m.confirm(m.receipt),"sent");
  const request=m.requests[0];
  assert.equal(request.url,"https://api.resend.com/emails");
  assert.equal(request.opts.redirect,"error");
  const email=JSON.parse(request.opts.body);
  assert.deepEqual(email.to,["recipient@example.com"]);
  assert.match(email.subject,/^\[Sandbox test\]/);
  assert.match(email.text,/\$1\.99 USD/);
  assert.ok(email.text.includes("https://carlycalledbygrace.com/shop-recover.html?shopTest=1#"+id+"."+recoverySecret));
  assert.ok(!JSON.stringify([...m.stored.values()]).includes(recoverySecret));
  assert.ok(!JSON.stringify([...m.stored.values()]).includes("recipient@example.com"));
});
test("production destination is the verified order wallet email, not browser-provided fields",async()=>{
  const m=make({mode:"production"});
  m.receipt.saved.recipient="attacker@example.net";
  m.receipt.recipient="another@example.net";
  assert.equal(await m.confirm(m.receipt),"sent");
  const email=JSON.parse(m.requests[0].opts.body);
  assert.deepEqual(email.to,["buyer@example.com"]);
  assert.ok(email.text.includes("shop-recover.html#"+id+"."+recoverySecret));
  assert.ok(!email.text.includes("shopTest=1"));
});
test("wallet email optional and conflicting data is not used",()=>{
  assert.equal(payerEmail({status:"COMPLETED",payer:{email_address:"buyer@example.com"}}),null);
  assert.equal(payerEmail({status:"APPROVED",payment_source:{paypal:{email_address:"buyer@example.com"}}}),null);
  assert.equal(payerEmail({status:"COMPLETED",payment_source:{paypal:{email_address:"buyer@example.com\n"}}}),null);
  assert.equal(payerEmail({status:"COMPLETED",payment_source:{paypal:{email_address:"buyer@example.com"}},payer:{email_address:"other@example.com"}}),null);
  assert.equal(payerEmail({status:"COMPLETED",payment_source:{paypal:{}},payer:{email_address:"buyer@example.com"}}),"buyer@example.com");
});
test("unpaid, wrong recovery credential, and missing sandbox allowlist do not email",async()=>{
  const m=make();
  assert.equal(await m.confirm({...m.receipt,paid:null}),"not-authorized");
  assert.equal(await m.confirm({...m.receipt,recoverySecret:"z".repeat(43)}),"not-authorized");
  assert.equal(m.requests.length,0);
  const n=make({sandboxTo:undefined});
  assert.equal(await n.confirm(n.receipt),"not-configured");
  assert.equal(n.requests.length,0);
});
test("rejects failed PayPal revalidation, returns rather than invalidating payment",async()=>{
  const m=make();m.rejectCapture();
  assert.equal(await m.confirm(m.receipt),"retry");
  assert.equal(m.requests.length,0);
});
test("provider failure retries safely with identical payload and idempotency key",async()=>{
  const m=make();m.setOk(false);
  assert.equal(await m.confirm(m.receipt),"retry");
  m.setOk(true);
  assert.equal(await m.confirm(m.receipt),"sent");
  assert.equal(m.requests.length,2);
  assert.equal(m.requests[0].opts.body,m.requests[1].opts.body);
  assert.equal(m.requests[0].opts.headers["Idempotency-Key"],m.requests[1].opts.headers["Idempotency-Key"]);
  assert.equal(await m.confirm(m.receipt),"sent");
  assert.equal(m.requests.length,2);
});
test("recipient changed across retries is rejected, not re-sent to new address",async()=>{
  const m=make({mode:"production"});m.setOk(false);
  assert.equal(await m.confirm(m.receipt),"retry");
  m.order.payment_source.paypal.email_address="other@example.net";
  m.order.payer.email_address="other@example.net";
  assert.equal(await m.confirm(m.receipt),"not-authorized");
  assert.equal(m.requests.length,1);
});
test("provider retry stops before provider's idempotency window can expire",async()=>{
  const m=make();
  m.setOk(false);
  assert.equal(await m.confirm(m.receipt),"retry");
  m.setNow(4000000+23*60*60*1000);
  m.setOk(true);
  assert.equal(await m.confirm(m.receipt),"retry-window-ended");
  assert.equal(m.requests.length,1);
});
test("disabled sender makes no external calls",async()=>{
  const m=make({enabled:false});
  assert.equal(await m.confirm(m.receipt),"disabled");
  assert.equal(m.getCount(),0);
  assert.equal(m.requests.length,0);
});
test("concurrent confirmations use one provider idempotency key and stable content",async()=>{
  const m=make();
  assert.deepEqual(await Promise.all([m.confirm(m.receipt),m.confirm(m.receipt)]),["sent","sent"]);
  assert.ok(m.requests.length>=1);
  assert.equal(new Set(m.requests.map(r=>r.opts.headers["Idempotency-Key"])).size,1);
  assert.equal(new Set(m.requests.map(r=>r.opts.body)).size,1);
  assert.equal([...m.stored.keys()].filter(k=>k.startsWith("email-sent/")).length,1);
});
test("a pending PayPal result never sends even to the sandbox test inbox",async()=>{
  const m=make();
  m.order.status="APPROVED";
  assert.equal(await m.confirm(m.receipt),"not-authorized");
  assert.equal(m.requests.length,0);
});

test("receipt contains a private Download My Purchase button and escaped title",async()=>{
 const m=make();m.receipt.saved.title='<img src=x onerror=alert(1)> & title';
 assert.equal(await m.confirm(m.receipt),"sent");
 const email=JSON.parse(m.requests[0].opts.body);
 assert.ok(email.html.includes("Download My Purchase"));
 assert.ok(email.html.includes("&lt;img src=x onerror=alert(1)&gt; &amp; title"));
 assert.ok(!email.html.includes("<img"));
 assert.ok(email.html.includes("shop-recover.html?shopTest=1#"+id+"."+recoverySecret));
});
