"use strict";
const {readFileSync,writeFileSync,statSync}=require("node:fs");
const {resolve}=require("node:path");

function publicProducts(catalog){
 const previews=new Set();
 return Object.entries(catalog).map(([sku,{title,artist,priceCents,currency,preview}])=>{
  if(!/^CCBG-MUS-[0-9]{4}$/.test(sku)||!title?.trim()||!artist?.trim()||
    !Number.isSafeInteger(priceCents)||priceCents<1||currency!=="USD"||
    !/^\.\/audio\/[a-z0-9-]+-preview(?:-[0-9]+)?\.mp3$/.test(preview)||previews.has(preview))
   throw Error("Invalid or duplicate product metadata for "+sku);
  previews.add(preview);
  return {sku,title,artist,priceCents,currency,preview};
 });
}
function script(catalog){return "// Generated from shop-backend/functions/products.json. Do not edit.\nwindow.CCBG_SHOP_PRODUCTS = "+JSON.stringify(publicProducts(catalog),null,2)+";\n";}
if(require.main===module){
 const catalog=require("./products.json");
 const output=resolve(__dirname,"../../gothic-ipod-products.js");
 for(const {preview} of publicProducts(catalog)){
  const file=statSync(resolve(__dirname,"../..",preview));
  if(!file.isFile()||file.size<1)throw Error("Missing preview "+preview);
 }
 const expected=script(catalog);
 if(process.argv.includes("--check")){
  if(readFileSync(output,"utf8")!==expected)throw Error("Run node shop-backend/functions/public-catalog.cjs to refresh the player catalog.");
 }else writeFileSync(output,expected);
}
module.exports={publicProducts,script};
