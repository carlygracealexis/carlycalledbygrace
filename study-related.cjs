"use strict";
const canonical=name=>String(name||"").normalize("NFKD").toLowerCase().replace(/[^\p{L}\p{N}]+/gu," ").trim();
const category=name=>{
  const text=canonical(name);
  if(["people of the bible","key people","bible player cards","player ids"].includes(text))return "people";
  if(["places of the bible","key places","biblical places"].includes(text))return "places";
  return null;
};
const targetDb={people:"bible player cards",places:"places of the bible"};
const key=x=>String(x||"").toLowerCase().replace(/-/g,"");
const id=/^[a-f0-9]{32}$/;
function relationSpecs(properties) {
  return Object.entries(properties || {}).flatMap(([name,p])=>{
    const kind=category(name);
    return kind && p?.type==="relation"?[{kind,property:p}]:[];
  });
}
async function readRelation(fetchNotion,pageId,property) {
  if (!property.has_more) return (property.relation ?? []).map(r=>r.id);
  const output=[], seen=new Set();
  let cursor;
  do {
    const encoded = encodeURIComponent(decodeURIComponent(property.id));
    const path="/pages/"+pageId+"/properties/"+encoded+"?page_size=100"+(cursor?"&start_cursor="+encodeURIComponent(cursor):"");
    const list=await fetchNotion(path);
    if (!Array.isArray(list.results)) throw Error("Expected a paginated Notion relation.");
    for(const row of list.results) if(row?.type==="relation") output.push(row.relation?.id);
    cursor=list.has_more?list.next_cursor:null;
    if(list.has_more && (!cursor || seen.has(cursor) || seen.size>=25)) throw Error("Notion relation pagination did not complete.");
    if(cursor)seen.add(cursor);
  }while(cursor);
  return output;
}
function makeIndex(rows, raw) {
  const records=new Map(rows.map(r=>[key(r.id),r]));
  const chapters={};
  for(const [id,cardList] of raw) {
    if(!records.has(key(id)))continue;
    const out={};
    for(const kind of ["people","places"]) {
      const cards=[];
      const unique=new Set();
      for(const ref of cardList[kind]||[]) {
        const k=key(ref);
        if(!/^[a-f0-9]{32}$/.test(k)||unique.has(k))continue;
        unique.add(k);
        const x=records.get(k);
        if(x && canonical(x.database)===targetDb[kind]) cards.push({id:x.id,title:x.title});
      }
      if(cards.length)out[kind]=cards;
    }
    if(Object.keys(out).length)chapters[id]=out;
  }
  return {version:1,entries:chapters};
}
function profileFields(properties, database) {
  const fields=canonical(database)==="bible player cards"
    ? {"Role in the Bible":"Role in the Bible","Biblical Significance":"Biblical significance","Other Names":"Other names","Testament":"Testament"}
    : {"Region":"Region","Modern Day":"Modern-day location","Place Type":"Place type","Other Names":"Other names","Biblical Significance":"Biblical significance","Description":"Description"};
  return Object.entries(fields).flatMap(([name,label])=>{
    const p=properties[name];
    const value=p?.type==="rich_text"?(p.rich_text??[]).filter(r=>r.type==="text").map(r=>r.plain_text??r.text?.content??"").join("")
      :p?.type==="select"?p.select?.name:p?.type==="multi_select"?p.multi_select?.map(s=>s.name).join(", "):"";
    const text=String(value||"").trim();
    return text?[{label,text:text.length>1500?text.slice(0,1500).replace(/\s+\S*$/,"")+"…":text}]:[];
  });
}
module.exports={relationSpecs,readRelation,makeIndex,profileFields};
