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
