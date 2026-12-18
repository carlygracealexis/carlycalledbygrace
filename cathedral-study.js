"use strict";
const $=s=>document.querySelector(s), params=new URLSearchParams(location.search);
const idFormat=/^[0-9a-f-]{36}$/i;
const clean=s=>String(s||"").replace(/✦/g,"").trim();
const groups={
 books:["The Book Vault",["book"]], chapters:["Chapter Collection",["chapter"]], characters:["Character Collection",["character"]],
 research:["Topics & Research",["theme","theme-passage","word-study","verse-map","nation","place","resource"]],
 prayer:["Prayer Journal",["prayer","prayer-request","biblical-prayer"]],
 classroom:["The Classroom",["lesson","sermon"]],
 library:["The Library",["book","chapter","character","place","nation","artwork","scrapbook","resource"]],
 "study-hall":["The Study Hall",["study","theme","theme-passage","word-study","verse-map","lesson","sermon","artwork","scrapbook"]]
};
const key=s=>String(s||"").replace(/-/g,"").toLowerCase();
const titleCase=s=>s===s.toUpperCase()?s.toLowerCase().replace(/(^|[\s/:—–-])\p{L}/gu,x=>x.toUpperCase()):s;
function el(tag,text,cls){const n=document.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n}
function link(label,url){const a=el("a",label,"cat-pill");a.href=url;return a}
let rows=[], byId=new Map(), relations={}, limit=60;
const select=$("#collection"), input=$("#q");
const routeView=params.get("view")||"", routeCollection=params.get("collection")||"";
function path(id){const p=new URLSearchParams();if(routeView)p.set("view",routeView);if(select.value)p.set("collection",select.value);if(input.value)p.set("q",input.value);if(id)p.set("id",id);return "./study.html"+(p.size?"?"+p:"")}
const localCover=/^\.\/notion-assets\/[a-f0-9]{64}\.webp$/i;
const localArt=/^\.\/study-notes\/media\/[a-f0-9]{32,64}\.(?:png|jpe?g|gif|webp|avif)$/i;
function coverFrame(r,banner=false){
 const frame=el("div",null,banner?"cat-entry-banner":"cat-card-cover");
 const fallback=el("span","✦","cat-cover-fallback");fallback.setAttribute("aria-hidden","true");frame.append(fallback);
 const src=localCover.test(r.cover||"")?r.cover:(!banner&&r.entryKind==="character"&&localCover.test(r.thumbnail||"")?r.thumbnail:"");
 if(src){
  const img=el("img");img.alt="";img.decoding="async";img.loading=banner?"eager":"lazy";
  img.addEventListener("load",()=>{fallback.hidden=true},{once:true});
  img.addEventListener("error",()=>img.remove(),{once:true});img.src=src;frame.append(img);
 }
 return frame;
}
function appendMetadata(parent,r){
 const tags=[r.type,clean(r.database),r.reviewStatus,r.book,r.testament,...(r.categories||[]),...(r.tags||[])].map(clean).filter(Boolean);
 const badges=el("div",null,"cat-card-tags");
 for(const label of [...new Set(tags)])badges.append(el("span",label));
 if(badges.childElementCount)parent.append(badges);
 const date=String(r.date||"").slice(0,10);
 if(/^\d{4}-\d{2}-\d{2}$/.test(date)){
  const d=new Date(date+"T00:00:00Z");
  if(!isNaN(d)){const t=el("time",new Intl.DateTimeFormat("en-US",{month:"short",day:"numeric",year:"numeric",timeZone:"UTC"}).format(d),"cat-card-date");t.dateTime=date;parent.append(t);}
 }
}
function appendCards(root,entries){
 for(const r of entries){
  const li=el("li"),a=el("a",null,"cat-gallery-card");a.href=path(r.id);
  const text=el("div",null,"cat-card-info");text.append(el("strong",titleCase(r.title),"cat-card-title"));appendMetadata(text,r);
  a.append(coverFrame(r),text);li.append(a);root.append(li);
 }
}
function appendGallery(parent,title,entries,level="h2"){
 if(!entries.length)return;
 const section=el("section",null,"cat-gallery-section"), list=el("ul",null,"cat-results");
 section.append(el(level,title),list);parent.append(section);
 let offset=0;const more=el("button","Show More","cat-pill");more.type="button";
 function show(){appendCards(list,entries.slice(offset,offset+24));offset+=24;more.hidden=offset>=entries.length;}
 more.onclick=show;section.append(more);show();
}
function textParts(parent,parts){for(const p of parts||[]){if(typeof p.text!=="string")continue;let n=document.createTextNode(p.text);for(const m of p.marks||[]){const tag={bold:"strong",italic:"em",strikethrough:"s",underline:"u",code:"code"}[m];if(tag){const w=el(tag);w.append(n);n=w}}const target=byId.get(key(p.target));if(target){const a=el("a");a.href=path(target.id);a.append(n);n=a}parent.append(n)}}
function render(parent,blocks){
 let list=null, listTag="";
 for(const x of blocks||[]){
  const t=x.type;
  if(t==="bulleted_list_item"||t==="numbered_list_item"){const tag=t==="bulleted_list_item"?"ul":"ol";if(!list||tag!==listTag){list=el(tag);listTag=tag;parent.append(list)}const li=el("li");textParts(li,x.text);render(li,x.children);list.append(li);continue}
  list=null;
  if(t==="callout"){
   const box=el("aside",null,"cat-callout"),icon=el("span",null,"cat-callout-icon"),content=el("div",null,"cat-callout-content");icon.setAttribute("aria-hidden","true");
   if(localArt.test(x.iconSrc||"")){
    const img=el("img");img.alt="";img.loading="lazy";img.addEventListener("error",()=>{icon.textContent="✦"},{once:true});img.src=x.iconSrc;icon.append(img);
   }else icon.textContent=x.icon||"✦";
   if(x.text?.length){const line=el("p");textParts(line,x.text);content.append(line);}
   render(content,x.children);box.append(icon,content);parent.append(box);continue;
  }
  if(t==="column"||t==="column_list"){render(parent,x.children);continue}
  if(t==="divider"){parent.append(el("hr"));continue}
  if(t==="image"){if(/^\.\/study-notes\/media\/[a-f0-9]{32,64}\.(?:png|jpe?g|gif|webp|avif)$/i.test(x.src)){const f=el("figure",null,"cat-body-art"),img=el("img");img.src=x.src;img.loading="lazy";img.decoding="async";img.alt=(x.caption||[]).map(y=>y.text).join("");f.append(img);if(img.alt){const c=el("figcaption");textParts(c,x.caption);f.append(c)}parent.append(f)}continue}
  if(t==="table"){const wrap=el("div",null,"cat-scroll"),table=el("table");(x.children||[]).forEach((row,i)=>{const tr=el("tr");(row.cells||[]).forEach((cell,j)=>{const c=el((!i&&x.header)||(!j&&x.rowHeader)?"th":"td");textParts(c,cell);tr.append(c)});table.append(tr)});wrap.append(table);parent.append(wrap);continue}
  const tags={heading_1:"h2",heading_2:"h3",heading_3:"h4",quote:"blockquote",code:"pre",toggle:"details"};
  const n=el(tags[t]||"p");
  if(t==="toggle"){const s=el("summary");textParts(s,x.text);n.append(s)}else if(t.startsWith("heading_")){n.textContent=titleCase((x.text||[]).map(p=>p.text).join(""))}else if(t==="equation"){n.textContent=x.expression||""}else{if(t==="to_do")n.append(x.checked?"☑ ":"☐ ");textParts(n,x.text)}
  parent.append(n);if(x.children?.length){if(["p","pre","h2","h3","h4"].includes(n.tagName.toLowerCase()))render(parent,x.children);else render(n,x.children)}
 }
}
const order=x=>[x.bookOrder??999,Number(x.chapter)||0];
function matching(){
 const terms=input.value.toLowerCase().trim().split(/\s+/).filter(Boolean), view=groups[routeView];
 return rows.filter(r=>(!view||view[1].includes(r.entryKind))&&(!select.value||clean(r.database)===select.value)&& terms.every(q=>[r.title,r.book,r.scripture,r.summary,r.database,r.type,r.notebook,...(r.tags||[]),...(r.categories||[]),r.testament,r.reviewStatus].join(" ").toLowerCase().includes(q)));
}
function showResults(){
 const m=matching(), root=$("#results");root.replaceChildren();
 if(!input.value&&(["books","chapters"].includes(routeView)||["The Book Vault","Chapter Database"].includes(select.value)))m.sort((a,b)=>order(a)[0]-order(b)[0]||order(a)[1]-order(b)[1]||a.title.localeCompare(b.title));
 $("#count").textContent=m.length?m.length.toLocaleString()+" entries":"No entries match these filters.";
 appendCards(root,m.slice(0,limit));
 $("#more").hidden=m.length<=limit;
}
const headingLevel=b=>/^heading_[123]$/.test(b?.type||"")?Number(b.type.at(-1)):0;
const headingKey=b=>clean((b.text||[]).map(x=>x.text).join("")).normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu," ").trim();
function withoutGalleryPlaceholders(blocks,title){
 const reserved=new Set(["notebook entries","connected entries",headingKey({text:[{text:title}]})]);
 function meaningful(b){
  return (b.text||[]).some(x=>x.text?.trim())||!!(b.expression||b.src||b.cells?.length)||b.children?.some(meaningful);
 }
 return blocks.flatMap((b,i)=>{
  const level=headingLevel(b),label=headingKey(b);
  if(level&&reserved.has(label)&&!b.children?.some(meaningful)){
   if(i===0&&label===headingKey({text:[{text:title}]}))return [];
   let end=i+1;while(end<blocks.length&&(!headingLevel(blocks[end])||headingLevel(blocks[end])>level))end++;
   if(!blocks.slice(i+1,end).some(meaningful))return [];
  }
  return [b.children?.length?{...b,children:withoutGalleryPlaceholders(b.children,"")}:b];
 });
}
async function sameCover(cover,legacy){
 let timeout;
 try{
  if(!localCover.test(cover||"")||!localArt.test(legacy||""))return false;
  const load=src=>{const img=new Image();img.src=src;return img.decode().then(()=>img);};
  const [a,b]=await Promise.race([Promise.all([load(cover),load(legacy)]),new Promise((_,fail)=>{timeout=setTimeout(fail,8000);})]);
  if(Math.abs(Math.log((a.naturalWidth/a.naturalHeight)/(b.naturalWidth/b.naturalHeight)))>.012)return false;
  const canvas=el("canvas");canvas.width=canvas.height=32;
  const ctx=canvas.getContext("2d",{willReadFrequently:true});
  ctx.imageSmoothingQuality="high";
  const pixels=img=>{
   let src=img,w=img.naturalWidth,h=img.naturalHeight;
   while(Math.max(w,h)>64){
    const stage=el("canvas");w=Math.max(1,Math.round(w/2));h=Math.max(1,Math.round(h/2));
    stage.width=w;stage.height=h;stage.getContext("2d").drawImage(src,0,0,w,h);src=stage;
   }
   ctx.clearRect(0,0,32,32);ctx.drawImage(src,0,0,32,32);return ctx.getImageData(0,0,32,32).data;
  };
  const x=pixels(a),y=pixels(b);
  let sum=0, large=0;
  for(let i=0;i<x.length;i++){const delta=Math.abs(x[i]-y[i]);sum+=delta;if(delta>18)large++;}
  return sum/x.length<6.5&&large/x.length<.08;
 }catch{return false;}finally{clearTimeout(timeout);}
}
async function read(r){
 $("#browse").hidden=true;const panel=$("#reader");panel.hidden=false;
 panel.append(link("Back to Results",path()),coverFrame(r,true),el("h1",titleCase(r.title)));
 document.title=r.title+" | Carly Called by Grace";
 const meta=el("div",null,"cat-reader-meta");appendMetadata(meta,r);if(r.scripture)meta.append(el("p",r.scripture,"cat-meta"));panel.append(meta);
 const write=el("div");panel.append(write);
 try{
  const res=await fetch("./study-notes/synced-bodies/"+r.id.slice(-2)+"/"+r.id+".json",{cache:"no-cache"});
  if(!res.ok)throw Error();const j=await res.json();if(key(j.id)!==key(r.id))throw Error();
  if(j.body?.blocks?.length){
   let blocks=j.body.blocks;
   // Old exports also put the Notion cover before the real body blocks.
   // Only consider that generated prefix; never remove an authored image block.
   const first=blocks[0];
   if(first?.type==="image"&&!first.blockId&&!first.caption?.length&&localCover.test(r.cover||"")&&localArt.test(first.src||"")){
    const slot=el("div");slot.dataset.coverCheck="";write.append(slot);blocks=blocks.slice(1);
    void sameCover(r.cover,first.src).then(match=>{if(match)slot.remove();else {delete slot.dataset.coverCheck;render(slot,[first]);}});
   }
   render(write,withoutGalleryPlaceholders(blocks,r.title));
  }
 }catch{}
 if(!write.textContent.trim()&&!write.querySelector("img")&&!write.childElementCount){
  if(key(r.id)==="f92f832016a283b990a4812e2ff8971b"){
   try{const res=await fetch("./study-notes/genesis-6.json");if(res.ok){const d=await res.json();for(const b of d.blocks||[]){if(b.kind==="table")render(write,[{type:"table",header:true,children:b.rows.map(row=>({cells:row.map(text=>[{text}])}))}]);else if(typeof b.text==="string")write.append(el(b.kind==="heading"?"h2":"p",b.kind==="heading"?titleCase(b.text):b.text));}}}catch{}
  }
  if(!write.textContent.trim())write.append(el("p",r.summary||"There are no study notes here yet."));
 }
 const obj=relations[r.id]||{}, ids=Array.isArray(obj)?obj.map(v=>typeof v==="string"?v:v.id):Object.values(obj).flat().map(v=>typeof v==="string"?v:v?.id);
 const related=[...new Set(ids.map(key))].map(k=>byId.get(k)).filter(Boolean);
 const sortEntries=(a,b)=>order(a)[0]-order(b)[0]||order(a)[1]-order(b)[1]||a.title.localeCompare(b.title,undefined,{numeric:true});
 const members=r.entryKind==="notebook"?rows.filter(v=>v!==r&&((v.notebookIds||[]).some(id=>key(id)===key(r.id))||(!v.notebookIds?.length&&(clean(v.notebook)===clean(r.title)||related.includes(v)&&v.database==="Study Entries")))):[];
 appendGallery(panel,"Notebook Entries",members.sort((a,b)=>(b.date||"").localeCompare(a.date||"")||sortEntries(a,b)));
 const connected=related.filter(r=>!members.includes(r));
 if(connected.length){
  const section=el("section",null,"cat-gallery-section");section.append(el("h2","Connected Entries"));panel.append(section);
  const clusters=new Map();
  for(const v of connected){const k=clean(v.database);if(!clusters.has(k))clusters.set(k,[]);clusters.get(k).push(v);}
  for(const [name,entries] of clusters)appendGallery(section,titleCase(name),entries.sort(sortEntries),"h3");
 }
}
(async()=>{try{
 const [data,refs]=await Promise.all([fetch("./studies.json").then(r=>{if(!r.ok)throw Error();return r.json()}),fetch("./study-notes/study-relations.json").then(r=>r.ok?r.json():{}).catch(()=>({}))]);
 rows=data.studies.filter(r=>idFormat.test(r.id));byId=new Map(rows.map(r=>[key(r.id),r]));relations=refs.entries||{};
 $("#view-title").textContent=groups[routeView]?.[0]||"The Study Library";
 select.add(new Option("All collections",""));for(const name of [...new Set(rows.filter(r=>!groups[routeView]||groups[routeView][1].includes(r.entryKind)).map(r=>clean(r.database)))].sort())select.add(new Option(name,name));
 select.value=[...select.options].some(o=>o.value===routeCollection)?routeCollection:"";input.value=params.get("q")||"";
 const item=byId.get(key(params.get("id")));if(item)await read(item);else showResults();
 for(const [node,event] of [[input,"input"],[select,"change"]])node.addEventListener(event,()=>{limit=60;history.replaceState(null,"",path());showResults()});
 $("#more").onclick=()=>{limit+=60;showResults()};
 }catch{$("#count").textContent="The library couldn’t load. Please try refreshing.";}})();
