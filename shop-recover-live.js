(() => {
 "use strict";
 // No query flag can turn a test receipt into a production receipt.
 if(new URLSearchParams(location.search).has("shopTest"))return;
 const api=window.CCBG_LIVE_API;
 if(!api)return;
 const id=s=>document.getElementById(s),form=id("recover"),code=id("code"),status=id("status"),
  btn=form.querySelector("button"),retry=id("download"),receipt=id("receipt"),backup=id("backup");
 id("return-player").href="./#/home/music";
 id("mode-note").textContent="Secure purchase recovery";
 id("instructions").textContent="Use the private link from your receipt email or enter your recovery code. Get a fresh secure download any time without paying again.";
 btn.textContent="Download My Purchase";retry.textContent="Get a new download";id("save-file").hidden=true;
 id("saved").hidden=true;
 let active=null,busy=false;
 // URL fragments are never sent to servers. Remove it before any network operation.
 const fragment=location.hash.slice(1);
 if(fragment)history.replaceState(null,"",location.pathname+location.search);
 if(fragment){
  if(api.RECEIPT.test(fragment)){code.value=fragment;status.textContent="Your receipt is ready. Choose Download My Purchase."}
  else status.textContent="That private receipt link is invalid.";
 }
 function saveReceipt(value){
  const [,orderId,secret]=api.RECEIPT.exec(value);
  receipt.value=api.receiptLink(orderId,secret);backup.hidden=false;
 }
 async function deliver(value){
  if(busy)return;
  const match=api.RECEIPT.exec(value);
  if(!match){status.textContent="Enter a valid private receipt code.";return}
  busy=true;btn.disabled=true;retry.disabled=true;retry.hidden=true;backup.hidden=true;receipt.value="";
  active=null;status.textContent="Verifying your original purchase…";
  try{
   const [,orderId,recoverySecret]=match;
   const result=await api.post("/download",{orderId,recoverySecret});
   const verified=api.signedDownload(result);
   // One-time DOM anchor for a buyer-requested download. No URL in history,
   // logs, local storage or persistent DOM. Content-Disposition is signed.
   if(verified.expiresAt<=Date.now())throw Error("Download expired");
   const a=document.createElement("a");
   a.href=verified.url;a.rel="noreferrer noopener";a.referrerPolicy="no-referrer";a.hidden=true;
   document.body.append(a);a.click();a.remove();
   active=value;saveReceipt(value);retry.hidden=false;
   status.textContent="Purchase verified. Your download has been requested and this link has a five-minute window. Get a new download any time without another payment.";
  }catch{
   status.textContent="Could not release your file. Check the private receipt or retry in a moment. No new payment was made.";
  }finally{busy=false;btn.disabled=false;retry.disabled=false}
 }
 form.addEventListener("submit",e=>{e.preventDefault();deliver(code.value.trim())});
 retry.addEventListener("click",()=>{if(active)deliver(active)});
 id("copy").addEventListener("click",async()=>{
  try{await navigator.clipboard.writeText(receipt.value);status.textContent="Private receipt link copied."}catch{receipt.select();status.textContent="Copy the selected private link."}
 });
})();
