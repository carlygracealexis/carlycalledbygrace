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
