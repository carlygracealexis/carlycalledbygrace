"use strict";
const {test}=require("node:test");
const assert=require("node:assert/strict");
const {coverImporter}=require("./sync-notion.js");
const {build}=require("./cathedral-catalog.cjs");
const {readBody}=require("./sync-study-content.cjs");
const {needsCalloutRefresh}=require("./sync-chapter-bodies.cjs");
const image="./notion-assets/"+"a".repeat(64)+".webp", revised="./notion-assets/"+"b".repeat(64)+".webp";
const page=(url,revision="2",kind="file")=>({id:"1".repeat(32),cover:{type:kind,[kind]:{url}},last_edited_time:revision});
test("mirrors both cover kinds, dedupes Notion signatures and keeps a prior local asset on transient failure",async()=>{
 const calls=[], copy=coverImporter(new Map([["1".repeat(32),{cover:image,coverRevision:"1"}]]),async(url,opts)=>{calls.push({url,opts});return url.includes("bad")?"":revised},()=>true);
 const source="https://test.invalid/cloud/image";
 assert.equal((await copy(page(source,"1"))).cover,image);
 const result=await Promise.all([copy(page(source+"?sig=one")),copy(page(source+"?sig=two"))]);
 assert.deepEqual(result,[{cover:revised,coverRevision:"2"},{cover:revised,coverRevision:"2"}]);
 assert.equal(calls.length,1);
 assert.deepEqual(await copy(page(source+"/bad","3","external")),{cover:image,coverRevision:"1"});
 assert.equal(calls[1].opts.external,true);
 assert.deepEqual(await copy({...page(source),cover:null}),{});
 assert.ok(!JSON.stringify(result).includes("https:"));
});
test("catalog emits safe covers, category and testament labels, and notebook links",()=>{
 const entry="1".repeat(32), notebook="2".repeat(32), book="3".repeat(32);
 const {catalog,relations}=build([
  {id:entry,title:"Example Prayer",database:"Study Entries",cover:image,notebookIds:[notebook,"4".repeat(32)],categories:["Just talking to God"],date:"2026-12-16"},
  {id:notebook,title:"Example Notebook",database:"Notebooks",cover:"https://test.invalid/signed"},
  {id:book,title:"Genesis",database:"The Book Vault"}
 ]);
 const rows=Object.fromEntries(catalog.studies.map(r=>[r.id,r]));
 assert.equal(rows[entry].cover,image);
 assert.equal(rows[entry].categories[0],"Just talking to God");
 assert.equal(rows[entry].notebook,"Example Notebook");
 assert.deepEqual(rows[entry].notebookIds,[notebook]);
 assert.equal(rows[notebook].cover,undefined);
 assert.equal(rows[book].testament,"Old Testament");
 assert.deepEqual(relations.entries[notebook],[entry]);
});
test("production body export preserves emoji and mirrored file icons, and old callouts can be refreshed",async()=>{
 const id="1".repeat(32), art="./study-notes/media/"+"a".repeat(64)+".png";
 const make=(n,icon)=>({id:String(n).repeat(32),object:"block",type:"callout",callout:{icon,rich_text:[{plain_text:"Text"}]}});
 const body=await readBody(async()=>({results:[make(2,{type:"emoji",emoji:"🕯️"}),make(3,{type:"external",external:{url:"https://test.invalid/temporary"}})]}),id,{includeSchedule:false,copyMedia:async()=>art});
 assert.equal(body.blocks[0].icon,"🕯️");
 assert.equal(body.blocks[1].iconSrc,art);
 assert.ok(!JSON.stringify(body).includes("temporary"));
 assert.equal(needsCalloutRefresh(body),true);
 assert.equal(needsCalloutRefresh({...body,calloutIcons:1}),false);
});

test("only the named Character Profile Pic field provides a separate card thumbnail",async()=>{
 const calls=[], loader=coverImporter(new Map(),async(url)=>{calls.push(url);return url.endsWith("/image")?image:""},()=>true);
 const p={id:"1".repeat(32),last_edited_time:"1",properties:{
  "Cover Image":{type:"files",files:[{type:"external",external:{url:"https://example.invalid/do-not-use"}}]},
  "✦ Profile Pic ✦":{type:"files",files:[
   {type:"external",external:{url:"https://example.invalid/not-image"}},
   {type:"external",external:{url:"https://example.invalid/image"}}
  ]}
 }};
 assert.deepEqual(await loader(p,"study"),{});
 assert.deepEqual(await loader(p,"character"),{thumbnail:image,thumbnailRevision:"1"});
 assert.deepEqual(calls,["https://example.invalid/not-image","https://example.invalid/image"]);
 const {catalog}=build([{...p,title:"Example Character",database:"Character Collection",thumbnail:image},{id:"2".repeat(32),title:"Unrelated",database:"Study Entries",thumbnail:image}]);
 const rows=new Map(catalog.studies.map(r=>[r.title,r]));
 assert.equal(rows.get("Example Character").thumbnail,image);
 assert.equal(rows.get("Example Character").cover,undefined);
 assert.equal(rows.get("Unrelated").thumbnail,undefined);
});
