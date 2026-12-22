"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),{Readable}=require("node:stream");
const {makeDeliveryAssets}=require("../delivery-assets.cjs");
const first={sku:"CCBG-MUS-0001",title:"Break the Jar"},collection={sku:"CCBG-MUS-0003",title:"Best Songs",kind:"collection"};
const C=1_000_000;
function store(mime){
 const calls=[];
 const meta={generation:"129483738209423073933",size:"9999",contentType:mime,cacheControl:"private, no-store",metadata:{}};
 const bucket={file(path,options){
  calls.push({path,options});
  return {getMetadata:async()=>[meta],createReadStream:()=>Readable.from("test"),getSignedUrl:async opts=>{
   calls.push(opts);
   return ["https://storage.googleapis.com/dummy"];
  }};
 }};
 return {bucket,meta,calls};
}
test("Sandbox track and collection can only release explicitly allowed synthetic fixtures",async()=>{
 const s=store("audio/wav"),shop=makeDeliveryAssets({...s,mode:"sandbox"});
 const d=await shop.inspect(first);
 assert.equal(d.path,"private-shop-test/shared/download-test.wav");
 assert.equal(shop.openSandbox(d).contentType,"audio/wav");
 assert.throws(()=>shop.openSandbox({...d,path:"private-music/CCBG-MUS-0001/master.mp3"}));
 await assert.rejects(shop.inspect(collection));
 await assert.rejects(shop.signProduction(d,C+1));
 s.meta.contentType="application/zip";
 const z=makeDeliveryAssets({...s,mode:"sandbox",allowSandboxZip:true});
 const cd=await z.inspect(collection);
 assert.equal(cd.path,"private-shop-test/shared/download-test.zip");
 assert.equal(z.openSandbox(cd).contentType,"application/zip");
});
test("Production only signs generation-bound short GET URLs for correct private scope",async()=>{
 const s=store("application/zip"),shop=makeDeliveryAssets({...s,mode:"production",now:()=>C});
 const d=await shop.inspect(collection),until=C+5*60*1000;
 assert.equal(d.path,"private-music/CCBG-MUS-0003/collection.zip");
 const signed=await shop.signProduction(d,until);
 assert.equal(signed.expiresAt,until);
 assert.deepEqual(s.calls.at(-1),{version:"v4",action:"read",expires:until,
  responseDisposition:'attachment; filename="Best Songs.zip"',responseType:"application/zip",
  queryParams:{generation:d.generation}});
 assert.equal(s.calls.at(-2).options.generation,d.generation);
 assert.throws(()=>shop.openSandbox(d));
 for(const t of [C,until+1])await assert.rejects(shop.signProduction(d,t));
 for(const path of ["private-shop-test/shared/download-test.zip","private-music/CCBG-MUS-0001/master.mp3"])
  await assert.rejects(shop.signProduction({...d,path},until));
});
test("Production rejects sandbox-only SKUs, changed storage or persistent tokens",async()=>{
 const s=store("audio/mpeg"),shop=makeDeliveryAssets({...s,mode:"production",legacyBreakTheJarName:"Break the Jar.mp3",now:()=>C});
 const d=await shop.inspect(first);
 assert.equal(d.path,"private-music/CCBG-MUS-0001/Break the Jar.mp3");
 await assert.rejects(shop.inspect({...first,sandboxOnly:true}));
 s.meta.metadata.firebaseStorageDownloadTokens="test";
 await assert.rejects(shop.inspect(first));
 await assert.rejects(shop.signProduction(d,C+1));
 delete s.meta.metadata.firebaseStorageDownloadTokens;
 s.meta.cacheControl="public";
 await assert.rejects(shop.signProduction(d,C+1));
 s.meta.cacheControl="private, no-store";
 s.meta.generation="32";
 await assert.rejects(shop.signProduction(d,C+1));
});
