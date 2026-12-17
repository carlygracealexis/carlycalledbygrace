"use strict";
const fs=require("node:fs");
const path=require("node:path");
const {spawnSync}=require("node:child_process");
const https=require("node:https");
const dns=require("node:dns/promises");
const {BlockList,isIP}=require("node:net");
const {createHash}=require("node:crypto");
const MAX=10*1024*1024;
const NOTION_MEDIA=/^(?:(?:prod-files-secure|secure\.notion-static)\.(?:s3(?:[.-][a-z0-9-]+)?\.)?amazonaws\.com|(?:[a-z0-9-]+\.)*notionusercontent\.com|(?:[a-z0-9-]+\.)*notion-static\.com|s3(?:[.-][a-z0-9-]+)?\.amazonaws\.com)$/i;
const nonPublic=new BlockList();
for(const [ip,cidr] of [
 ["0.0.0.0",8],["10.0.0.0",8],["100.64.0.0",10],["127.0.0.0",8],["169.254.0.0",16],
 ["172.16.0.0",12],["192.0.0.0",24],["192.0.2.0",24],["192.88.99.0",24],["192.168.0.0",16],
 ["198.18.0.0",15],["198.51.100.0",24],["203.0.113.0",24],["224.0.0.0",4],["240.0.0.0",4]
])nonPublic.addSubnet(ip,cidr,"ipv4");
const publicIPv4=ip=>isIP(ip)===4&&!nonPublic.check(ip,"ipv4");
function imageType(b){
 if(b.length<12)return "";
 if(b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))return "png";
 if(b[0]===255&&b[1]===216&&b[2]===255)return "jpg";
 if(/^GIF8[79]a$/.test(b.toString("ascii",0,6)))return "gif";
 if(b.toString("ascii",0,4)==="RIFF"&&b.toString("ascii",8,12)==="WEBP")return "webp";
 if(b.toString("ascii",4,8)==="ftyp"&&/^(?:avif|avis)$/.test(b.toString("ascii",8,12)))return "avif";
 return "";
}
async function download(u,external,signal,redirects=0){
 if(u.protocol!=="https:"||u.username||u.password||u.port||isIP(u.hostname)||
    !/^(?:[a-z0-9-]+\.)+[a-z0-9-]+$/i.test(u.hostname)||(!external&&!NOTION_MEDIA.test(u.hostname)))return null;
 const answers=await dns.lookup(u.hostname,{family:4,all:true});
 if(!answers.length||answers.some(({address})=>!publicIPv4(address))||signal.aborted)return null;
 const address=answers[0].address;
 const response=await new Promise((resolve,reject)=>{
  // Connect to the checked address, retaining the hostname for TLS. No auth headers are sent.
  const req=https.get(u,{agent:false,signal,family:4,autoSelectFamily:false,
   lookup:(_name,opts,done)=>opts.all?done(null,[{address,family:4}]):done(null,address,4),
   headers:{Accept:"image/png,image/jpeg,image/gif,image/webp,image/avif"}},resolve);
  req.on("error",reject);
 });
 if([301,302,303,307,308].includes(response.statusCode)){
  const next=response.headers.location;
  response.destroy();
  return next&&redirects<3?download(new URL(next,u),external,signal,redirects+1):null;
 }
 if(response.statusCode!==200||Number(response.headers["content-length"])>MAX){response.destroy();return null;}
 const chunks=[];let size=0;
 for await(const chunk of response){
  size+=chunk.length;
  if(size>MAX){response.destroy();return null;}
  chunks.push(chunk);
 }
 return Buffer.concat(chunks);
}
async function copyMedia(url,{external=false,cover=false}={}){
 try{
  let b=await download(new URL(url),external,AbortSignal.timeout(20000));
  let ext=b&&imageType(b);if(!ext)return "";
  if(cover){
   const resized=spawnSync("python3",[path.join(__dirname,"cathedral-cover.py")],{input:b,timeout:15000,maxBuffer:2*1024*1024});
   if(resized.status!==0||imageType(resized.stdout)!=="webp")return "";
   b=resized.stdout;ext="webp";
  }
  const name=createHash("sha256").update(b).digest("hex")+"."+ext;
  const dir=cover?"notion-assets":path.join("study-notes","media");fs.mkdirSync(dir,{recursive:true});const file=path.join(dir,name);
  try{fs.writeFileSync(file,b,{flag:"wx",mode:0o644})}catch(e){if(e.code!=="EEXIST")throw e}
  return "./"+dir.split(path.sep).join("/")+"/"+name;
 }catch{return ""}
}
module.exports={copyMedia,imageType,publicIPv4};
