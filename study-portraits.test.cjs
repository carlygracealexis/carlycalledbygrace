"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {sourceFor,nameFor}=require("./study-portraits.cjs");
const id="414f832016a2802ea858d5c6787c33e1";
const property=(type,url)=>({type:"files",files:[{type,[type]:{url}}]});
test("only downloads Notion-hosted profile files, never external attachments",()=>{
 assert.equal(sourceFor(property("external","https://prod-files-secure.s3.us-west-2.amazonaws.com/arc")),null);
 assert.equal(sourceFor(property("file","https://prod-files-secure.s3.us-west-2.amazonaws.com.example.net/arc")),null);
 assert.equal(sourceFor(property("file","http://prod-files-secure.s3.us-west-2.amazonaws.com/arc")),null);
 assert.equal(sourceFor(property("file","https://prod-files-secure.s3.us-west-2.amazonaws.com:8443/arc")),null);
 assert.ok(sourceFor(property("file","https://prod-files-secure.s3.us-west-2.amazonaws.com/arc")));
});
test("public filenames exclude the source and its changing signed parameters",()=>{
 const a=new URL("https://prod-files-secure.s3.us-west-2.amazonaws.com/arc/test.png?secret=one");
 const b=new URL("https://prod-files-secure.s3.us-west-2.amazonaws.com/arc/test.png?secret=two");
 assert.equal(nameFor(id,a),nameFor(id,b));
 assert.match(nameFor(id,a),/^[a-f0-9]{32}-[a-f0-9]{14}\.webp$/);
 b.pathname="/arc/replacement.png";
 assert.notEqual(nameFor(id,a),nameFor(id,b));
});
