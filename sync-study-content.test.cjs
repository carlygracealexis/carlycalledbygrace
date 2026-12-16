"use strict";
const test=require("node:test"), assert=require("node:assert/strict");
const {readBody,enrichPilot}=require("./sync-study-content.cjs");
const key=n=>n.toString(16).padStart(32,"0");
const rt=(plain_text,annotations={})=>({type:"text",plain_text,annotations,href:"https://example.invalid/hidden?signature=never-export"});
function block(id,type,properties={},has_children=false) {
  return {object:"block",id:key(id),type,[type]:properties,has_children};
}
test("follows local nested blocks and pages cursors, not linked content",async()=>{
  const get=new Map([
    [key(1),{results:[block(2,"column_list",{},true),block(5,"child_database",{},true),block(6,"image",{file:{url:"https://example.invalid/hidden"}},true),block(7,"synced_block",{},true)],has_more:true,next_cursor:"next"}],
    [key(1)+":next",{results:[block(8,"table",{has_column_header:true},true),block(11,"to_do",{checked:false,rich_text:[rt("Read Genesis")]})]}],
    [key(2),{results:[block(3,"column",{},true)]}],
    [key(3),{results:[block(4,"callout",{rich_text:[rt("Day 1",{bold:true})]})]}],
    [key(8),{results:[block(9,"table_row",{cells:[[rt("Passage")],[rt("Theme")]]}),block(10,"table_row",{cells:[[rt("Genesis")],[rt("Creation")]]})]}]
  ]); const visited=[];
  const body=await readBody(async p=>{
    assert.match(p,/^\/blocks\/[0-9a-f]{32}\/children\?page_size=100/);
    const id=p.split("/")[2]+(p.includes("start_cursor")?":next":"");visited.push(id);
    assert.ok(get.has(id),"Only the page and ordinary nested blocks are fetched");
    return get.get(id);
  },key(1));
  assert.equal(body.blocks[0].children[0].children[0].text[0].text,"Day 1");
  assert.deepEqual(body.blocks[0].children[0].children[0].text[0].marks,["bold"]);
  assert.equal(body.blocks[1].header,true);
  assert.equal(body.blocks[1].children[1].cells[1][0].text,"Creation");
  assert.equal(body.blocks[2].checked,false);
  assert.deepEqual(body.omitted,{child_database:1,image:1,synced_block:1});
  assert.equal(visited.length,5);
  assert.doesNotMatch(JSON.stringify(body),/example\.invalid|signature|href/);
});
test("blocks scope expansion and invalid pagination",async()=>{
  await assert.rejects(enrichPilot([{id:key(2)}],()=>{throw Error("not fetched")}),/not both found/);
  await assert.rejects(readBody(async()=>({results:[],has_more:true,next_cursor:"same"}),key(1)),/cursor/);
});
test("propagates a failed child request instead of returning a partial body",async()=>{
  const bad=async p=>p.includes(key(1))?{results:[block(2,"callout",{},true)]}:Promise.reject(Error("HTTP 503"));
  await assert.rejects(readBody(bad,key(1)),/HTTP 503/);
  await assert.rejects(readBody(bad,key(1),{maxRequests:1}),/budget/);
});

test("retains callout color, emoji, and both kinds of decorative equations",async()=>{
  const call=block(12,"callout",{color:"pink_background",icon:{type:"emoji",emoji:"🌸"},rich_text:[{type:"equation",equation:{expression:"\\large Label"},annotations:{color:"blue"}}]});
  const math=block(13,"equation",{expression:"\\texttt{Notes}"});
  const data=await readBody(async()=>({results:[call,math]}),key(1));
  assert.equal(data.blocks[0].color,"pink_background");
  assert.equal(data.blocks[0].icon,"🌸");
  assert.equal(data.blocks[0].text[0].equation,true);
  assert.equal(data.blocks[0].text[0].color,"blue");
  assert.equal(data.blocks[1].expression,"\\texttt{Notes}");
});
test("renders the supported decorative grammar, but refuses HTML, URLs and arbitrary CSS",()=>{
  require("./study-notes/notion-body.js");
  const run=globalThis.NotionStudyBody.decorative;
  const p=run("\\colorbox{#f7c2}{\\color{#c98276}{\\large{~\\texttt{SECTION~LABEL}~}}}");
  assert.equal(p[0].box,"#f7c2");
  assert.ok(p[0].children.some(x=>x.style.font==="mono" && x.text.includes("SECTION")));
  assert.equal(run("\\href{https://example.invalid}{outside link}"),null);
  assert.equal(run("\\color{red;position:absolute}unsafe"),null);
  assert.equal(run("<script>unsafe</script>"),null);
  assert.equal(run("\\text{unclosed"),null);
});

test("includes only the local Week 1 schedule and uses names, dates, and statuses",async()=>{
  const page="42bf832016a280eda613c812616834e2", db=key(200),source=key(201);
  function row(title,start,status,week="Week 1"){return {object:"page",parent:{data_source_id:source},properties:{"Study or Course":{title:[rt(title)]},Select:{select:{name:week}},Date:{date:start?{start}:null},Status:{status:{name:status}},"Private extra":{rich_text:[rt("do not export")]}}};}
  const mock=async(p,o)=>{
    if(p.startsWith("/blocks/"))return {results:[block(200,"child_database",{title:"Planned Study Schedule"}),block(202,"child_database",{title:"Unrelated private view"})]};
    if(p==="/databases/"+db)return {object:"database",id:db,parent:{page_id:page},title:[rt("Planned Study Schedule")],data_sources:[{id:source}]};
    if(p==="/data_sources/"+source)return {object:"data_source",id:source,parent:{database_id:db},properties:Object.fromEntries([["Study or Course","title"],["Select","select"],["Date","date"],["Status","status"]].map(([name,type])=>[name,{type}]))};
    if(p==="/data_sources/"+source+"/query"){assert.equal(o.method,"POST");assert.equal(JSON.parse(o.body).filter.or[0].select.equals,"Week 1");return {results:[row("W1D2 Example reading",null,"Not started"),row("W1D1 Another reading","2026-02-02T23:00:00-05:00","Done"),row("W2D1 Excluded row","2026-02-02","Done","Week 2")]};}
    throw Error("Unexpected read: "+p);
  };
  const body=await readBody(mock,page);
  assert.equal(body.blocks[0].text[0].text,"Planned Study Schedule");
  assert.deepEqual(body.blocks[2].children.slice(1).map(r=>r.cells.map(c=>c[0].text)), [
    ["Day 1 · Another reading","Feb 2, 2026","Done"],
    ["Day 2 · Example reading","Not dated","Not started"]
  ]);
  assert.doesNotMatch(JSON.stringify(body),/do not export|Excluded row|T23:00/);
  assert.equal(body.omitted.child_database,1);
  await assert.rejects(readBody(async (p,o)=>p==="/databases/"+db ? {...await mock(p,o),parent:{page_id:key(500)}} : mock(p,o),page),/not a local child/);
});

test("Week 1 emits seven unique callouts while retaining the real Day 4 passage",async()=>{
  const page="42bf832016a280eda613c812616834e2",db=key(200),source=key(201);
  const label="All Things Created Through Christ";
  const days=["DAY 1: Reading","DAY 2: Reading","DAY 3: Reading","DAY 4: Colossians 1:15-17 "+label,"DAY 4: "+label,"DAY 5: Reading","DAY 6: Reading","DAY 7: Reading"];
  const mock=async(p)=>{
    if(p.startsWith("/blocks/"))return {results:[...days.map((day,i)=>block(100+i,"callout",{rich_text:[rt(day)]})),block(200,"child_database",{title:"Planned Study Schedule"})]};
    if(p==="/databases/"+db)return {object:"database",id:db,parent:{page_id:page},title:[rt("Planned Study Schedule")],data_sources:[{id:source}]};
    if(p==="/data_sources/"+source)return {object:"data_source",id:source,parent:{database_id:db},properties:Object.fromEntries([["Study or Course","title"],["Select","select"],["Date","date"],["Status","status"]].map(([name,type])=>[name,{type}]))};
    if(p==="/data_sources/"+source+"/query")return {results:[]};
    throw Error("Unexpected read: "+p);
  };
  const body=await readBody(mock,page);
  const exported=body.blocks.filter(b=>b.type==="callout").map(b=>b.text[0].text);
  assert.equal(exported.length,7);
  assert.equal(exported[3],days[3]);
  assert.match(JSON.stringify(body),/Colossians 1:15-17/);
  assert.equal(days.length,8);
});

test("re-running the page-body pilot replaces notes after a Notion edit without touching other entries",async()=>{
  const ids=["8b4f832016a28228889d01ed0e9a7dae","f92f832016a283b990a4812e2ff8971b"];
  const rows=ids.map((id,i)=>({id,title:["Genesis 21","Genesis 6"][i]}));
  const other={id:key(450),title:"Keep this metadata only"};
  let version="Original";
  const fetcher=async p=>{
    assert.ok(ids.some(id=>p===`/blocks/${id}/children?page_size=100`),p);
    return {results:[block(500,"paragraph",{rich_text:[rt(version)]})]};
  };
  await enrichPilot([...rows,other],fetcher);
  assert.ok(rows.every(x=>JSON.stringify(x.pageContent).includes("Original")));
  version="Updated observation";
  await enrichPilot([...rows,other],fetcher);
  assert.ok(rows.every(x=>JSON.stringify(x.pageContent).includes("Updated observation")));
  assert.doesNotMatch(JSON.stringify(rows),/Original/);
  assert.deepEqual(other,{id:key(450),title:"Keep this metadata only"});
});

test("a failed second chapter leaves unchanged notes and makes no extra reads",async()=>{
  const first={id:"f92f832016a283b990a4812e2ff8971b",pageContent:{version:1,blocks:[]}};
  const second={id:"8b4f832016a28228889d01ed0e9a7dae"};
  const before=structuredClone([first,second]);
  const seen=[];
  await assert.rejects(enrichPilot([first,second],async(path)=>{
    seen.push(path);
    if(path.includes(second.id))throw Error("Notion read unavailable");
    return {results:[block(500,"paragraph",{rich_text:[rt("Do not replace yet")]})]};
  }),/Notion read unavailable/);
  assert.deepEqual([first,second],before);
  assert.equal(seen.length,2);
});

test("publishing selects reviewed and in-progress studies, not private app areas",()=>{
  const {select,hasContent}=require("./sync-chapter-bodies.cjs");
  const a="f92f8320-16a2-83b9-90a4-812e2ff8971b",b="8b4f8320-16a2-8228-889d-01ed0e9a7dae";
  const fake=(i,db,folder)=>({id:"1"+a.slice(1,-1)+i,database:db,folder});
  const picked=select([{id:a,database:"Chapter Database",reviewed:true},{id:b,database:"Chapter Database",reviewed:false},
    fake(2,"Prayer Request Board"),fake(3,"My Weekly Check-In — Activity"),fake(4,"NOTES DATABASE","Personal"),
    fake(5,"NOTES DATABASE","Bible"),fake(6,"Word Studies")]);
  assert.deepEqual([...picked.keys()],[a,b,fake(5).id,fake(6).id]);
  assert.equal(hasContent([{type:"heading_2",text:[{text:"Template"}]}]),false);
  assert.equal(hasContent([{type:"column",children:[{type:"paragraph",text:[{text:"My study note"}]}]}]),true);
});

test("copies file and external images in order without exporting their source URLs",async()=>{
 const file=block(21,"image",{type:"file",file:{url:"https://prod-files-secure.s3.us-west-2.amazonaws.com/file.png?X-Amz-Signature=example"},caption:[{type:"text",plain_text:"Ornate divider"}]});
 const external=block(22,"image",{type:"external",external:{url:"https://images.example.com/divider.webp"},caption:[]});
 const end=block(23,"image",{type:"file",file:{url:"https://notionusercontent.com/unavailable.png"}});
 const seen=[],prev="./study-notes/media/"+"f".repeat(64)+".png";
 const a="./study-notes/media/"+"a".repeat(64)+".png",b="./study-notes/media/"+"b".repeat(64)+".webp";
 const body=await readBody(async()=>({results:[file,block(24,"divider",{}),external,end]}),key(1),{
  includeSchedule:false,previousImages:new Map([[end.id.replace(/-/g,""),prev]]),
  copyMedia:async(url,opt)=>{seen.push([new URL(url).hostname,opt.external]);return seen.length===1?a:seen.length===2?b:"";}
 });
 assert.deepEqual(seen,[["prod-files-secure.s3.us-west-2.amazonaws.com",false],["images.example.com",true],["notionusercontent.com",false]]);
 assert.deepEqual(body.blocks.map(n=>n.src||n.type),[a,"divider",b,prev]);
 assert.equal(body.blocks[0].caption[0].text,"Ornate divider");
 assert.equal(body.omitted.image,1);
 assert.doesNotMatch(JSON.stringify(body),/https:|signature/i);
});

test("old exports with skipped images get backfilled; complete caches stay reusable",()=>{
 const {needsImageRefresh}=require("./sync-chapter-bodies.cjs");
 assert.equal(needsImageRefresh({blocks:[{type:"divider"}],omitted:{image:5}}),true);
 assert.equal(needsImageRefresh({blocks:[{type:"divider"}],omitted:{}}),false);
 assert.equal(needsImageRefresh({blocks:[{type:"image",blockId:"a".repeat(32),src:"./study-notes/media/"+"f".repeat(64)+".png"}]}),true);
});

test("external image downloads accept only public IPv4 and known image bytes",()=>{
 const {publicIPv4,imageType}=require("./cathedral-media.cjs");
 assert.equal(publicIPv4("8.8.8.8"),true);
 for(const ip of ["127.0.0.1","192.168.1.2","10.1.1.9","169.254.169.254","100.100.100.200","::1","::ffff:127.0.0.1"])assert.equal(publicIPv4(ip),false);
 assert.equal(imageType(Buffer.from("<html>not an image</html>")),"");
 assert.equal(imageType(Buffer.from("89504e470d0a1a0a00000000","hex")),"png");
});
