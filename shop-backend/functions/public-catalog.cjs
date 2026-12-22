"use strict";
const {readFileSync,writeFileSync,lstatSync,realpathSync,openSync,readSync,closeSync}=require("node:fs");
const {resolve,relative,sep,extname}=require("node:path");
const {execFileSync}=require("node:child_process");

const SKU=/^CCBG-MUS-[0-9]{4}$/;
const PREVIEW=/^\.\/audio\/[a-z0-9-]+-preview(?:-[0-9]+)?\.mp3$/;
const ART=/^\.\/artwork\/[a-z0-9-]+\.(?:png|jpg|webp)$/;
const ALLOWED=new Set(["title","artist","priceCents","currency","preview","kind","artwork","tracks","sandboxOnly"]);
const obj=o=>o&&typeof o==="object"&&!Array.isArray(o);
const clean=(s,n)=>typeof s==="string"&&s.length>0&&s.length<=n&&s===s.trim()&&!/[\u0000-\u001f\u007f]/.test(s);
function invalid(sku,why){throw new Error("Invalid product "+sku+": "+why);}
function publicProducts(catalog){
 if(!obj(catalog)||!Object.keys(catalog).length)throw new Error("A nonempty product catalog is required.");
 const previews=new Set();
 const result=Object.entries(catalog).map(([sku,p])=>{
  if(!SKU.test(sku)||!obj(p))invalid(sku,"invalid SKU or record");
  if(Object.keys(p).some(k=>!ALLOWED.has(k)))invalid(sku,"unknown field; do not put private asset paths or credentials in this catalog");
  const {title,artist,priceCents,currency,preview,kind="track",artwork,tracks,sandboxOnly}=p;
  if(!clean(title,100)||!clean(artist,100))invalid(sku,"invalid title or artist");
  if(!Number.isSafeInteger(priceCents)||priceCents<1||priceCents>999999||currency!=="USD")invalid(sku,"set USD and integer price in cents");
  if(typeof preview!=="string"||!PREVIEW.test(preview)||previews.has(preview))invalid(sku,"preview must be a unique local short MP3");
  if(artwork!==undefined&&(typeof artwork!=="string"||!ART.test(artwork)))invalid(sku,"artwork must be local PNG, JPG, or WebP");
  if(sandboxOnly!==undefined&&typeof sandboxOnly!=="boolean")invalid(sku,"sandboxOnly must be boolean");
  if(!["track","collection"].includes(kind))invalid(sku,"kind must be track or collection");
  if(kind==="track"&&tracks!==undefined)invalid(sku,"only collections can declare member SKUs");
  if(kind==="collection"&&(!Array.isArray(tracks)||tracks.length<2||tracks.length>30||
    new Set(tracks).size!==tracks.length||tracks.some(t=>typeof t!=="string"||!SKU.test(t))))
    invalid(sku,"collection requires 2–30 distinct member SKUs");
  previews.add(preview);
  return {sku,title,artist,priceCents,currency,preview,...(p.kind?{kind}:{}),
    ...(artwork?{artwork}:{}),...(tracks?{tracks:[...tracks]}:{}),...(sandboxOnly?{sandboxOnly:true}:{})};
 });
 const map=new Map(result.map(p=>[p.sku,p]));
 for(const p of result.filter(p=>p.kind==="collection")){
  for(const sku of p.tracks){
   const member=map.get(sku);
   if(!member||member.kind==="collection"||(!p.sandboxOnly&&member.sandboxOnly))
    invalid(p.sku,"invalid collection member "+sku);
  }
 }
 return result;
}
function script(catalog){
 const data=JSON.stringify(publicProducts(catalog),null,2).replace(/</g,"\\u003c").replace(/\u2028/g,"\\u2028").replace(/\u2029/g,"\\u2029");
 return "// Generated from shop-backend/functions/products.json. Do not edit.\nwindow.CCBG_SHOP_PRODUCTS = "+data+";\n";
}
function checkPublicFiles(products,root){
 const base=realpathSync(root);
 for(const product of products){
  for(const [type,asset] of [["preview",product.preview],["artwork",product.artwork]]){
   if(!asset)continue;
   const absolute=resolve(base,asset);
   const file=lstatSync(absolute);
   const actual=relative(base,realpathSync(absolute));
   if(!file.isFile()||actual.startsWith(".."+sep)||actual===".."||actual.split(sep)[0]!==typePrefix(type)||
     file.size<1||file.size>6*1024*1024)invalid(product.sku,"invalid "+type+" file "+asset);
  }
 }
}
const typePrefix=type=>type==="artwork"?"artwork":"audio";
function probeMP3(file){
 let data;
 try{
  data=execFileSync("ffprobe",["-v","error","-protocol_whitelist","file","-select_streams","a",
   "-show_entries","format=format_name,duration:stream=codec_name","-of","json",file],
   {encoding:"utf8",timeout:15000,maxBuffer:65536,stdio:["ignore","pipe","pipe"]});
 }catch(error){
  if(error.code==="ENOENT")throw new Error("Install ffprobe before publishing; public previews must be duration-checked.");
  throw new Error("ffprobe could not verify the public preview.");
 }
 return JSON.parse(data);
}
function rasterSignature(file){
 const fd=openSync(file,"r"),b=Buffer.alloc(16);let size;
 try{size=readSync(fd,b,0,16,0);}finally{closeSync(fd);}
 switch(extname(file)){
  case ".png":return size>=16&&b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))&&b.toString("ascii",12,16)==="IHDR";
  case ".jpg":return size>=3&&b[0]===255&&b[1]===216&&b[2]===255;
  case ".webp":return size>=16&&b.toString("ascii",0,4)==="RIFF"&&b.toString("ascii",8,12)==="WEBP"&&["VP8 ","VP8L","VP8X"].includes(b.toString("ascii",12,16));
  default:return false;
 }
}
function checkPublicMedia(products,root,{probe=probeMP3}={}){
 for(const p of products){
  const info=probe(resolve(root,p.preview));
  const seconds=Number(info?.format?.duration);
  if(info?.format?.format_name!=="mp3"||!info?.streams?.some(s=>s.codec_name==="mp3")||
    !Number.isFinite(seconds)||seconds<=0||seconds>60.2)invalid(p.sku,"public preview is not an MP3 of 60 seconds or less");
  if(p.artwork&&!rasterSignature(resolve(root,p.artwork)))invalid(p.sku,"artwork bytes do not match the PNG, JPG, or WebP extension");
 }
}
if(require.main===module){
 const catalog=require("./products.json");
 const root=resolve(__dirname,"../..");
 const output=resolve(root,"gothic-ipod-products.js");
 const products=publicProducts(catalog);
 checkPublicFiles(products,root);
 checkPublicMedia(products,root);
 const expected=script(catalog);
 if(process.argv.includes("--check")){
  if(readFileSync(output,"utf8")!==expected)throw new Error("Run node shop-backend/functions/public-catalog.cjs to refresh the player catalog.");
 }else writeFileSync(output,expected);
}
module.exports={publicProducts,script,checkPublicFiles,checkPublicMedia};
