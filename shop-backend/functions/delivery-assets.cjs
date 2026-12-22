"use strict";
// Storage adapter only. Caller must authorize the paid receipt before calling
// openSandbox/signProduction, and persist the resolved generation with the order.
const SKU=/^CCBG-MUS-[0-9]{4}$/;
const GENERATION=/^[1-9][0-9]{0,24}$/;
const WINDOW=5*60*1000;
const TEST="private-shop-test/shared/";
const PRIVATE="private-music/";
const WAV="audio/wav",MP3="audio/mpeg",ZIP="application/zip";
const MiB=1024*1024;
class AssetUnavailable extends Error {
 constructor(){super("DELIVERY_ASSET_UNAVAILABLE");this.code="DELIVERY_ASSET_UNAVAILABLE";}
}
const fail=()=>{throw new AssetUnavailable();};
function safeDownloadName(title){
 const filename=String(title||"CCBG Download").normalize("NFKD").replace(/[^a-z0-9 -]/gi," ").replace(/ +/g," ").trim().slice(0,90);
 return filename||"CCBG Download";
}
function makeDeliveryAssets({bucket, mode, allowSandboxZip=false, legacyBreakTheJarName, now=Date.now}){
 if(!bucket||!["sandbox","production"].includes(mode))throw new TypeError("Indicate an explicit delivery mode.");
 if(legacyBreakTheJarName!==undefined&&
   (typeof legacyBreakTheJarName!=="string"||!/^[a-z0-9][a-z0-9 _-]{0,100}\.mp3$/i.test(legacyBreakTheJarName)))
  throw new TypeError("Invalid legacy master filename.");
 function expected(product){
  const {sku,kind="track",sandboxOnly}=product||{};
  if(typeof sku!=="string"||!SKU.test(sku)||!["track","collection"].includes(kind))fail();
  if(mode==="production"&&sandboxOnly)fail();
  const collection=kind==="collection";
  if(mode==="sandbox"){
   if(collection&&!allowSandboxZip)fail();
   return collection
    ? {path:TEST+"download-test.zip",contentType:ZIP,ext:"zip",maximum:MiB}
    : {path:TEST+"download-test.wav",contentType:WAV,ext:"wav",maximum:MiB};
  }
  const file=collection?"collection.zip":sku==="CCBG-MUS-0001"&&legacyBreakTheJarName?legacyBreakTheJarName:"master.mp3";
  return {path:PRIVATE+sku+"/"+file,contentType:collection?ZIP:MP3,ext:collection?"zip":"mp3",
   maximum:collection?251*MiB:50*MiB};
 }
 function descriptor(product, generation, size){
  const e=expected(product);
  if(typeof generation!=="string"||!GENERATION.test(generation)||!Number.isSafeInteger(size)||size<1||size>e.maximum)fail();
  const name=safeDownloadName(product.title)+(mode==="sandbox"?" - Sandbox Download Test":"")+"."+e.ext;
  return {sku:product.sku,kind:product.kind||"track",sandboxOnly:product.sandboxOnly===true,
   title:product.title,path:e.path,generation,size,name,contentType:e.contentType};
 }
 async function inspect(product){
  const e=expected(product);
  const [meta]=await bucket.file(e.path).getMetadata();
  if(!meta||meta.contentType!==e.contentType||meta.metadata?.firebaseStorageDownloadTokens||
    (mode==="production"&&!/^private,\s*no-store$/i.test(meta.cacheControl||"")))fail();
  return descriptor(product,String(meta.generation),Number(meta.size));
 }
 function check(saved){
  const wanted=descriptor(saved,saved.generation,saved.size);
  if(saved.path!==wanted.path||saved.contentType!==wanted.contentType||saved.name!==wanted.name)fail();
  return wanted;
 }
 function openSandbox(saved){
  if(mode!=="sandbox")fail();
  const d=check(saved);
  return {stream:bucket.file(d.path,{generation:d.generation}).createReadStream(),size:d.size,name:d.name,contentType:d.contentType};
 }
 async function revalidate(saved){
  if(mode!=="production")fail();
  const d=check(saved);
  const file=bucket.file(d.path,{generation:d.generation});
  // Bind to the verified generation. Refuse to sign if the immutable record no
  // longer exists, has changed MIME/size or gained a persistent public token.
  const [meta]=await file.getMetadata();
  if(!meta||String(meta.generation)!==d.generation||Number(meta.size)!==d.size||
    meta.contentType!==d.contentType||!/^private,\s*no-store$/i.test(meta.cacheControl||"")||
    meta.metadata?.firebaseStorageDownloadTokens)fail();
  return {file,descriptor:d};
 }
 async function signProduction(saved, expiresAt){
  if(!Number.isSafeInteger(expiresAt)||expiresAt<=now()||expiresAt>now()+WINDOW)fail();
  const {file,descriptor:d}=await revalidate(saved);
  const [url]=await file.getSignedUrl({
   version:"v4",action:"read",expires:expiresAt,
   responseDisposition:'attachment; filename="'+d.name+'"',
   responseType:d.contentType,queryParams:{generation:d.generation}
  });
  return {url,expiresAt};
 }
 return {inspect,openSandbox,signProduction,revalidate};
}
module.exports={makeDeliveryAssets,AssetUnavailable};
