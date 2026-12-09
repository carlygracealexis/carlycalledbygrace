"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {coverSource,coverName}=require("./study-entry-covers.cjs");
const hosted=file=>({type:"file",file:{url:"https://prod-files-secure.s3.us-west-2.amazonaws.com/"+file}});
const field={type:"files",files:[hosted("chosen.png")]};
test("covers are per catalog entry, not one shared database image",()=>{
  assert.equal(coverSource({cover:hosted("page.png")},{"Cover Image":field},"The Book Vault").pathname,"/chosen.png");
  assert.equal(coverSource({cover:hosted("place.png")},{},"Places of the Bible").pathname,"/place.png");
  assert.equal(coverSource({cover:hosted("character.png")},{},"BIBLE PLAYER CARDS").pathname,"/character.png");
  assert.equal(coverSource({cover:hosted("private.png")},{"Cover Image":field},"Prayer Journal"),null);
});
test("a signed cover's changing query never appears in its public filename",()=>{
  const a="400f8320-16a2-829e-b2c7-01323147dbe9";
  assert.equal(coverName(a,coverSource({cover:hosted("page.png?a=1")},{},"The Book Vault")),coverName(a,coverSource({cover:hosted("page.png?a=2")},{},"The Book Vault")));
});
