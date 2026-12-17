"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { readBody } = require("./sync-study-content.cjs");
const {copyMedia}=require("./cathedral-media.cjs");
const {SOURCES}=require("./cathedral-catalog.cjs");
const ALLOWED=new Set(Object.values(SOURCES).map(x=>x[0]));

const INCLUDED = new Set(["chapter database", "the book vault", "bible study & sermon notes", "theme passages", "word studies", "related topics jar", "verse map"]);
// Verified Bible/theology study pages without a Notion folder assignment.
const LEGACY_STUDIES = new Set([
  "0e8f8320-16a2-8371-a872-8197934d28ab",
  "22cf8320-16a2-837f-af65-818dc97a87f9",
  "2a6f8320-16a2-82b5-a75f-011b45432f8a",
  "58ff8320-16a2-8300-b317-01565bbf1905",
  "60af8320-16a2-8263-aa41-0188b303cfff",
  "73df8320-16a2-822c-bb1b-818f594e6753",
  "837f8320-16a2-821b-a3e1-8123175b29db",
  "988f8320-16a2-834f-a940-8134c7bf2a8d",
  "998f8320-16a2-83ec-a9d4-81541bf5e219",
  "9f9f8320-16a2-8332-9fbe-01846baa3b2d",
  "aa4f8320-16a2-8222-b480-816e84deba2a",
  "b63f8320-16a2-8369-b0ae-01d59e5e6a7d",
  "ea2f8320-16a2-8339-9154-014598662bf0",
  "efaf8320-16a2-82a8-8b26-817a46200613"
]);
const STUDY_NOTEBOOKS=new Set(["verse of the day","a year through the bible"]);
const PRIORITY = ["f92f8320-16a2-83b9-90a4-812e2ff8971b", "8b4f8320-16a2-8228-889d-01ed0e9a7dae"];
const OUTPUT = "study-notes/synced-bodies";
const filename=(dir,id)=>path.join(dir,id.slice(-2),id+".json");
const NORMALIZE = x => typeof x === "string" ? x.trim().toLowerCase() : "";
const ID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
function select(rows) {
  const out = new Map();
  for (const row of rows ?? []) {
    if (!row || !ID.test(row.id)) continue;
    if(row.sourceId){if(ALLOWED.has(row.sourceId))out.set(row.id,row);continue}
    const source = NORMALIZE(row.database);
    if (!INCLUDED.has(source) && !(source === "notes database" && (NORMALIZE(row.folder) === "bible" || STUDY_NOTEBOOKS.has(NORMALIZE(row.notebook)) || LEGACY_STUDIES.has(row.id)))) continue;
    out.set(row.id, row);
  }
  return out;
}
const wait = ms => new Promise(done => setTimeout(done, ms));
function notionReader(token) {
  let allowedAt = 0;
  return async path => {
    if (!/^(?:\/blocks\/[a-f0-9]{32}\/children\?|\/pages\/[a-f0-9]{32}$)/.test(path)) throw Error("Only chapter block reads are allowed");
    for (let attempt=0;attempt<4;attempt++) {
      await wait(Math.max(0,allowedAt-Date.now()));
      allowedAt = Date.now()+380;
      const res = await fetch("https://api.notion.com/v1"+path,{
        method:"GET",redirect:"error",signal:AbortSignal.timeout(20000),
        headers:{Authorization:"Bearer "+token,"Notion-Version":"2025-09-03"}
      });
      if (res.ok) return res.json();
      if (res.status===429 || res.status>=500) {
        if (attempt<3) await wait(Math.min(60000, Math.max(1000*2**attempt, 1000*(Number(res.headers.get("retry-after"))||0))));
        else throw Error("Temporary Notion API error");
      } else throw Error("Notion read HTTP "+res.status);
    }
  };
}
function hasContent(nodes) {
  return nodes.some(b => b.type==="image" || b.cells?.some(c=>c.some(p=>p.text?.trim())) ||
    (!b.type.startsWith("heading_") && b.text?.some(p=>p.text?.trim())) ||
    (b.children && hasContent(b.children)));
}
function priorImages(body) {
  const found=new Map();
  function visit(nodes){
    for(const node of nodes||[]){
      if(node.type==="image"&&/^[a-f0-9]{32}$/.test(node.blockId||"")&&
        /^\.\/study-notes\/media\/[a-f0-9]{64}\.(?:png|jpg|gif|webp|avif)$/i.test(node.src||"")&&fs.existsSync(node.src))found.set(node.blockId,node.src);
      if(node.children)visit(node.children);
    }
  }
  visit(body?.blocks);
  return found;
}
function needsImageRefresh(body) {
  if (!body || Number(body.omitted?.image)>0) return true;
  function broken(nodes){
    return (nodes||[]).some(b=>(b.type==="image"&&b.blockId&&!fs.existsSync(b.src||""))||broken(b.children));
  }
  return broken(body.blocks);
}
function needsCalloutRefresh(body){
  function hasCallout(nodes){return (nodes||[]).some(n=>n.type==="callout"||hasCallout(n.children));}
  return body?.calloutIcons!==1&&hasCallout(body?.blocks);
}
function loadCached(ids) {
  const entries={};
  for(const id of ids) {
    try {
      const doc=JSON.parse(fs.readFileSync(filename(OUTPUT,id),"utf8"));
      if(doc.id===id && doc.body?.version===1 && Array.isArray(doc.body.blocks))entries[id]=doc.body;
    } catch(error) { if(error.code!=="ENOENT")throw error; }
  }
  return entries;
}
function writeBodies(entries) {
  const staging=fs.mkdtempSync("study-notes/.study-stage-");
  try {
    for(const [id,body] of Object.entries(entries)) {
      const dest=filename(staging,id);
      fs.mkdirSync(path.dirname(dest),{recursive:true});
      fs.writeFileSync(dest,JSON.stringify({id,body})+"\n",{mode:0o644});
    }
    fs.rmSync(OUTPUT,{recursive:true,force:true});
    fs.renameSync(staging,OUTPUT);
  } finally { fs.rmSync(staging,{recursive:true,force:true}); }
}
async function main() {
  const token=process.env.NOTION_TOKEN;
  if(!token)throw Error("Notion sync access is unavailable.");
  const rows=select(JSON.parse(fs.readFileSync("studies.json","utf8")).studies);
  if (!PRIORITY.every(id=>rows.has(id))) throw Error("The chapter list is unexpectedly incomplete.");
  const pilot=process.argv.includes("--initial");
  const cache=loadCached(rows.keys()), next={};
  const targets=pilot?PRIORITY:[...new Set([...PRIORITY,...rows.keys()])];
  const read=notionReader(token);
  let failed=0, readable=0, empty=0, missingImages=0;
  if (pilot) for (const [id,data] of Object.entries(cache)) if(rows.has(id))next[id]=data;
  for (const id of targets) {
    try {
      if(rows.get(id).sourceOffline){if(cache[id])next[id]=cache[id];continue;}
      const revision=rows.get(id).revision;
      if(revision && cache[id]?.revision===revision && !needsImageRefresh(cache[id]) && !needsCalloutRefresh(cache[id])){next[id]=cache[id];readable++;continue;}
      const body=await readBody(read,id,{maxBlocks:4500,maxRequests:160,includeSchedule:false,copyMedia,previousImages:priorImages(cache[id])});
      missingImages+=Number(body.omitted?.image)||0;
      const page=await read("/pages/"+id.replace(/-/g,""));
      const media=[rows.get(id).cover?null:page.cover,...Object.entries(page.properties||{}).filter(([name,p])=>p.type==="files"&&/cover|portrait|image|photo|profile pic|artwork/i.test(name)).flatMap(([,p])=>p.files)].filter(Boolean);
      const images=[];
      for(const o of media){const u=o.file?.url||o.external?.url;if(u){let src="";try{src=await copyMedia(u)}catch{}if(src&&!images.some(x=>x.src===src))images.push({type:"image",src,caption:[]});}}
      body.blocks.unshift(...images);
      const status=rows.get(id).reviewed===true?"Reviewed":rows.get(id).reviewed===false?"In Progress":"Synced from Notion";
      if(hasContent(body.blocks)){next[id]={...body,calloutIcons:1,status,...(revision?{revision}:{})};readable++;}
      else if (PRIORITY.includes(id)) throw Error("An example chapter was unexpectedly empty.");
      else empty++;
    } catch {
      if (PRIORITY.includes(id)) throw Error("A required example could not be read; keeping the published export.");
      if (cache[id]) next[id]=cache[id];
      failed++;
      if(failed>=15 && failed*3>readable+empty)throw Error("Too many pages could not be read; keeping the published export.");
    }
  }
  writeBodies(next);
  console.log("Readable study pages: "+readable+"; empty pages: "+empty+"; pages unavailable: "+failed);
  if (missingImages) console.log("::warning::"+missingImages+" image blocks could not be refreshed; available cached images were retained.");
  if (failed) console.log("::warning::Some study pages could not be read. Previously published text was retained where available.");
}
if(require.main===module)main().catch(error=>{ console.error(error.message);process.exitCode=1; });
module.exports={select,hasContent,loadCached,needsImageRefresh,needsCalloutRefresh};
