"use strict";
const test=require("node:test"), assert=require("node:assert/strict");
const {relationSpecs,readRelation,makeIndex}=require("./study-related.cjs");
const a="f92f8320-16a2-83b9-90a4-812e2ff8971b",b="414f8320-16a2-802e-a858-d5c6787c33e1",c="414f8320-16a2-80c4-977a-e414318c370d";
test("reads the actual icon-prefixed relationship headings and ignores other fields",()=>{
 const property={type:"relation",relation:[{id:b}]};
 assert.deepEqual(relationSpecs({"🙋🏼‍♂️ People of The Bible":property,"🏞️ Places of the Bible":property,"Owner":property}).map(r=>r.kind),["people","places"]);
});
test("keeps only unique cards drawn from the correct published databases",()=>{
 const rows=[{id:a,database:"Chapter Database"},{id:b,database:"BIBLE PLAYER CARDS",title:"Hagar"},{id:c,database:"Places of the Bible",title:"Beersheba"}];
 const raw=new Map([[a,{people:[b,b,c,"no"],places:[c,b]}]]);
 assert.deepEqual(makeIndex(rows,raw),{version:1,entries:{[a]:{people:[{id:b,title:"Hagar"}],places:[{id:c,title:"Beersheba"}]}}});
});
test("follows the complete paginated relation without asking Notion to write",async()=>{
 const seen=[];
 const f=async(path)=>{seen.push(path);return seen.length===1?{results:[{type:"relation",relation:{id:b}}],has_more:true,next_cursor:"cursor"}:{results:[{type:"relation",relation:{id:c}}],has_more:false}};
 assert.deepEqual(await readRelation(f,a,{id:"x%7Cy",has_more:true}),[b,c]);
 assert.match(seen[1],/\/properties\/x%7Cy\?page_size=100&start_cursor=cursor$/);
});

test("uses the Verse Mapping notebook and ignores the retired Verse Map database",()=>{
 const {build,VERSE_MAPPING_NOTEBOOK}=require("./cathedral-catalog.cjs");
 const {catalog,relations}=build([
  {id:VERSE_MAPPING_NOTEBOOK,database:"Notebooks",title:"Verse Mapping"},
  {id:a,database:"Study Entries",title:"Notebook entry",notebookIds:[VERSE_MAPPING_NOTEBOOK]},
  {id:b,database:"Study Entries",title:"Tagged entry",type:"Verse Map"},
  {id:c,database:"Verse Map",title:"Retired entry"}
 ]);
 assert.equal(catalog.studies.find(x=>x.id===a).notebook,"Verse Mapping");
 assert.equal(catalog.studies.filter(x=>x.entryKind==="verse-map").length,2);
 assert.ok(!catalog.studies.some(x=>x.id===c));
 assert.deepEqual(relations.entries[a],[VERSE_MAPPING_NOTEBOOK]);
 assert.deepEqual(relations.entries[VERSE_MAPPING_NOTEBOOK],[a]);
});
