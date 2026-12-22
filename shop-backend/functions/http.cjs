"use strict";
const {pipeline}=require("node:stream/promises");
const {ShopError}=require("./checkout.cjs");
const SITE="https://carlycalledbygrace.com";

function makeHandler(shop,{clock=Date.now,limit=45}={}){
  const counters=new Map();
  return async (req,res)=>{
    res.set("Cache-Control","private, no-store, max-age=0");
    res.set("X-Content-Type-Options","nosniff");
    res.set("Referrer-Policy","no-referrer");
    const origin=req.get("Origin");
    if(origin!==SITE)return res.status(403).json({error:"ORIGIN_NOT_ALLOWED"});
    res.set("Access-Control-Allow-Origin",SITE);
    res.set("Vary","Origin");
    res.set("Access-Control-Allow-Headers","Content-Type");
    res.set("Access-Control-Allow-Methods","POST, OPTIONS");
    const route=req.path.replace(/\/$/,"");
    if(!["/create","/capture","/recover","/download"].includes(route))return res.status(404).json({error:"NOT_FOUND"});
    if(req.method==="OPTIONS")return res.status(204).end();
    if(req.method!=="POST")return res.status(405).json({error:"METHOD_NOT_ALLOWED"});
    if(req.rawBody?.length>2048||Number(req.get("Content-Length"))>2048)
      return res.status(413).json({error:"INVALID_REQUEST"});
    const key=req.ip||"unknown";
    const minute=Math.floor(clock()/60000);
    const slot=counters.get(key);
    if(!slot||slot.minute!==minute){
      if(counters.size>=1024)for(const [k,v] of counters)if(v.minute!==minute)counters.delete(k);
      if(counters.size>=1024&&!counters.has(key))return res.status(429).json({error:"RETRY_LATER"});
      counters.set(key,{minute,count:1});
    }else if(++slot.count>limit)return res.status(429).json({error:"RETRY_LATER"});
    const body=req.body;
    if(!body||typeof body!=="object"||Array.isArray(body))return res.status(400).json({error:"INVALID_REQUEST"});
    try{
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
