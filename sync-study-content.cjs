"use strict";
// Read only descendants that are part of the approved page body. In
// particular, never follow a database view, page link, or synced source.
const PILOT = new Set([
  "42bf832016a280eda613c812616834e2", // Week 1: Reading Plan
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
async function readBody(fetchNotion,id,{maxBlocks=3500,maxRequests=350,maxDepth=16}={}) {
  const key=idKey(id);
  if(!/^[a-f0-9]{32}$/.test(key)) throw Error("Invalid content page identifier.");
  const omitted=new Map(), seen=new Set();
  let blocks=0, requests=0;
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
        if(type==="equation") {
          const expression=typeof a.expression==="string"?a.expression.trim():"";
          if(expression)out.push({type,expression,...(color(a.color)?{color:a.color}:{})});
          continue;
        }
        if (type==="divider") {out.push({type});continue}
        if (type==="table_row") {out.push({type,cells:(Array.isArray(a.cells)?a.cells:[]).map(rich)});continue}
        if (!textTypes.has(type) && !containers.has(type)) {omit(type);continue}
        const node={type};
        if(color(a.color))node.color=a.color;
        if(type==="callout" && a.icon?.type==="emoji" && typeof a.icon.emoji==="string" && /^[^\x00-\x1f<>]{1,24}$/u.test(a.icon.emoji))node.icon=a.icon.emoji;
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
  return {version:1,blocks:body,omitted:Object.fromEntries(omitted)};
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
  const paced=async (path)=>{
    const delay=nextRequest-Date.now();
    if(delay>0) await new Promise(resolve=>setTimeout(resolve,delay));
    nextRequest=Date.now()+375;
    return fetchNotion(path);
  };
  for (const row of picked) {
    const page=await readBody(paced,row.id);
    const readable=renderedCount(page.blocks);
    if (!readable) throw Error("A pilot page had no readable body; nothing was published.");
    count+=readable;
    row.pageContent=page;
  }
  return {pages:picked.length,blocks:count};
}
module.exports={readBody,enrichPilot};
