(() => {
 "use strict";
 const first = (window.CCBG_SHOP_PRODUCTS || []).find(product => product.sku === "CCBG-MUS-0001");
 if (!first) return;
 const PRODUCT = Object.freeze({...first, amount:(first.priceCents/100).toFixed(2)});
 // PayPal Sandbox public client ID. Never place an API secret here.
 const CLIENT_ID = "AXpnOuIWPj18v3zR7M4Iiz8Ua7QdKpHBKW7gAw_IVUXJ3SsQYKNv87_jRYjMSZ1fRFt08YT4l83gmval";
 const SDK = "https://www.sandbox.paypal.com/sdk/js";
 let sdkPromise;
 function loadSDK() {
  if (sdkPromise) return sdkPromise;
  sdkPromise = new Promise((resolve, reject) => {
   const url = new URL(SDK);
   url.search = new URLSearchParams({
    "client-id": CLIENT_ID, currency: PRODUCT.currency, intent: "capture", components: "buttons", commit: "true"
   });
   const script = document.createElement("script");
   script.src = url.href;
   script.dataset.namespace = "ccbgPayPalSandbox";
   script.async = true;
   const cleanup = () => { clearTimeout(timer); script.onload = script.onerror = null; };
   const fail = () => { cleanup(); script.remove(); reject(new Error("Sandbox SDK unavailable")); };
   const timer = setTimeout(fail, 12000);
   script.onload = () => {
    const sdk = window.ccbgPayPalSandbox;
    if (typeof sdk?.Buttons === "function") { cleanup(); resolve(sdk); }
    else fail();
   };
   script.onerror = fail;
   document.head.append(script);
  }).catch(error => { sdkPromise = null; throw error; });
  return sdkPromise;
 }
 const money = () => ({currency_code: PRODUCT.currency, value: PRODUCT.amount});
 function orderPayload() {
  return {
   application_context: {shipping_preference: "NO_SHIPPING"},
   purchase_units: [{
    reference_id: PRODUCT.sku,
    description: PRODUCT.title + " by " + PRODUCT.artist + " (Sandbox test)",
    amount: {...money(), breakdown: {item_total: money()}},
    items: [{name: PRODUCT.title, description: PRODUCT.artist, sku: PRODUCT.sku, unit_amount: money(), quantity: "1", category: "DIGITAL_GOODS"}]
   }]
  };
 }
 window.CCBG_IPOD_SANDBOX = root => {
  const get = id => root.querySelector("#" + id);
  const open = get("ipod-buy-test"), panel = get("ipod-test-checkout"), mount = get("paypal-sandbox-buttons");
  const status = get("paypal-sandbox-status"), close = get("paypal-sandbox-close");
  if (!open || !panel || !mount || !status || !close) return null;
  const delivery=window.CCBG_MUSIC_DELIVERY?.(root,status);
  let selected;
  let available = false, rendered = false, busy = false;
  function dismiss(restoreFocus) {
   panel.hidden = true;
   open.setAttribute("aria-expanded", "false");
   if (restoreFocus && !open.hidden) open.focus();
  }
  close.addEventListener("click", () => dismiss(true));
  open.addEventListener("click", async () => {
   if (!available) return;
   if (!panel.hidden) { dismiss(false); return; }
   panel.hidden = false;
   open.setAttribute("aria-expanded", "true");
   if (rendered || busy) return;
   busy = true;
   status.textContent = "Loading PayPal Sandbox…";
   try {
    const sdk = await loadSDK();
    const buttons = sdk.Buttons({
     fundingSource: sdk.FUNDING.PAYPAL,
     style: {layout: "vertical", color: "silver", shape: "rect", label: "paypal"},
     createOrder: (_data, actions) => {
      if (!available) return Promise.reject(new Error("Select Break the Jar to begin checkout"));
      return delivery ? delivery.create(selected.sku) : actions.order.create(orderPayload());
     },
     onApprove: async (data, actions) => {
      if(delivery) return delivery.approve(data);
      status.textContent = "Completing Sandbox payment…";
      try {
       const order = await actions.order.capture();
       const settled = order?.status === "COMPLETED" && order.purchase_units?.some(unit =>
        unit.reference_id === PRODUCT.sku && unit.payments?.captures?.some(c =>
         c.status === "COMPLETED" && c.amount?.currency_code === PRODUCT.currency && c.amount.value === PRODUCT.amount));
       status.textContent = settled
        ? "Sandbox payment complete. No real charge or download."
        : "Sandbox did not return a completed test payment. Check the Sandbox dashboard.";
      } catch {
       status.textContent = "The Sandbox payment could not be confirmed. Check your Sandbox dashboard before retrying.";
      }
     },
     onCancel: () => { status.textContent = "Sandbox checkout canceled. Nothing was charged."; },
     onError: () => { status.textContent = "Sandbox checkout couldn’t finish. Use your Sandbox Personal test account and try again."; }
    });
    if (!buttons.isEligible()) throw new Error("PayPal Sandbox is not eligible");
    await buttons.render(mount);
    rendered = true;
    status.textContent = "Use your Sandbox Personal account in the PayPal window.";
   } catch {
    mount.replaceChildren();
    status.textContent = "PayPal Sandbox couldn’t load. Close Checkout, then select Buy to retry.";
   } finally { busy = false; }
  });
  return {
   select(track) {
    selected=track;
    available=delivery ? /^CCBG-MUS-[0-9]{4}$/.test(track?.sku||"") && Number.isSafeInteger(track?.priceCents) && track.priceCents>0 : track?.sku===PRODUCT.sku;
    if(delivery&&available){
      const price=new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"}).format(track.priceCents/100);
      open.textContent="Buy · "+price+" (Test)";
      root.querySelector("#ipod-test-product").textContent=track.title+" · "+price+" USD";
      root.querySelector("#ipod-test-instructions").textContent="Simulated payment only. Use your PayPal Sandbox Personal account. Only a test file is delivered.";
    }
    open.hidden = !available;
    if (!available) dismiss(false);
    return available;
   }
  };
 };
})();
