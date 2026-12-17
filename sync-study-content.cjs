"use strict";
// Read only descendants that are part of the approved page body. In
// particular, never follow a database view, page link, or synced source.
const WEEK_ONE="42bf832016a280eda613c812616834e2";
const SCHEDULE_TITLE="Planned Study Schedule";
const PILOT = new Set([
  "8b4f832016a28228889d01ed0e9a7dae", // Genesis 21
  "f92f832016a283b990a4812e2ff8971b"  // Genesis 6
]);
const idKey = id => typeof id === "string" ? id.replace(/-/g,"").toLowerCase() : "";
const textTypes = new Set(["paragraph","heading_1","heading_2","heading_3","bulleted_list_item","numbered_list_item","to_do","toggle","quote","callout","code"]);
const containers = new Set(["column_list","column","table"]);
const STRUCTURAL = new Set(["child_database","child_page","link_to_page","synced_block","breadcrumb","table_of_contents","link_preview","embed","bookmark","image","video","audio","file","pdf","unsupported"]);
const colors=new Set(["gray","brown","orange","yellow","green","blue","purple","pink","red"]);
function color(value) {
  return typeof value==="string" && colors.has(value.replace(/_background$/,"")) ? value : undefined;
}
const flags = ["bold","italic","strikethrough","underline","code"];
function rich(parts) {
  if (!Array.isArray(parts)) return [];
  // Ignore user/database/page mentions and all link URLs; a URL can be an
  // expiring signed download or a reference outside the approved Hub.
  return parts.filter(p=>p?.type==="text" || p?.type==="equation")
    .map(p=>({text:String(p.type==="equation" ? p.equation?.expression||"" : p.plain_text??p.text?.content??""),
      marks:flags.filter(k=>p.annotations?.[k]===true), ...(p.type==="equation"?{equation:true}:{}),
      ...(color(p.annotations?.color)?{color:p.annotations.color}:{})})).filter(p=>p.text);
}

function plain(text){ return [{text:String(text),marks:[]}]; }
function shortDate(value){
  const date=typeof value==="string"?value.match(/^\d{4}-\d{2}-\d{2}(?=$|[T ])/):null;
  if(!date)return "";
  const d=new Date(date[0]+"T00:00:00Z");
  if(Number.isNaN(d.getTime())||d.toISOString().slice(0,10)!==date[0])return "";
  return d.toLocaleDateString("en-US",{month:"short",day:"numeric",year:"numeric",timeZone:"UTC"});
}
async function weekSchedule(fetchNotion, databaseId, pageId) {
  if(pageId!==WEEK_ONE||!/^[0-9a-f]{32}$/.test(databaseId))throw Error("Unexpected schedule scope.");
  const database=await fetchNotion("/databases/"+databaseId);
  if(database?.object!=="database"||idKey(database.id)!==databaseId||
      idKey(database.parent?.page_id)!==pageId||database.archived||database.in_trash)
      throw Error("The planned schedule is not a local child database.");
  if(rich(database.title).map(r=>r.text).join("").trim()!==SCHEDULE_TITLE)
    throw Error("Unexpected schedule database title.");
  const sources=Array.isArray(database.data_sources)?database.data_sources:[];
  const named=sources.filter(a=>a?.name===SCHEDULE_TITLE);
  const descriptor=sources.length===1?sources[0]:named.length===1?named[0]:null;
  const sourceId=idKey(descriptor?.id);
  if(!/^[0-9a-f]{32}$/.test(sourceId))throw Error("Unexpected schedule data source.");
  const source=await fetchNotion("/data_sources/"+sourceId);
  if(source?.object!=="data_source"||idKey(source.id)!==sourceId||idKey(source.parent?.database_id)!==databaseId||
    source.archived||source.in_trash||
    source.properties?.["Study or Course"]?.type!=="title"||
    source.properties?.Select?.type!=="select"||
    source.properties?.Date?.type!=="date"||source.properties?.Status?.type!=="status"){
    throw Error("The Week 1 schedule does not match its approved columns.");
  }
  const q={page_size:30,filter:{or:[
    {property:"Select",select:{equals:"Week 1"}},
    {property:"Study or Course",title:{starts_with:"W1D"}}
  ]}};
  const result=await fetchNotion("/data_sources/"+sourceId+"/query",{method:"POST",body:JSON.stringify(q)});
  if(!Array.isArray(result?.results)||result.has_more||result.results.length>30)
    throw Error("The Week 1 schedule was unexpectedly large or incomplete.");
  const rows=[];
  const validStatuses=new Set(["Not started","In progress","Done"]);
  for(const row of result.results){
    if(row?.archived||row?.in_trash)continue;
    if(row?.object!=="page"||idKey(row.parent?.data_source_id)!==sourceId)throw Error("Unexpected schedule row.");
    const p=row.properties||{};
    const title=rich(p["Study or Course"]?.title).map(r=>r.text).join("").trim();
    const day=title.match(/^W1D([1-7])\b[\s:–-]*/i);
    if(!title||(!day&&p.Select?.select?.name!=="Week 1"))continue;
    const start=p.Date?.date?.start,end=p.Date?.date?.end;
    const startLabel=shortDate(start),endLabel=shortDate(end);
    const date=startLabel&&endLabel&&startLabel!==endLabel?startLabel+" – "+endLabel:startLabel||"Not dated";
    const status=validStatuses.has(p.Status?.status?.name)?p.Status.status.name:"—";
    rows.push({title:day?"Day "+day[1]+" · "+title.slice(day[0].length):title,date,status,day:day?Number(day[1]):99,sortDate:startLabel?String(start).slice(0,10):"9999-99-99"});
  }
  rows.sort((a,b)=>a.day-b.day||a.sortDate.localeCompare(b.sortDate)||a.title.localeCompare(b.title));
  const output=[
    {type:"heading_2",text:plain(SCHEDULE_TITLE)},
    {type:"paragraph",text:plain("Only readings added to the schedule appear here. The full seven-day plan is above.")}
  ];
  if(!rows.length)output.push({type:"paragraph",text:plain("No Week 1 readings have been scheduled yet.")});
  else output.push({type:"table",header:true,children:[["Reading","Date","Status"],...rows.map(r=>[r.title,r.date,r.status])]
    .map(row=>({type:"table_row",cells:row.map(plain)}))});
  return output;
}

// Notion's source page has a second Day 4 tile without a passage. Only
// suppress that known empty duplicate when the complete tile is present.
function removeKnownWeekOneDuplicate(tree){
  const collapse=node=>[
    ...(Array.isArray(node.text)?node.text.map(x=>x.text):[]),
    ...(node.children||[]).map(collapse)
  ].join(" ").replace(/\s+/g," ").trim();
  const callouts=[];
  function collect(nodes){
    for(const b of nodes){
      if(b.type==="callout")callouts.push(b);
      if(b.children)collect(b.children);
    }
  }
  collect(tree);
  const duplicate=callouts.filter(b=>/^DAY 4:\s*All Things Created Through Christ$/i.test(collapse(b)));
  const complete=callouts.filter(b=>/^DAY 4:\s*Colossians 1:15\s*[-–]\s*17\s+All Things Created Through Christ$/i.test(collapse(b)));
  if(duplicate.length!==1||complete.length!==1)return tree;
  const prune=nodes=>nodes.filter(b=>b!==duplicate[0]).map(b=>b.children?{...b,children:prune(b.children)}:b);
  return prune(tree);
}

async function readBody(fetchNotion,id,{maxBlocks=3500,maxRequests=350,maxDepth=16,includeSchedule=true,copyMedia,previousImages}={}) {
  const key=idKey(id);
  if(!/^[a-f0-9]{32}$/.test(key)) throw Error("Invalid content page identifier.");
  const omitted=new Map(), seen=new Set();
  let blocks=0, requests=0, scheduleSeen=false;
  function omit(type) { const label=STRUCTURAL.has(type)?type:"unsupported"; omitted.set(label,(omitted.get(label)||0)+1); }
  async function children(parent,depth) {
    if(depth>maxDepth || seen.has(parent)) throw Error("Content tree exceeds the permitted depth or repeats a block.");
    seen.add(parent);
    const out=[],cursors=new Set();
    let cursor;
    do {
      if(++requests>maxRequests) throw Error("Content page exceeded the request budget.");
      const result=await fetchNotion("/blocks/"+parent+"/children?page_size=100"+(cursor?"&start_cursor="+encodeURIComponent(cursor):""));
      if(!Array.isArray(result?.results)) throw Error("Unexpected block list.");
      for (const b of result.results) {
        if(++blocks>maxBlocks) throw Error("Content page exceeded the block budget.");
        if(b?.archived || b?.in_trash) continue;
        const id=idKey(b?.id),type=b?.type;
        if (b?.object!=="block" || !/^[a-f0-9]{32}$/.test(id)) throw Error("Unexpected content block.");
        const a=b[type]||{};
        if(includeSchedule && key===WEEK_ONE && depth===0 && type==="child_database" && a.title===SCHEDULE_TITLE){
          if(scheduleSeen)throw Error("More than one schedule matched the pilot.");
          scheduleSeen=true;
          out.push(...await weekSchedule(fetchNotion,id,key));
          continue;
        }
        if(type==="equation") {
          const expression=typeof a.expression==="string"?a.expression.trim():"";
          if(expression)out.push({type,expression,...(color(a.color)?{color:a.color}:{})});
          continue;
        }
        if (type==="divider") {out.push({type});continue}
        if (type==="image") {
          const medium=a.type==="file"||a.type==="external"?a[a.type]:null;
          let src="";
          if(copyMedia && typeof medium?.url==="string"){
            try{src=await copyMedia(medium.url,{external:a.type==="external"});}catch{}
          }
          if(!src){omit(type);src=previousImages?.get(id)||"";}
          if(/^\.\/study-notes\/media\/[a-f0-9]{64}\.(?:png|jpg|gif|webp|avif)$/i.test(src)){
            out.push({type,blockId:id,src,caption:rich(a.caption)});
          }
          continue;
        }
        if (type==="table_row") {out.push({type,cells:(Array.isArray(a.cells)?a.cells:[]).map(rich)});continue}
        if (!textTypes.has(type) && !containers.has(type)) {omit(type);continue}
        const node={type};
        if(color(a.color))node.color=a.color;
        if(type==="callout" && a.icon?.type==="emoji" && typeof a.icon.emoji==="string" && /^[^\x00-\x1f<>]{1,24}$/u.test(a.icon.emoji))node.icon=a.icon.emoji;
        if(type==="callout" && !node.icon && copyMedia){
          const icon=a.icon, kind=icon?.type;
          const url=["file","external","custom_emoji"].includes(kind)?icon[kind]?.url:null;
          if(typeof url==="string"){
            let src="";try{src=await copyMedia(url,{external:kind!=="file"});}catch{}
            if(/^\.\/study-notes\/media\/[a-f0-9]{64}\.(?:png|jpg|gif|webp|avif)$/i.test(src))node.iconSrc=src;
          }
        }
        if(textTypes.has(type)) node.text=rich(a.rich_text);
        if(type==="to_do") node.checked=a.checked===true;
        if(type==="table"){node.header=a.has_column_header===true;node.rowHeader=a.has_row_header===true;}
        if(b.has_children) node.children=await children(id,depth+1);
        out.push(node);
      }
      cursor=result.has_more?result.next_cursor:undefined;
      if(result.has_more && (typeof cursor!=="string" || !cursor || cursors.has(cursor))) throw Error("Invalid block cursor.");
      cursors.add(cursor);
    }while(cursor);
    return out;
  }
  const body=await children(key,0);
  if(includeSchedule&&key===WEEK_ONE&&!scheduleSeen)throw Error("The Week 1 schedule was not found in the approved page.");
  return {version:1,blocks:key===WEEK_ONE?removeKnownWeekOneDuplicate(body):body,omitted:Object.fromEntries(omitted)};
}
function renderedCount(blocks){
  return blocks.reduce((total,b)=>total+(b.expression||b.text?.some(r=>r.text.trim())||b.cells?.some(c=>c.some(r=>r.text.trim()))?1:0)+renderedCount(b.children||[]),0)
}
// Only page IDs already validated by the main metadata export can be read.
// Fail the export before writing rather than publishing partly fetched pages.
async function enrichPilot(rows, fetchNotion) {
  const picked=rows.filter(r=>PILOT.has(idKey(r.id)));
  if(picked.length!==PILOT.size || new Set(picked.map(r=>idKey(r.id))).size!==PILOT.size) throw Error("The approved pilot pages were not both found in the Hub.");
  let count=0,nextRequest=0;
  const paced=async (path,options)=>{
    const delay=nextRequest-Date.now();
    if(delay>0) await new Promise(resolve=>setTimeout(resolve,delay));
    nextRequest=Date.now()+375;
    return fetchNotion(path,options);
  };
  const loaded=[];
  for (const row of picked) {
    const page=await readBody(paced,row.id);
    const readable=renderedCount(page.blocks);
    if (!readable) throw Error("A pilot page had no readable body; nothing was published.");
    count+=readable;
    loaded.push([row,page]);
  }
  for(const [row,page] of loaded) row.pageContent=page;
  return {pages:picked.length,blocks:count};
}
module.exports={readBody,enrichPilot};
