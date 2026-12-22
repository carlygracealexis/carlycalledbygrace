"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),vm=require("node:vm"),{webcrypto}=require("node:crypto");
const {signedDownload,approvedConfig}=require("./ccbg-live-api.js");
const NOW=Date.UTC(2026,11,22,18,0,0);
const config={mode:"production",enabled:true,approved:true,clientId:"X".repeat(80),currency:"USD"};
const result=(override={})=>{
 const p=new URLSearchParams({generation:"123456", "X-Goog-Algorithm":"GOOG4-RSA-SHA256","X-Goog-Credential":"shop-live-runtime@ccbg-digital-shop.iam.gserviceaccount.com/20261222/auto/storage/goog4_request","X-Goog-Date":"20261222T180000Z","X-Goog-Expires":"300","X-Goog-SignedHeaders":"host","X-Goog-Signature":"a".repeat(512),"response-content-type":"audio/mpeg","response-content-disposition":'attachment; filename="Break the Jar.mp3"'});
 return {mode:"production",status:"COMPLETED",sku:"CCBG-MUS-0001",expiresAt:NOW+300000,downloadUrl:"https://storage.googleapis.com/ccbg-digital-shop.firebasestorage.app/private-music/CCBG-MUS-0001/Break%20the%20Jar.mp3?"+p,...override};
};
test("signed GCS URL permits fixed host, exact private SKU and generation, five minute signature",()=>{
 const r=result();assert.deepEqual(signedDownload(r,NOW),{url:r.downloadUrl,expiresAt:r.expiresAt});
 const z=result();z.sku="CCBG-MUS-0004";z.downloadUrl=z.downloadUrl.replace("CCBG-MUS-0001/Break%20the%20Jar.mp3","CCBG-MUS-0004/collection.zip").replace("audio%2Fmpeg","application%2Fzip").replace("Break+the+Jar.mp3","Collection.zip");
 assert.equal(signedDownload(z,NOW).url,z.downloadUrl);
});
test("reject HTTP, malicious host, credentials, traversal, wrong SKU, public/Sandbox object and expiry",()=>{
 const r=result(),bad=[
 r.downloadUrl.replace("https:","http:"),
 r.downloadUrl.replace("storage.googleapis.com","storage.googleapis.com.attacker.test"),
 r.downloadUrl.replace("storage.googleapis.com","user:pass@storage.googleapis.com"),
 r.downloadUrl.replace("storage.googleapis.com","storage.googleapis.com:443"),
 r.downloadUrl.replace("/private-music/","/public/../private-music/"),
 r.downloadUrl.replace("/private-music/","/private-music%2f"),
 r.downloadUrl.replace("/private-music/","/private-shop-test/"),
 r.downloadUrl.replace("CCBG-MUS-0001","CCBG-MUS-0002"),
 r.downloadUrl.replace("firebasestorage.app","firebasestorage.attacker.test"),
 r.downloadUrl.replace("generation=123456","generation="),
 r.downloadUrl+"&generation=999",
 r.downloadUrl+"&unexpected=1",
 r.downloadUrl.replace("X-Goog-Expires=300","X-Goog-Expires=999"),
 r.downloadUrl.replace("X-Goog-Date=20261222T180000Z","X-Goog-Date=20261222T170000Z"),
 r.downloadUrl.replace("shop-live-runtime","shop-runtime"),
 r.downloadUrl.replace("response-content-type=audio%2Fmpeg","response-content-type=text%2Fhtml")
 ];
 for(const downloadUrl of bad)assert.throws(()=>signedDownload({...r,downloadUrl},NOW),undefined,downloadUrl.slice(0,70));
 for(const override of [{expiresAt:NOW-1},{expiresAt:NOW+999999},{mode:"sandbox"},{sku:"CCBG-MUS-0002"},{status:"PENDING"}])assert.throws(()=>signedDownload({...r,...override},NOW));
});
test("configuration must expressly indicate approved live mode and non-Sandbox SDK ID",()=>{
 assert.equal(approvedConfig(config),true);
 for(const c of [{enabled:false},{approved:false},{mode:"sandbox"},{clientId:"bad"},{currency:"EUR"},{clientId:"AXpnOuIWPj18v3zR7M4Iiz8Ua7QdKpHBKW7gAw_IVUXJ3SsQYKNv87_jRYjMSZ1fRFt08YT4l83gmval"}])assert.equal(approvedConfig({...config,...c}),false);
});
const SRC=fs.readFileSync("gothic-ipod-live.js","utf8");
function fixture({gate=false,search="",server=config}={}){
 let ppConfig,serverConfig=server;const calls=[],scripts=[],nav=[],store=new Map();
 function el(tag){
  return{tag,children:[],hidden:false,append(...x){this.children.push(...x)},remove(){},setAttribute(){},replaceChildren(){this.children=[]},addEventListener(kind,fn){this[kind]=fn},dataset:{}};
 }
 function flatten(node){return[node,...node.children.flatMap(flatten)]}
 const root=el("div"),head=el("head");
 head.append=s=>{scripts.push(s.src);s.onload()};
 const window={location:{search,replace:u=>nav.push(u)},CCBG_LIVE_API:{
  approvedConfig,ID:/^[A-Z0-9]{10,32}$/,CLAIM:/^[A-Za-z0-9_-]{43}$/,SKU:/^CCBG-MUS-[0-9]{4}$/,randomClaim:()=>"A".repeat(43),
  receiptLink:(id,secret)=>"https://carlycalledbygrace.com/shop-recover.html#"+id+"."+secret,
  post:async(path,body)=>{calls.push({path,body});if(path==="/config")return serverConfig;if(path==="/create")return{orderId:"0SB2310230432384C"};if(path==="/capture")return{mode:"production",status:"COMPLETED",recoverySecret:"B".repeat(43)};throw Error("Unknown")}
 },ccbgPayPalLive:{FUNDING:{PAYPAL:"paypal"},Buttons:opts=>{ppConfig=opts;return{isEligible:()=>true,render:async()=>{}}}}};
 const context={window,document:{createElement:el,head},URL,URLSearchParams,Intl,crypto:webcrypto,
  sessionStorage:{getItem:k=>store.get(k)||null,setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)},
  setTimeout,clearTimeout};
 vm.runInNewContext(gate?SRC.replace("const BUILD_APPROVED=false","const BUILD_APPROVED=true"):SRC,context);
 const controller=window.CCBG_IPOD_LIVE(root);
 return {controller,calls,scripts,nav,store,pp:()=>ppConfig,disable:()=>{serverConfig={mode:"production",enabled:false}},find:id=>flatten(root).find(e=>e.id===id),root};
}
const track={sku:"CCBG-MUS-0001",priceCents:199,currency:"USD"};
test("default build and all Sandbox visits make zero live configuration/SDK/order requests",async()=>{
 for(const x of [fixture(),fixture({gate:true,search:"?shopTest=1"}),fixture({gate:true,search:"?shopTest=2"}),fixture({gate:true,search:"?shopTest=bogus"})]){
  assert.equal(x.controller,null);assert.equal(x.scripts.length,0);assert.equal(x.calls.length,0);assert.equal(x.root.children.length,0);
 }
});
test("even opt-in build stays inert unless server explicitly enables; test-only products denied",async()=>{
 const x=fixture({gate:true,server:{mode:"production",enabled:false}});await x.controller.ready;
 x.controller.select(track);assert.equal(x.find("ipod-buy-live").hidden,true);
 await x.find("ipod-buy-live").click();assert.equal(x.scripts.length,0);assert.equal(x.calls.filter(c=>c.path==="/create").length,0);
 const y=fixture({gate:true});await y.controller.ready;assert.equal(y.controller.select({...track,sandboxOnly:true}),false);assert.equal(y.find("ipod-buy-live").hidden,true);
});
test("approved live checkout loads SDK only after click; rechecks config before creating; server-only capture",async()=>{
 const x=fixture({gate:true});await x.controller.ready;assert.equal(x.scripts.length,0);
 assert.equal(x.controller.select(track),true);await x.find("ipod-buy-live").click();
 assert.equal(x.scripts.length,1);assert.equal(new URL(x.scripts[0]).hostname,"www.paypal.com");assert.equal(x.calls.filter(c=>c.path==="/create").length,0);
 const id=await x.pp().createOrder();assert.equal(id,"0SB2310230432384C");
 assert.equal(await x.pp().createOrder(),id);assert.equal(x.calls.filter(c=>c.path==="/create").length,1);
 assert.equal(x.calls.find(c=>c.path==="/create").body.sku,track.sku);
 assert.equal(Object.hasOwn(x.calls.find(c=>c.path==="/create").body,"priceCents"),false);
 await x.pp().onApprove({orderID:"WRONGORDER123"});assert.equal(x.calls.filter(c=>c.path==="/capture").length,0);
 await x.pp().onApprove({orderID:id});assert.equal(x.calls.filter(c=>c.path==="/capture").length,1);
 assert.equal(x.store.size,0);assert.equal(x.nav.length,1);assert.equal(x.nav[0],"https://carlycalledbygrace.com/shop-recover.html#"+id+"."+"B".repeat(43));
});
test("server disables after SDK load; createOrder cannot create charge/order",async()=>{
 const x=fixture({gate:true});await x.controller.ready;x.controller.select(track);await x.find("ipod-buy-live").click();x.disable();
 await assert.rejects(x.pp().createOrder());assert.equal(x.calls.filter(c=>c.path==="/create").length,0);
});
