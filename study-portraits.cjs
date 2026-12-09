"use strict";
const fs=require("node:fs"), path=require("node:path"), crypto=require("node:crypto");
const {spawnSync}=require("node:child_process");
const ROOT="study-notes/portraits";
const SAFE_ID=/^[a-f0-9]{32}$/;
const SAFE_THUMB=/^[a-f0-9]{32}-[a-f0-9]{14}\.webp$/;
const MAX=8*1024*1024;
function sourceFor(property){
  if(property?.type!=="files")return null;
  for(const file of property.files||[]){
    if(file?.type!=="file")continue;
    try{
      const u=new URL(file.file.url);
      if(u.protocol==="https:"&&!u.port&&!u.username&&!u.password&&
        /^prod-files-secure\.s3(?:\.[a-z0-9-]+)?\.amazonaws\.com$/i.test(u.hostname))return u;
    }catch{}
  }
  return null;
}
function nameFor(id,source){
  if(!SAFE_ID.test(id))throw Error("Unexpected portrait ID");
  const rev=crypto.createHash("sha256").update("webp-192-v1:"+source.origin+source.pathname).digest("hex").slice(0,14);
  return id+"-"+rev+".webp";
}
async function download(source){
  const r=await fetch(source,{redirect:"error",signal:AbortSignal.timeout(18000)});
  if(!r.ok||!r.body||Number(r.headers.get("content-length"))>MAX)throw Error("Portrait not available");
  let total=0;const chunks=[];
  for await(const chunk of r.body){
    total+=chunk.byteLength;
    if(total>MAX)throw Error("Portrait exceeds limit");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}
function thumbnail(bytes,mode="portrait"){
  if(mode!=="portrait"&&mode!=="cover")throw Error("Invalid thumbnail mode");
  const r=spawnSync("python3",["study-thumbnail.py",mode],{input:bytes,timeout:12000,maxBuffer:1048576});
  if(r.status!==0 || !Buffer.isBuffer(r.stdout)||r.stdout.length<16||
    r.stdout.toString("ascii",0,4)!=="RIFF" || r.stdout.toString("ascii",8,12)!=="WEBP")throw Error("Invalid portrait image");
  return r.stdout;
}
async function buildPortraits(index, candidates){
  fs.mkdirSync(ROOT,{recursive:true});
  const refs=new Map();
  for(const row of Object.values(index.entries))for(const card of row.people||[]){
    const id=card.id.replace(/-/g,"").toLowerCase();
    if(!refs.has(id))refs.set(id,[]);
    refs.get(id).push(card);
  }
  let supplied=0,unavailable=0;
  const keep=new Set();
  for(const [id,cards] of refs){
    const source=candidates.get(id);
    if(!SAFE_ID.test(id)||!source)continue;
    try{
      const name=nameFor(id,source),dest=path.join(ROOT,name);
      if(!fs.existsSync(dest)) fs.writeFileSync(dest,thumbnail(await download(source)),{mode:0o644});
      keep.add(name); supplied++;
      cards.forEach(card=>{card.portrait=name;});
    } catch { unavailable++; }
  }
  for(const file of fs.readdirSync(ROOT))if(SAFE_THUMB.test(file)&&!keep.has(file))fs.rmSync(path.join(ROOT,file),{force:true});
  console.log("Public profile portraits: "+supplied+"; unavailable thumbnails: "+unavailable+".");
}
module.exports={sourceFor,nameFor,download,thumbnail,buildPortraits};
