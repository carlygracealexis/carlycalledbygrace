"use strict";
const fs=require("node:fs"),path=require("node:path"),crypto=require("node:crypto");
const {sourceFor,download,thumbnail}=require("./study-portraits.cjs");
const ROOT="study-notes/entry-covers";
const SAFE=/^[a-f0-9]{32}-[a-f0-9]{14}\.webp$/;
const CATALOGS=new Set(["the book vault","places of the bible","bible player cards"]);
function coverSource(page,props,database){
  if(!CATALOGS.has(String(database).trim().toLowerCase()))return null;
  // Explicit image field wins; a Notion page's decorative cover can be different.
  const property=sourceFor(props?.["Cover Image"]);
  if(property)return property;
  return sourceFor({type:"files",files:[page?.cover]});
}
function coverName(id,source){
  const key=id.replace(/-/g,"").toLowerCase();
  if(!/^[a-f0-9]{32}$/.test(key))throw Error("Unexpected cover page ID");
  const rev=crypto.createHash("sha256").update("webp-cover-1200-v1:"+source.origin+source.pathname).digest("hex").slice(0,14);
  return key+"-"+rev+".webp";
}
async function buildEntryCovers(candidates){
  fs.mkdirSync(ROOT,{recursive:true});
  const out={},keep=new Set(),queue=[...candidates];let failures=0,next=0;
  async function work(){
    while(next<queue.length){
      const [id,source]=queue[next++];
      try{
        const name=coverName(id,source),target=path.join(ROOT,name);
        if(!fs.existsSync(target))fs.writeFileSync(target,thumbnail(await download(source),"cover"),{mode:0o644});
        keep.add(name); out[id]=name;
      }catch{failures++;}
    }
  }
  await Promise.all(Array.from({length:Math.min(queue.length,4)},work));
  for(const name of fs.readdirSync(ROOT))if(SAFE.test(name)&&!keep.has(name))fs.rmSync(path.join(ROOT,name),{force:true});
  console.log("Public individual book, place and person covers: "+keep.size+"; unavailable: "+failures);
  return Object.fromEntries(Object.entries(out).sort(([a],[b])=>a.localeCompare(b)));
}
module.exports={coverSource,coverName,buildEntryCovers};
