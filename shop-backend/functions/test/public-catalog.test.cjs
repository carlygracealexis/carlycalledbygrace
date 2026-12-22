"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const vm=require("node:vm");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {publicProducts,script,checkPublicFiles,checkPublicMedia}=require("../public-catalog.cjs");
const A="CCBG-MUS-0001",B="CCBG-MUS-0002",C="CCBG-MUS-0003";
const make=(slug,ext={})=>({title:slug,artist:"CarlyGraceAlexis",priceCents:199,currency:"USD",preview:"./audio/"+slug+"-preview.mp3",...ext});
const legacy={[A]:make("a")};
const good={...legacy,[B]:make("b"),[C]:make("c",{kind:"collection",tracks:[A,B],artwork:"./artwork/c.webp",priceCents:349})};
test("existing song rows stay byte-compatible with the prior generated projection",()=>{
 assert.deepEqual(publicProducts(legacy),[{sku:A,...legacy[A]}]);
});
test("collection output includes ordered members and artwork but no private paths",()=>{
 const [,,p]=publicProducts(good);
 assert.deepEqual(p.tracks,[A,B]);
 assert.equal(p.artwork,"./artwork/c.webp");
 assert.equal(p.kind,"collection");
 assert.ok(!script(good).includes("private-music"));
});
test("a sandbox-only SKU is tagged explicitly",()=>{
 assert.equal(publicProducts({...legacy,[B]:make("b",{sandboxOnly:true})})[1].sandboxOnly,true);
});
test("reject duplicated previews, remote/traversing paths, private locators and non-integer prices",()=>{
 for(const ext of [{preview:"./audio/a-preview.mp3"},{preview:"../a.mp3"},{artwork:"https://a.example/photo.png"},{file:"private-music/a.mp3"},{privateObject:"private-music/a.mp3"},{priceCents:9.99},{sandboxOnly:"false"}]){
  assert.throws(()=>publicProducts({...legacy,[B]:make("b",ext)}),/Invalid product/);
 }
});
test("reject absent, repeated, nested, and sandbox-only production members",()=>{
 for(const tracks of [[A,A],[A,C],[A,"CCBG-MUS-9999"]])assert.throws(()=>publicProducts({...good,[C]:{...good[C],tracks}}),/Invalid product/);
 assert.throws(()=>publicProducts({...good,[B]:{...good[B],sandboxOnly:true}}),/Invalid product/);
});
test("serialized title cannot create a script end tag",()=>{
 const text=script({[A]:make("a",{title:"A </script> Title"})});
 assert.ok(!text.includes("</script>"));
 const holder={window:{}};
 vm.runInNewContext(text,holder);
 assert.equal(holder.window.CCBG_SHOP_PRODUCTS[0].title,"A </script> Title");
});
test("checks local assets and refuses symlinks",t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"ccbg-art-"));
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 fs.mkdirSync(path.join(root,"audio"));
 fs.mkdirSync(path.join(root,"artwork"));
 for(const {preview} of publicProducts(good))fs.writeFileSync(path.join(root,preview),"fixture");
 assert.throws(()=>checkPublicFiles(publicProducts(good),root),/ENOENT/);
 fs.symlinkSync("../audio/a-preview.mp3",path.join(root,"artwork/c.webp"));
 assert.throws(()=>checkPublicFiles(publicProducts(good),root),/invalid artwork/);
 fs.unlinkSync(path.join(root,"artwork/c.webp"));
 fs.writeFileSync(path.join(root,"artwork/c.webp"),"fixture");
 assert.doesNotThrow(()=>checkPublicFiles(publicProducts(good),root));
});

test("publish media preflight rejects full audio, mislabeled MP3 and unverified duration",()=>{
 const probe=(duration,format_name="mp3")=>()=>({format:{duration,format_name},streams:[{codec_name:"mp3"}]});
 const rows=publicProducts(legacy);
 assert.doesNotThrow(()=>checkPublicMedia(rows,"/tmp",{probe:probe("60.1999")}));
 for(const mock of [probe("60.21"),probe("45","wav"),probe("N/A")]){
  assert.throws(()=>checkPublicMedia(rows,"/tmp",{probe:mock}),/60 seconds or less/);
 }
});
test("publish media preflight checks the cover's raster signature",t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"ccbg-art-"));
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 fs.mkdirSync(path.join(root,"artwork"));
 const file=path.join(root,"artwork/c.webp");
 const mock=()=>({format:{duration:52,format_name:"mp3"},streams:[{codec_name:"mp3"}]});
 fs.writeFileSync(file,"<svg onload=alert(1)>");
 assert.throws(()=>checkPublicMedia(publicProducts(good),root,{probe:mock}),/artwork bytes/);
 fs.writeFileSync(file,Buffer.concat([Buffer.from("RIFF"),Buffer.alloc(4),Buffer.from("WEBPVP8 ")]));
 assert.doesNotThrow(()=>checkPublicMedia(publicProducts(good),root,{probe:mock}));
});
