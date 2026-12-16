"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const vm=require("node:vm");
const fs=require("node:fs");
const path=require("node:path");
const {webcrypto}=require("node:crypto");
const src=fs.readFileSync(path.join(__dirname,"../../../gothic-ipod-delivery.js"),"utf8");
const ORDER="0SB2310230432384C";
function fixture(enable,statusCode=200){
 const requests=[],downloads=[];
 function node(tag){
  return {tag,children:[],append(x){this.children.push(x);}, remove(){},
   addEventListener(_type,fn){this.click=fn;},after(x){this.afterElement=x;},
   submit(){downloads.push({action:this.action,method:this.method,fields:Object.fromEntries(this.children.map(x=>[x.name,x.value]))});}};
 }
 const window={},root=node("article"),status=node("p");
 const env={window,crypto:webcrypto,btoa,URL,Date,document:{createElement:node},
  fetch:async(url,opts)=>{requests.push({url,opts,payload:JSON.parse(opts.body)});
   return url.endsWith("/create")?{ok:true,json:async()=>({orderId:ORDER})}
    :{ok:statusCode===200,json:async()=>({status:"COMPLETED",mode:"sandbox",expiresAt:Date.now()+900000})};}};
 vm.runInNewContext(enable?src.replace("ENABLE_SANDBOX_DELIVERY=false","ENABLE_SANDBOX_DELIVERY=true"):src,env);
 return {api:window.CCBG_MUSIC_DELIVERY(root,status),requests,downloads,status};
}
test("production homepage delivery flag is off by default",()=>{
 const x=fixture(false);assert.equal(x.api,null);assert.equal(x.requests.length,0);
});
test("browser automatically posts one download claim only after a verified Sandbox response",async()=>{
 const x=fixture(true);
 await x.api.create("CCBG-MUS-0001");
 assert.equal(x.downloads.length,0);
 assert.throws(()=>x.api.approve({orderID:"DIFFERENTORDER"}));
 await x.api.approve({orderID:ORDER});
 assert.equal(x.downloads.length,1);
 const d=x.downloads[0];
 assert.ok(d.action.endsWith("/download"));assert.ok(!d.action.includes("?"));
 assert.equal(d.method,"POST");assert.equal(d.fields.orderId,ORDER);
 assert.equal(d.fields.claim,x.requests[0].payload.claim);
 assert.match(x.status.textContent,/Sandbox payment verified/);
});
test("browser does not download on failed server verification",async()=>{
 const x=fixture(true,409);await x.api.create("CCBG-MUS-0001");await x.api.approve({orderID:ORDER});
 assert.equal(x.downloads.length,0);
 assert.match(x.status.textContent,/verification couldn’t finish/);
});
