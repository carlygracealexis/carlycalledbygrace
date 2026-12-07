
"use strict";
const templates={
 reflection:{title:"Reflection Page",desc:"Takeaway, reflection, and prayer.",parts:[["☼","Takeaway","--sun"],["♡","Reflection","--pink"],["☾","Prayer","--lav"]]},
 lined:{title:"Lined Notes",desc:"Lavender ruled paper with room to write.",parts:[["✿","Notes","--lav"]]},
 binder:{title:"Binder Study",desc:"Observations, a margin note, and application.",parts:[["✦","Observations","--blue"],["♡","Margin Note","--pink"],["✧","Application","--mint"]]},
 map:{title:"Verse Map",desc:"A place for the verse, its context, and connections.",parts:[["✧","Verse & Reference","--lav"],["☼","Context","--sun"],["♡","Connections","--mint"]]}
};
const view=document.getElementById("view"),nav=document.getElementById("topnav"),menu=document.getElementById("menu");
const start=document.getElementById("start"),startMenu=document.getElementById("startMenu"),focusMode=document.getElementById("focusMode");
const PALETTE=["--lav","--mint","--sun","--blue","--pink"];
const RESOURCE_GROUPS=[
 ["favorites","Favorite Resources",/\b(?:my favorite resources|favorite resources|resource library|study resources|reference resources)\b/],
 ["books","Bible Books",/\b(?:the book vault|book vault|bible books)\b/],
 ["people","People",/\b(?:bible player cards|biblical people|people of the bible)\b/],
 ["places","Places & Nations",/\b(?:places of the bible|biblical places|biblical nations(?: & kingdoms)?|the nations)\b/],
 ["themes","Themes & Passages",/\b(?:sticky tab bible themes|theme passages|related topics jar)\b/]
];
const DRAFT_KEY="ccbg-sakura-test-drafts-v1";
const PAGE_SIZE=24;
const esc=(s)=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const segment=(s)=>encodeURIComponent(s);
function decode(text){try{return decodeURIComponent(text||"");}catch{return "";}}
function owns(o,k){return Object.prototype.hasOwnProperty.call(o,k);}
const text=(x,n=300)=>typeof x==="string"?x.trim().slice(0,n):"";
const fmt=(n)=>n.toLocaleString("en-US");
const match=(s)=>s.normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase().trim().replace(/\s+/g," ");
const idOf=(s)=>typeof s==="string"&&/^(?:[a-f0-9]{32}|[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/i.test(s)?s.toLowerCase():"";
const state={load:"loading",items:[],byId:new Map(),groups:[],asOf:"",q:"",status:"all",studyScope:"studies",resourceScope:"all",resourceQuery:"",reading:null,page:1,lastShelf:"",lastFinder:"notes"};
function resourceGroup(s){
 const fields=[s.type,s.folder,s.binder].map(v=>match(v||""));
 for(const [key, , pattern] of RESOURCE_GROUPS)if(fields.some(v=>pattern.test(v)))return key;
 return "";
}
function findEntry(s){
 if(s.entryKind==="chapter"||[s.type,s.folder].some(v=>/\bchapter database\b/.test(match(v||""))))return "chapter";
 if(/\b(?:my prayer journal|prayer requests|weekly check in|weekly check-in)\b/.test(match(s.notebook||"")))return "other";
 if(s.entryKind==="study"||[s.type,s.folder,s.binder].some(v=>/\b(notes database|sermon notes|word studies|verse map|praying the word)\b/.test(match(v||""))))return "study";
 return resourceGroup(s)?"resource":"other";
}
function termMatch(key,term){return /^\d+$/.test(term)?new RegExp("(?:^|\\D)"+term+"(?:$|\\D)").test(key):key.includes(term);}
function textScore(s,query){
 const title=match(s.title),ref=match(s.ref||""),book=match([s.book,s.chapter].filter(Boolean).join(" "));
 if(title===query||book===query)return 0;
 if(title.startsWith(query+" ")||title.startsWith(query+":")||ref.startsWith(query+":"))return 1;
 if(title.includes(query))return 2;
 if(ref.startsWith(query))return 3;
 if(s.entryType==="study"||s.entryType==="chapter")return 4;
 return 5;
}
const statusOf=(s)=>s.reviewed===true?"Reviewed":s.reviewed===false?"In Progress":"Synced from Notion";
const titleLink=(n,desc,to,clr="--lav")=>'<a class="folder" style="--fill:var('+clr+')" href="'+esc(to)+'"><b>'+esc(n)+'</b><small>'+esc(desc)+'</small></a>';
function card(label,desc,to,color="--pink",meta=""){
 return '<a class="card" href="'+esc(to)+'" style="--fill:var('+color+')"><span class="icon" aria-hidden="true">✿</span><span><b>'+esc(label)+'</b>'+(meta?'<small>'+esc(meta)+'</small>':'')+(desc?'<p>'+esc(desc)+'</p>':'')+'</span></a>';
}
function validNotionLink(raw){
 try{const u=new URL(raw);if(u.protocol!=="https:"||u.username||u.password||u.port||!(/^(?:app\.)?notion\.com$|^(?:www\.)?notion\.so$|^[a-z0-9-]+\.notion\.site$/i.test(u.hostname)))return "";return u.href;}catch{return "";}
}
const BIBLE_BOOK_ORDER="Genesis|Exodus|Leviticus|Numbers|Deuteronomy|Joshua|Judges|Ruth|1 Samuel|2 Samuel|1 Kings|2 Kings|1 Chronicles|2 Chronicles|Ezra|Nehemiah|Esther|Job|Psalms|Proverbs|Ecclesiastes|Song of Solomon|Isaiah|Jeremiah|Lamentations|Ezekiel|Daniel|Hosea|Joel|Amos|Obadiah|Jonah|Micah|Nahum|Habakkuk|Zephaniah|Haggai|Zechariah|Malachi|Matthew|Mark|Luke|John|Acts|Romans|1 Corinthians|2 Corinthians|Galatians|Ephesians|Philippians|Colossians|1 Thessalonians|2 Thessalonians|1 Timothy|2 Timothy|Titus|Philemon|Hebrews|James|1 Peter|2 Peter|1 John|2 John|3 John|Jude|Revelation".split("|");
const BOOK_RANK=new Map(BIBLE_BOOK_ORDER.map((book,rank)=>[book.toLowerCase(),rank]));
function chapterOrder(item){
 const parsed=match(item.title||"").match(/^(.+?)\s+(\d+)\s*$/);
 const bookKey=(s)=>{let n=match(s||"").replace(/^\d{1,2}\s*[-–—.:]\s*/,"").replace(/^([123])(?=[a-z])/,"$1 ");
  if(n==="psalm")n="psalms";
  if(n==="song of songs"||n==="canticles")n="song of solomon";
  return n;
 };
 const rank=BOOK_RANK.get(bookKey(item.book))??BOOK_RANK.get(bookKey(parsed?.[1]))??BIBLE_BOOK_ORDER.length;
 const n=Number(/^\d+$/.test(item.chapter||"")?item.chapter:parsed?.[2]);
 return [rank,Number.isInteger(n)&&n>0&&n<=150?n:999];
}
function compareChapters(a,b){
 const [ar,an]=chapterOrder(a),[br,bn]=chapterOrder(b);
 return ar-br||an-bn||a.title.localeCompare(b.title,"en",{numeric:true});
}

function importFeed(payload){
 if(!Array.isArray(payload?.studies))throw Error("Invalid export");
 const index=new Map(), groups=new Map();
 for(const row of payload.studies){
  const id=idOf(row?.id),title=text(row?.title); if(!id||!title||index.has(id))continue;
  const folder=text(row.folder)||text(row.type)||"Bible Hub";
  const storedBinder=text(row.binder)||folder, notebook=text(row.notebook);
  const binder=match(folder)==="chapter database"&&BIBLE_BOOK_ORDER[chapterOrder(row)[0]]==="Revelation"?"Revelation":storedBinder;
  const item={id,title,folder,binder,notebook,book:text(row.book),chapter:text(row.chapter,90),ref:text(row.scripture),summary:text(row.summary,6000),pageContent:row.pageContent||null,type:text(row.type),entryKind:text(row.entryKind),reviewed:row.reviewed,date:text(row.date,80),url:validNotionLink(row.url),tags:Array.isArray(row.tags)?row.tags.map(t=>text(t,100)).filter(Boolean):[]};
  item.search=match([title,folder,binder,notebook,item.book,item.chapter,item.ref,item.summary,item.type,...item.tags].join(" "));
  item.resource=resourceGroup(item);item.entryType=findEntry(item);
  index.set(id,item);
  if(!groups.has(folder))groups.set(folder,{name:folder,binders:new Map(),count:0});
  const f=groups.get(folder);if(!f.binders.has(binder))f.binders.set(binder,{name:binder,items:[],notebooks:new Map()});
  const b=f.binders.get(binder);b.items.push(item);f.count++;
  if(notebook){if(!b.notebooks.has(notebook))b.notebooks.set(notebook,[]);b.notebooks.get(notebook).push(item);}
 }
 const sort=(a,b)=>a.name.localeCompare(b.name,"en",{sensitivity:"base",numeric:true});
 const ordered=[...groups.values()].sort(sort);
 ordered.forEach((f,i)=>{
  f.i=i;f.color=PALETTE[i%PALETTE.length];f.ordered=[...f.binders.values()].sort(sort);
  const isChapterShelf=match(f.name)==="chapter database";
  f.ordered.forEach((b,j)=>{
   b.i=j;b.ordered=[...b.notebooks].sort((a,b)=>a[0].localeCompare(b[0]));
   if(isChapterShelf){b.items.sort(compareChapters);for(const [,rows] of b.ordered)rows.sort(compareChapters);}
  });
  if(isChapterShelf)f.ordered.sort((a,b)=>chapterOrder(a.items[0])[0]-chapterOrder(b.items[0])[0]||sort(a,b));
 });
 return {items:[...index.values()],byId:index,groups:ordered,reading:readProgress(payload.chapters),asOf:text(payload.updatedAt,80)};
}
async function loadFeed(){
 state.load="loading";render(false);
 try{
  const u=new URL("./studies.json",location.href);u.searchParams.set("t",Date.now());
  const r=await fetch(u,{credentials:"omit",cache:"no-store"});
  if(!r.ok)throw Error("Could not read export");
  Object.assign(state,importFeed(await r.json()));state.load="ready";
 }catch{state.load="error";}
 const route=location.hash.slice(1).split("/")[0]||"dashboard";
 if(["dashboard","library","folder","shelf","notes","resources","note"].includes(route))render(false);
}
function feedMessage(){
 if(state.load==="loading")return '<p class="feed-state" role="status">Opening your live Bible Hub library…</p>';
 if(state.load==="error")return '<div class="feed-state"><p role="status">The live library couldn’t load. No sample studies are shown in its place.</p><button id="retry" class="action" type="button">Try again</button></div>';
 return "";
}
function folderRoute(f){return "#folder/"+f.i;}
function shelfRoute(f,b,n){return "#shelf/"+f.i+"/"+b.i+(n===undefined?"":"/"+n);}
function safeIndex(value){return /^\d+$/.test(value)?Number(value):-1;}
function getDrafts(){
 try{const raw=JSON.parse(localStorage.getItem(DRAFT_KEY)||"[]");return Array.isArray(raw)?raw.filter(d=>d&&/^[a-f0-9-]{36}$/i.test(d.id)&&owns(templates,d.template)):[];}catch{return [];}
}
function saveDrafts(records){localStorage.setItem(DRAFT_KEY,JSON.stringify(records));}
function reviewTag(s){const status=statusOf(s);return '<span class="status-tag '+(s.reviewed===true?"reviewed":"pending")+'">'+esc(status)+'</span>';}
function studyCard(s){
 const label=s.entryType==="chapter"?"Bible chapter":s.resource?RESOURCE_GROUPS.find(g=>g[0]===s.resource)?.[1]:"";
 const details=[s.ref||[s.book,s.chapter].filter(Boolean).join(" "),label||s.notebook||s.binder].filter(Boolean);
 const desc=s.summary.length>150?s.summary.slice(0,147).trimEnd()+"…":s.summary;
 return '<a class="card" href="#note/'+s.id+'"><span class="icon" aria-hidden="true">✿</span><span><b>'+esc(s.title)+'</b>'+reviewTag(s)+(details.length?'<small>'+esc(details.join(" · "))+'</small>':'')+(desc?'<p>'+esc(desc)+'</p>':'')+'</span></a>';
}
function drawResults(items,target,finder=false,announce=true){
 const isResource=finder==="resources", query=match(isResource?state.resourceQuery:state.q);
 const q=query.split(" ").filter(Boolean);
 const rows=finder?items.filter(s=>{
   if(isResource&&(!s.resource||(state.resourceScope!=="all"&&s.resource!==state.resourceScope)))return false;
   if(!isResource&&state.studyScope==="studies"&&s.entryType!=="study"&&(!query||s.entryType!=="chapter"))return false;
   if(!isResource&&state.studyScope==="chapters"&&s.entryType!=="chapter")return false;
   if(!isResource&&state.status!=="all"&&s.reviewed!==(state.status==="reviewed"))return false;
   return q.every(term=>termMatch(s.search,term));
 }):items;
 if(finder&&query)rows.sort((a,b)=>textScore(a,query)-textScore(b,query));
 const pages=Math.max(1,Math.ceil(rows.length/PAGE_SIZE));state.page=Math.max(1,Math.min(state.page,pages));
 const a=(state.page-1)*PAGE_SIZE,b=Math.min(a+PAGE_SIZE,rows.length);
 const label=rows.length?"Showing "+fmt(a+1)+"–"+fmt(b)+" of "+fmt(rows.length)+" entries":"No entries match your search or filter.";
 const controls=(pages>1?'<div class="catalog-pager" aria-label="Result pages"><button class="action" type="button" id="pageBack" '+(state.page===1?'disabled':'')+'>Previous</button><span>Page '+fmt(state.page)+' of '+fmt(pages)+'</span><button class="action" type="button" id="pageNext" '+(state.page===pages?'disabled':'')+'>Next</button></div>':'');
 target.innerHTML='<p class="result-count" tabindex="-1" id="resultCount" '+(announce?'role="status"':'')+'>'+esc(label)+'</p>'+(rows.length?'<div class="card-grid">'+rows.slice(a,b).map(studyCard).join("")+'</div>':"")+controls;
 for(const [id,step] of [["pageBack",-1],["pageNext",1]])document.getElementById(id)?.addEventListener("click",()=>{state.page+=step;drawResults(items,target,finder);document.getElementById("resultCount").focus();});
}

const BIBLE_CHAPTERS=1189;
function readProgress(data){
 if(!data||typeof data!=="object"||Array.isArray(data))return null;
 const books=new Map();
 for(const [name,rows] of Object.entries(data)){
  if(!Array.isArray(rows)||!name.trim())continue;
  const unique=new Map();
  for(const r of rows){
   const ch=r?.ch;
   if(!Number.isInteger(ch)||ch<1||ch>150)continue;
   const previous=unique.get(ch);
   if(!previous||(Date.parse(r.d)||0)>(Date.parse(previous.d)||0))unique.set(ch,r);
  }
  if(unique.size)books.set(name,unique);
 }
 return {books,total:[...books.values()].reduce((n,v)=>n+v.size,0)};
}
function dashboardMarkup(){
 const studies=state.items.filter(s=>s.entryType==="study").sort((a,b)=>(Date.parse(b.date)||0)-(Date.parse(a.date)||0));
 const reviewed=studies.filter(s=>s.reviewed===true).length;
 const inProgress=studies.filter(s=>s.reviewed===false).length;
 const saved=state.items.filter(s=>s.resource==="favorites").sort((a,b)=>a.title.localeCompare(b.title));
 const reading=state.reading;
 const genesis=reading?.books.get("Genesis")?.size??0;
 const studyList=studies.slice(0,4).map(s=>'<li><a href="#note/'+s.id+'">'+esc(s.title)+'</a>'+reviewTag(s)+'</li>').join("");
 const resourceList=saved.slice(0,4).map(s=>'<li><a href="#note/'+s.id+'">'+esc(s.title)+'</a></li>').join("");
 const updated=Date.parse(state.asOf);
 const date=Number.isFinite(updated)?new Intl.DateTimeFormat("en-US",{dateStyle:"medium",timeZone:"America/New_York"}).format(updated):"";
 const metric=(label,number)=>'<div><strong>'+esc(number)+'</strong><span>'+esc(label)+'</span></div>';
 return '<div class="dashboard"><header class="dash-hero"><p class="eyebrow">CCBG · My faith journey</p><h1>Study Dashboard</h1><p class="lede">Reading, study notes, and favorite resources at a glance.</p><div class="quick-nav"><a class="action primary" href="#library">Open Study Library</a><a class="action" href="#notes">Find a Study</a><a class="action" href="./sakura-music-preview.html">♫ Music Player</a></div></header>'+
 '<div class="dash-stats" aria-label="Bible Hub totals">'+metric("Chapters read",reading?fmt(reading.total):"Not synced")+metric("Reviewed studies",fmt(reviewed))+metric("Studies in progress",fmt(inProgress))+metric("Favorite resources",fmt(saved.length))+'</div>'+
 '<div class="dash-grid"><section class="dash-panel"><h2>✦ Reading progress</h2>'+(reading?'<label for="bible-progress">Whole Bible · '+fmt(reading.total)+' of '+fmt(BIBLE_CHAPTERS)+' chapters</label><progress id="bible-progress" max="'+BIBLE_CHAPTERS+'" value="'+Math.min(reading.total,BIBLE_CHAPTERS)+'"></progress><label for="genesis-progress">Genesis · '+fmt(genesis)+' of 50 chapters</label><progress id="genesis-progress" max="50" value="'+Math.min(genesis,50)+'"></progress><a class="action" href="https://carlycalledbygrace.com/#/library">Open Bible reading tracker</a>':'<p>Reading progress isn’t available in this export.</p>')+'</section>'+
 '<section class="dash-panel"><h2>♡ Study notes</h2>'+(studyList?'<ul class="dash-list">'+studyList+'</ul>':'<p>No study notes in this export yet.</p>')+'<a class="action" href="#notes">Browse all studies</a></section>'+
 '<section class="dash-panel"><h2>☆ Favorite resources</h2>'+(resourceList?'<ul class="dash-list">'+resourceList+'</ul>':'<p>No favorite resources in this export yet.</p>')+'<a class="action" href="#resources">Browse resources</a></section>'+
 '<section class="dash-panel"><h2>☼ Verse of the Day</h2><p>A verse to pause with before opening your notes.</p><a class="action" href="https://carlycalledbygrace.com/votd.html">Open today’s verse</a></section></div>'+
 '<p class="dash-sync">Read-only snapshot from Notion'+(date?' · Last synced '+esc(date):'')+'.</p></div>';
}

function plannerShortcut(folder,binder="",notebook=""){
 if(match(folder)!=="life planning")return "";
 if(binder&&(match(binder)!=="notes database"||match(notebook)!=="ccbg workspace development"))return "";
 return '<div class="finder-grid">'+card("Open Planner","Open your existing Daily Quest Log.","./planner.html","--mint")+'</div>';
}

function render(moveFocus=false){
 const [type,a,b,c]=location.hash.slice(1).split("/"),route=type||"dashboard";
 const active=["folder","shelf"].includes(route)?"library":route==="note"?(state.lastFinder==="resources"?"resources":"notes"):["template","draft"].includes(route)?"templates":route;
 nav.querySelectorAll("a").forEach(x=>{if(x.getAttribute("href")==="#"+active)x.setAttribute("aria-current","page");else x.removeAttribute("aria-current");});
 nav.classList.remove("opened");menu.setAttribute("aria-expanded","false");
 const f=state.groups[safeIndex(a||"")],binder=f?.ordered.find(value=>value.i===safeIndex(b||"")),notebook=c!==undefined?binder?.ordered[safeIndex(c)]:null;
 if(["dashboard","library","folder","shelf","notes","resources","note"].includes(route)&&state.load!=="ready"){
  view.innerHTML='<h1>Study Library</h1>'+feedMessage()+'<p><a href="#templates">You can still try the writing templates.</a></p>';
  document.getElementById("retry")?.addEventListener("click",loadFeed);
 }else if(route==="dashboard"){
  view.innerHTML=dashboardMarkup();
 }else if(route==="library"){
  view.innerHTML='<p class="eyebrow">CCBG · Bible Hub</p><h1>Study Library</h1><p class="lede">Look up a passage or find something to help you study.</p><div class="finder-grid">'+card("Find a Study","Search by Bible passage, title, or topic.","#notes","--lav")+card("Browse Resources","Find helpful resources, people, places, and Bible reference material.","#resources","--blue")+'</div><div class="quick-nav"><a class="action" href="#templates">Writing templates</a></div><section class="folder-section"><h2>Browse by folder</h2><p class="lede">For when you’d rather browse binders and notebooks.</p><div class="folder-grid">'+state.groups.map(g=>titleLink(g.name,fmt(g.count)+" entries",folderRoute(g),g.color)).join("")+'</div></section>';
 }else if(route==="folder"&&f){
  view.innerHTML='<p class="crumb"><a href="#library">Library</a> / '+esc(f.name)+'</p><h1>'+esc(f.name)+'</h1><p class="lede">Choose a binder to see its notebooks and entries.</p>'+plannerShortcut(f.name)+'<div class="folder-grid">'+f.ordered.map(s=>titleLink(s.name,fmt(s.items.length)+" entries"+(s.ordered.length?" · "+fmt(s.ordered.length)+" notebooks":""),shelfRoute(f,s),f.color)).join("")+'</div>';
 }else if(route==="shelf"&&binder&&(c===undefined||notebook)){
  const name=notebook?.[0]||binder.name,list=notebook?.[1]||binder.items;
  state.lastShelf=location.hash;state.lastFinder="notes";
  view.innerHTML='<p class="crumb"><a href="#library">Library</a> / <a href="'+folderRoute(f)+'">'+esc(f.name)+'</a> / '+(notebook?'<a href="'+shelfRoute(f,binder)+'">'+esc(binder.name)+'</a> / ':'')+esc(name)+'</p><h1>'+esc(name)+'</h1>'+(!notebook&&binder.ordered.length?'<div class="folder-grid">'+binder.ordered.map((r,i)=>titleLink(r[0],fmt(r[1].length)+" entries",shelfRoute(f,binder,i),f.color)).join("")+'</div>':'')+plannerShortcut(f.name,binder.name,notebook?.[0]||'')+'<div id="matches"></div>';
  drawResults(list,document.getElementById("matches"),false,false);
 }else if(route==="notes"){
  state.lastShelf="";state.lastFinder="notes";
  const quick=decode(a);
  if(quick){state.q=quick;state.studyScope="studies";state.status="all";}
  view.innerHTML='<h1>Find a Study</h1><p class="lede">Search by passage, title, or topic. If you search a passage, you can also find its chapter page.</p><div class="toolbar filterbar"><label>Search studies<input class="tool-input" type="search" id="search" placeholder="Try Genesis 6 or grace" value="'+esc(state.q)+'" maxlength="140"></label><label>Show<select class="tool-input" id="studyScope"><option value="studies">Studies and matching chapters</option><option value="chapters">Chapters only</option><option value="all">Everything in the Bible Hub</option></select></label><label>Review status<select class="tool-input" id="reviewFilter"><option value="all">Both statuses</option><option value="reviewed">Reviewed</option><option value="progress">In Progress</option></select></label></div><div id="matches"></div>';
  const filter=document.getElementById("reviewFilter"),scope=document.getElementById("studyScope");
  const results=document.getElementById("matches");filter.value=state.status;scope.value=state.studyScope;
  const refresh=()=>{state.page=1;drawResults(state.items,results,true);};
  document.getElementById("search").oninput=(e)=>{state.q=e.target.value;refresh();};
  scope.onchange=()=>{state.studyScope=scope.value;refresh();};
  filter.onchange=()=>{state.status=filter.value;refresh();};
  drawResults(state.items,results,true,false);
 }else if(route==="resources"){
  state.lastShelf="";state.lastFinder="resources";
  const available=new Set(state.items.map(s=>s.resource));
  if(state.resourceScope!=="all"&&!available.has(state.resourceScope))state.resourceScope="all";
  view.innerHTML='<h1>Browse Resources</h1><p class="lede">Browse favorite resources and Bible reference collections in one place.</p><div class="toolbar filterbar"><label>Search resources<input class="tool-input" type="search" id="resSearch" placeholder="Try Moses or Bible atlas" maxlength="140" value="'+esc(state.resourceQuery)+'"></label><label>Collection<select class="tool-input" id="resScope"><option value="all">All resources</option>'+RESOURCE_GROUPS.filter(([k])=>available.has(k)).map(([k,name])=>'<option value="'+k+'">'+esc(name)+'</option>').join("")+'</select></label></div><div id="matches"></div>';
  const scope=document.getElementById("resScope"),results=document.getElementById("matches");scope.value=state.resourceScope;
  const refresh=()=>{state.page=1;drawResults(state.items,results,"resources");};
  document.getElementById("resSearch").oninput=(e)=>{state.resourceQuery=e.target.value;refresh();};
  scope.onchange=()=>{state.resourceScope=scope.value;refresh();};
  drawResults(state.items,results,"resources",false);
 }else if(route==="note"&&state.byId.has(a)){
  const n=state.byId.get(a);
  const meta=[n.folder,n.binder,n.notebook].filter((x,i,all)=>x&&all.indexOf(x)===i).join(" · ");
  const full=n.url?'<a class="action primary" target="_blank" rel="noopener noreferrer" href="'+esc(n.url)+'">Open full entry in Notion</a>':'';
  const live="https://carlycalledbygrace.com/study.html?id="+segment(n.id);
  view.innerHTML='<p class="crumb"><a href="#library">Library</a> / <a href="'+esc(state.lastShelf||(state.lastFinder==="resources"?"#resources":"#notes"))+'">'+(state.lastShelf?"Back to binder":state.lastFinder==="resources"?"Back to Resources":"Back to Studies")+'</a></p><article class="page-bound">'+reviewTag(n)+'<h1>'+esc(n.title)+'</h1><p class="eyebrow">'+esc(meta)+'</p>'+((n.ref||n.book)?'<p class="lede">'+esc(n.ref||[n.book,n.chapter].filter(Boolean).join(" "))+'</p>':'')+'<div class="toolbar">'+full+'<a class="action" href="'+esc(live)+'">View in live Study Studio</a></div><div class="pages"><section class="panel" style="--fill:var(--lav)"><h2><span aria-hidden="true">✿</span>Study overview</h2><p class="study-summary">'+esc(n.summary||(n.url?"This entry doesn’t have a published summary. Open the full entry in Notion for the study.":"This entry doesn’t have a published summary."))+'</p></section></div></article>';
  const panel=view.querySelector(".study-summary");
  if(n.pageContent && panel){
    const body=document.createElement("div");
    if(window.NotionStudyBody?.paint(body,n.pageContent)){
      panel.replaceWith(body);
      body.previousElementSibling.textContent="Notion page notes";
    }
  }
 }else if(route==="templates"){
  view.innerHTML='<h1>Bible Templates</h1><p class="lede">Write in a template and save a test draft. It stays in this browser, not Notion or Firebase.</p><div class="card-grid">'+Object.entries(templates).map(([k,v])=>card(v.title,v.desc,"#template/"+k)).join("")+'</div>';
 }else if(route==="template"&&owns(templates,a)){
  renderDraft(a,null);
 }else if(route==="draft"&&getDrafts().some(d=>d.id===a)){
  const d=getDrafts().find(d=>d.id===a);renderDraft(d.template,d);
 }else if(route==="saved"){
  const entries=getDrafts();
  view.innerHTML='<h1>My Test Drafts</h1><p class="lede">Drafts stay only in this browser. They don’t publish or sync to another device.</p><p><a class="action primary" href="#templates">New test draft</a></p>'+(entries.length?'<div class="card-grid">'+entries.map(d=>card(d.ref||templates[d.template].title,"Open or edit test draft","#draft/"+d.id,"--mint",templates[d.template].title)).join("")+'</div>':'<p>No drafts yet. <a href="#templates">Try a template</a>.</p>');
 }else{
  view.innerHTML='<h1>Page not found</h1><p><a href="#library">Back to the library</a></p>';
 }
 const label=view.querySelector("h1")?.textContent||"The Study";document.getElementById("windowName").textContent="The Study / "+label;document.getElementById("taskWindow").textContent=label;
 if(moveFocus){view.focus({preventScroll:true});window.scrollTo(0,0);}
}
function renderDraft(key,draft){
 const t=templates[key],d=draft||{};
 view.innerHTML='<p class="crumb"><a href="#templates">Templates</a> / '+esc(t.title)+'</p><h1>'+esc(t.title)+'</h1><p class="lede">Test draft · browser only. Nothing is sent to Firebase or Notion.</p><form id="draft"><label for="draftRef"><b>Scripture or title</b></label><input id="draftRef" class="tool-input" maxlength="140" placeholder="e.g. Psalm 46" value="'+esc(d.ref||"")+'"><div class="pages '+(key==="binder"?"page-bound":"")+'">'+t.parts.map(([icon,label,color],i)=>'<section class="panel '+(key==="lined"?"lined":"")+'" style="--fill:var('+color+')"><h2><label for="part'+i+'"><span aria-hidden="true">'+icon+'</span>'+esc(label)+'</label></h2><textarea class="area" id="part'+i+'" maxlength="4000">'+esc(d.parts?.[i]||"")+'</textarea></section>').join("")+'</div><div class="toolbar"><button class="action primary" type="submit">Save test draft</button><a class="action" href="#saved">My Test Drafts</a></div><p id="status" class="status" role="status"></p></form>';
 let savedId=d.id;
 document.getElementById("draft").onsubmit=e=>{
  e.preventDefault();
  const ref=document.getElementById("draftRef").value.trim(),parts=t.parts.map((_,i)=>document.getElementById("part"+i).value.trim()),status=document.getElementById("status");
  if(!ref&&!parts.some(Boolean)){status.textContent="Write something before saving.";return;}
  try{
   const id=savedId||crypto.randomUUID();
   const records=getDrafts().filter(x=>x.id!==id);
   if(records.length>=100){status.textContent="This browser already holds 100 test drafts.";return;}
   saveDrafts([{id,template:key,ref,parts},...records]);savedId=id;
   if(location.hash!=="#draft/"+id)history.replaceState(null,"","#draft/"+id);
   status.textContent="Saved in this browser. Open My Test Drafts to check it.";
  }catch{status.textContent="This browser couldn’t save the draft. Check whether local storage is enabled.";}
 };
}
menu.onclick=()=>{const open=nav.classList.toggle("opened");menu.setAttribute("aria-expanded",String(open));};
function toggleStart(open){startMenu.hidden=!open;start.setAttribute("aria-expanded",String(open));}
start.onclick=()=>toggleStart(startMenu.hidden);
startMenu.addEventListener("click",e=>{if(e.target.closest("a"))toggleStart(false);});
document.addEventListener("click",e=>{if(!startMenu.hidden&&!e.target.closest(".taskbar"))toggleStart(false);});
document.addEventListener("keydown",e=>{if(e.key==="Escape"&&!startMenu.hidden){toggleStart(false);start.focus();}});
focusMode.onclick=()=>{const on=document.body.classList.toggle("focused");focusMode.setAttribute("aria-pressed",String(on));focusMode.textContent=on?"Show desktop":"Focus mode";toggleStart(false);};
const clock=document.getElementById("clock");function updateClock(){clock.textContent=new Intl.DateTimeFormat(undefined,{hour:"numeric",minute:"2-digit"}).format(new Date());}updateClock();setInterval(updateClock,15000);
addEventListener("hashchange",()=>{state.page=1;toggleStart(false);render(true);});loadFeed();
