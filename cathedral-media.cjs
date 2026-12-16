"use strict";
const fs=require("node:fs");
const path=require("node:path");
const {createHash}=require("node:crypto");
const MAX=10*1024*1024;
function imageType(b){
 if(b.length<12)return "";
 if(b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))return "png";
 if(b[0]===255&&b[1]===216&&b[2]===255)return "jpg";
 if(/^GIF8[79]a$/.test(b.toString("ascii",0,6)))return "gif";
 if(b.toString("ascii",0,4)==="RIFF"&&b.toString("ascii",8,12)==="WEBP")return "webp";
 if(b.toString("ascii",4,12)==="ftypavif")return "avif";
 return "";
}
async function copyMedia(url){
 const u=new URL(url);
 if(u.protocol!=="https:"||u.username||u.password||u.port||
 !/^(?:(?:prod-files-secure|secure\.notion-static)\.(?:s3(?:[.-][a-z0-9-]+)?\.)?amazonaws\.com|(?:[a-z0-9-]+\.)*notionusercontent\.com|(?:[a-z0-9-]+\.)*notion-static\.com|s3(?:[.-][a-z0-9-]+)?\.amazonaws\.com)$/i.test(u.hostname))return "";
 try{
  const r=await fetch(u,{redirect:"error",signal:AbortSignal.timeout(20000)});
  if(!r.ok||Number(r.headers.get("content-length"))>MAX||!r.body)return "";
  const chunks=[];let size=0;
  for await(const c of r.body){size+=c.length;if(size>MAX)return "";chunks.push(Buffer.from(c))}
  const b=Buffer.concat(chunks),ext=imageType(b);if(!ext)return "";
  const name=createHash("sha256").update(b).digest("hex")+"."+ext;
  const dir=path.join("study-notes","media");fs.mkdirSync(dir,{recursive:true});const file=path.join(dir,name);
  try{fs.writeFileSync(file,b,{flag:"wx",mode:0o644})}catch(e){if(e.code!=="EEXIST")throw e}
  return "./study-notes/media/"+name;
 }catch{return ""}
}
module.exports={copyMedia,imageType};
