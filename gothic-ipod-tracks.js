/* Upload short MP3 previews only. These paths are relative to index.html.
   Set PAYPAL_URL to your PayPal Business payment link for that track.
   Upload only the exported preview files. See audio/README.md for custom cuts. */
(() => {
const securePilot = new URLSearchParams(window.location?.search||"").get("shopTest")==="2";
const products = (window.CCBG_SHOP_PRODUCTS || []).filter(p=>!p.sandboxOnly || securePilot);

const previews = [
 {title:"Break the Jar", preview:"./audio/break-the-jar-preview-60.mp3", PAYPAL_URL:""},
 {title:"Devil Knows Scripture", preview:"./audio/devil-knows-scripture-preview.mp3", PAYPAL_URL:""},
 {title:"Girl Who Kept Receipts", preview:"./audio/girl-who-kept-receipts-preview.mp3", PAYPAL_URL:""},
 {title:"Hammer Falls", preview:"./audio/hammer-falls-preview.mp3", PAYPAL_URL:""},
 {title:"He’ll Never Know", preview:"./audio/hell-never-know-preview.mp3", PAYPAL_URL:""},
 {title:"Iron Sharpens Iron", preview:"./audio/iron-sharpens-iron-preview.mp3", PAYPAL_URL:""},
 {title:"Jesus Found Me", preview:"./audio/jesus-found-me-preview.mp3", PAYPAL_URL:""},
 {title:"Name Above Every Name", preview:"./audio/name-above-every-name-preview.mp3", PAYPAL_URL:""},
 {title:"Scarlet Cord", preview:"./audio/scarlet-cord-preview.mp3", PAYPAL_URL:""},
 {title:"I Broke the Cycle", preview:"./audio/sample-01.mp3", PAYPAL_URL:""},
 {title:"In the Void", preview:"./audio/sample-02.mp3", PAYPAL_URL:""},
 {title:"No Other Name", preview:"./audio/sample-03.mp3", PAYPAL_URL:""}
];
const byPreview = new Map(products.map(p => [p.preview, p]));
const listed = new Set(previews.map(p => p.preview));
window.CCBG_IPOD_TRACKS = previews.map(p => ({...p,...byPreview.get(p.preview)}))
 .concat(products.filter(p => !listed.has(p.preview)));
})();

