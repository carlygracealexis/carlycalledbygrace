"use strict";
const fs=require("node:fs");
const {SOURCES,hash,clean,build,validate}=require("./cathedral-catalog.cjs");
const {copyMedia}=require("./cathedral-media.cjs");
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
function client(token){
 let next=0;
 return async function api(path,body){
  for(let i=0;i<6;i++){
   const now=Date.now(), time=Math.max(now,next);next=time+360;await wait(time-now);
   const res=await fetch("https://api.notion.com/v1"+path,{method:body?"POST":"GET",redirect:"error",signal:AbortSignal.timeout(45000),
    headers:{Authorization:"Bearer "+token,"Notion-Version":"2025-09-03","Content-Type":"application/json"},...(body?{body:JSON.stringify(body)}:{})});
   if(res.ok)return res.json();
   if(res.status!==429&&res.status<500||i===5){const e=new Error("Notion HTTP "+res.status);e.status=res.status;throw e}
   await wait(Math.max(1200*2**i,1000*(Number(res.headers.get("retry-after"))||0)));
  }
 };
}
const flatten=p=>Array.isArray(p)?p.map(x=>x?.plain_text||x?.text?.content||"").join(""):"";
function value(p){
 if(!p)return "";
 switch(p.type){
  case "title":case "rich_text":return flatten(p[p.type]);
  case "select":case "status":return p[p.type]?.name||"";
  case "multi_select":return p.multi_select.map(x=>x.name);
  case "relation":return p.relation.map(x=>x.id);
  case "date":return p.date?.start||"";
  case "checkbox":return p.checkbox;
  case "number":return p.number??"";
  default:return "";
 }
}
const normalized=s=>clean(s).toLowerCase().replace(/[^a-z0-9]+/g," ").trim();
function propsOf(page){
 const props=Object.entries(page.properties||{});
 return (names,types)=>{for(const name of names){const p=props.find(([k,v])=>normalized(k)===normalized(name)&&(!types||types.includes(v.type)))?.[1];const x=value(p);if(x!==""&&(!Array.isArray(x)||x.length))return x;}return ""};
}
async function allRelations(api,page){
 const ids=[];
 for(const p of Object.values(page.properties||{})){
  if(p.type!=="relation")continue;
  ids.push(...p.relation.map(x=>x.id));
  if(!p.has_more)continue;
  let cursor;
  do{
   const r=await api("/pages/"+page.id+"/properties/"+encodeURIComponent(p.id)+"?page_size=100"+(cursor?"&start_cursor="+encodeURIComponent(cursor):""));
   if(!Array.isArray(r.results)) throw Error("Unexpected Notion relation response.");
   ids.push(...r.results.map(x=>x.relation?.id).filter(Boolean));cursor=r.has_more?r.next_cursor:null;
  }while(cursor);
 }
 return [...new Set(ids)];
}
const coverPath=/^\.\/notion-assets\/[0-9a-f]{64}\.webp$/;
function coverImporter(cached,copy=copyMedia,exists=fs.existsSync){
 const inFlight=new Map();
 async function importAssets(page,items,field){
  const candidates=items.map(item=>({type:item?.type,url:item?.[item?.type]?.url}))
   .filter(({type,url})=>["file","external"].includes(type)&&typeof url==="string"&&url);
  if(!candidates.length)return {};
  const prior=cached.get(hash(page.id)), revision=field+"Revision";
  const path=prior?.[field];
  const local=coverPath.test(path||"")&&exists(path)?path:"";
  if(local&&prior[revision]===page.last_edited_time)return {[field]:local,[revision]:prior[revision]};
  for(const {type,url} of candidates){
   const k=type+"|"+(type==="file"?url.split("?")[0]:url);
   if(!inFlight.has(k))inFlight.set(k,Promise.resolve().then(()=>copy(url,{external:type==="external",cover:true})).catch(()=>""));
   const src=await inFlight.get(k);
   if(coverPath.test(src||""))return {[field]:src,[revision]:page.last_edited_time};
  }
  return local?{[field]:local,[revision]:prior[revision]}:{};
 }
 return async (page,kind)=>{
  const cover=await importAssets(page,[page.cover],"cover");
  if(cover.cover||kind!=="character")return cover;
  const portrait=Object.entries(page.properties||{}).find(([name,p])=>normalized(name)==="profile pic"&&p.type==="files")?.[1];
  return importAssets(page,Array.isArray(portrait?.files)?portrait.files:[],"thumbnail");
 };
}
async function processSource(api,source,db,copyCover=async()=>({})){
 const [sourceId,name,kind]=source;
 const metadata=await api("/data_sources/"+sourceId);
 if(hash(metadata.id)!==sourceId||(db&&hash(metadata.parent?.database_id)!==db))throw Error("Database identity does not match: "+name);
 const out=[];let cursor;
 do{
  const r=await api("/data_sources/"+sourceId+"/query",{page_size:100,...(cursor?{start_cursor:cursor}:{})});
  if(!Array.isArray(r.results))throw Error("Unexpected Notion catalog response.");
  for(const page of r.results){
   if(page.archived||page.in_trash)continue;
   if(page.object!=="page"||hash(page.parent?.data_source_id)!==sourceId)throw Error("Unexpected row in "+name);
   const prop=propsOf(page);
   const scriptureNames=["Scripture","Verse","Passage","Reference"];
   const scripture=prop(scriptureNames,["rich_text","title","select"])||prop(scriptureNames,["relation"]);
   const title=value(Object.values(page.properties||{}).find(p=>p.type==="title"));
   const reviewed=prop(["Reviewed"])===true;
   if(!title)continue;
   out.push({source,id:page.id,title,reviewed,reviewStatus:reviewed?"Reviewed":prop(["Status","Study Status"],["status","select"])||"In Progress",type:prop(["Entry Type","Type","Study Type"],["select","status","rich_text"]),subject:prop(["Subject","Source"],["select","multi_select","rich_text"]),
    scripture,book:prop(["Book of the Bible","Bible Book","Book"],["select","rich_text"]),read:prop(["Chapter Read"])===true,
    date:prop(["Date","Study Date","Date Posted","Created"],["date"])||(page.last_edited_time||"").slice(0,10),
    summary:prop(["Summary","Overview","Takeaway","Description"],["rich_text","title"]),tags:prop(["Tags","Topics","Theme","Themes"],["multi_select"])||[],
    folder:prop(["Folder","Category","Realm"],["select","rich_text"]),binder:prop(["Section","Binder","Group"],["select","rich_text"]),
    notebook:prop(["Notebook","Collection"],["select","rich_text"]),notebookIds:prop(["Notebook","Notebooks"],["relation"])||[],revision:page.last_edited_time,
    categories:Object.entries(page.properties||{}).filter(([name,p])=>["select","multi_select"].includes(p.type)&&/^(?:(?:prayer|journal|study) )?(?:category|categories|type|testament|subject|topics?)$/.test(normalized(name))).flatMap(([,p])=>value(p)).filter(Boolean),
    relations:await allRelations(api,page), coverTask:()=>copyCover(page,kind)});
   }
   cursor=r.has_more?r.next_cursor:null;
 }while(cursor);
 let next=0;
 await Promise.all(Array.from({length:Math.min(6,out.length)},async()=>{
  while(next<out.length){const row=out[next++];Object.assign(row,await row.coverTask());delete row.coverTask;}
 }));
 console.log(name+": "+out.length+" entries; "+out.filter(x=>x.cover).length+" local covers");
 return out;
}
async function main(){
 if(!process.env.NOTION_TOKEN)throw Error("Missing Notion read access.");
 const api=client(process.env.NOTION_TOKEN), rows=[];
 let previous=[];
 if(fs.existsSync("studies.json"))previous=JSON.parse(fs.readFileSync("studies.json","utf8")).studies||[];
 const copyCover=coverImporter(new Map(previous.map(row=>[hash(row.id),row])));
 for(const [db,source] of Object.entries(SOURCES)) {
  try{rows.push(...await processSource(api,source,db,copyCover))}
  catch(e){throw Error(source[1]+": "+e.message)}
 }
 const {catalog,relations}=build(rows);validate(catalog);
 fs.mkdirSync("study-notes",{recursive:true});
 fs.mkdirSync("notion-assets",{recursive:true});
 fs.closeSync(fs.openSync("notion-assets/.gitkeep","a"));
 for(const [file,data] of [["studies.json",catalog],["study-notes/study-relations.json",relations]])fs.writeFileSync(file,JSON.stringify(data)+"\n");
 console.log("Verified "+catalog.count+" entries and "+Object.keys(relations.entries).length+" connected entries.");
}
if(require.main===module)main().catch(e=>{console.error(e.message);process.exitCode=1});
module.exports={client,processSource,coverImporter};
