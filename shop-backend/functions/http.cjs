"use strict";
const {pipeline}=require("node:stream/promises");
const {ShopError}=require("./checkout.cjs");
const SITE="https://carlycalledbygrace.com";

function makeHandler(shop,{clock=Date.now,limit=45,webhook}={}){
  const counters=new Map();
  return async (req,res)=>{
    res.set("Cache-Control","private, no-store, max-age=0");
    res.set("X-Content-Type-Options","nosniff");
    res.set("Referrer-Policy","no-referrer");
    const route=req.path.replace(/\/$/,"");
    const isWebhook=route==="/webhook";
    if(isWebhook){
      if(typeof webhook!=="function")return res.status(503).json({error:"WEBHOOK_TEST_DISABLED"});
    }else{
      const origin=req.get("Origin");
      if(origin!==SITE)return res.status(403).json({error:"ORIGIN_NOT_ALLOWED"});
      res.set("Access-Control-Allow-Origin",SITE);
      res.set("Vary","Origin");
      res.set("Access-Control-Allow-Headers","Content-Type");
      res.set("Access-Control-Allow-Methods","POST, OPTIONS");
      if(!["/create","/capture","/recover","/download","/parity-status"].includes(route))return res.status(404).json({error:"NOT_FOUND"});
      if(req.method==="OPTIONS")return res.status(204).end();
    }
    if(req.method!=="POST")return res.status(405).json({error:"METHOD_NOT_ALLOWED"});
    const max=isWebhook?262144:2048;
    if(req.rawBody?.length>max||Number(req.get("Content-Length"))>max)return res.status(413).json({error:"INVALID_REQUEST"});
    const key=(isWebhook?"webhook:":"browser:")+(req.ip||"unknown");
    const minute=Math.floor(clock()/60000);
    const slot=counters.get(key);
    if(!slot||slot.minute!==minute){
      if(counters.size>=1024)for(const [k,v] of counters)if(v.minute!==minute)counters.delete(k);
      if(counters.size>=1024&&!counters.has(key))return res.status(429).json({error:"RETRY_LATER"});
      counters.set(key,{minute,count:1});
    }else if(++slot.count>limit)return res.status(429).json({error:"RETRY_LATER"});
    let body=req.body,raw;
    if(isWebhook){
      if(!Buffer.isBuffer(req.rawBody)||req.rawBody.length===0)return res.status(400).json({error:"WEBHOOK_RAW_BODY_REQUIRED"});
      try{raw=new TextDecoder("utf-8",{fatal:true}).decode(req.rawBody);body=JSON.parse(raw)}catch{return res.status(400).json({error:"INVALID_REQUEST"})}
    }
    if(!body||typeof body!=="object"||Array.isArray(body))return res.status(400).json({error:"INVALID_REQUEST"});
    try{
      if(isWebhook)return res.json(await webhook(req.headers||{},body,raw));
      if(route==="/parity-status")return res.json(await shop.parityStatus(body));
      if(route==="/create")return res.json(await shop.create(body));
      if(route==="/capture")return res.json(await shop.capture(body));
      if(route==="/recover")return res.json(await shop.recover(body));
      const d=await shop.download(body);
      res.set("Content-Type",d.contentType==="application/zip"?"application/zip":"audio/wav");
      res.set("Content-Disposition",'attachment; filename="'+d.name+'"');
      res.set("Content-Length",String(d.size));
      await pipeline(d.stream,res);
    }catch(e){
      if(res.headersSent||res.destroyed)return;
      res.removeHeader("Content-Disposition");
      res.removeHeader("Content-Length");
      res.removeHeader("Content-Type");
      if(e instanceof ShopError)return res.status(e.status).json({error:e.code});
      // Do not log claims, file paths, PayPal payloads, or credentials.
      console.warn("Sandbox checkout operation failed.",route);
      return res.status(503).json({error:"TEMPORARILY_UNAVAILABLE"});
    }
  };
}
module.exports={makeHandler,SITE};
