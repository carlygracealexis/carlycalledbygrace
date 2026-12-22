# Production recovery and checkout — staged, OFF by default
The staged files are not deployed and do not touch the real site, main branch, planner, or Sandbox SDK. All live checkout functionality must pass the following separate gates:
1. Server runtime explicitly configured with both `liveSalesEnabled: true` and `launchApproved: true` only after Carly approves.
2. The browser's `const BUILD_APPROVED=false` in gothic-ipod-live.js changed to true only in the separately approved activation commit.
3. Every production checkout click and create call requires a fresh first-party /shopLive/config response {mode:"production", enabled:true, approved:true, clientId: <valid non-Sandbox ID>, currency:"USD"}. The server independently enforces the charge gate. No query flag enables production. Any shopTest query prevents the live adapter from mounting.
4. No live client-side capture. PayPal SDK uses server /create and /capture only; the client displays catalog price but never supplies an amount to the API. On errors retain one tab's pending attempt and verified order in sessionStorage, offer verification rather than creating a new order, and never store the receipt recovery capability or signed link there. Verified capture redirects via location.replace to a first-party recovery fragment; no private link added to PayPal checkout DOM.
5. Email link (shop-recover.html#ORDER.SECRET) uses same first-party page even in a clean browser. It removes the hash immediately, masks the code, only contacts /shopLive/download on an explicit buyer action, validates the signed URL before one temporary no-referrer download link, and requires a new checked URL each retry. It stores no recovery key or signed URL in local/session storage. It still works when the live sales kill switch is off, for already-paid verified customers. Existing Sandbox email link ?shopTest=1 remains on original Sandbox page/script, same test download and retry.
6. URL validation expects GCS SDK V4 direct path https://storage.googleapis.com/ccbg-digital-shop.firebasestorage.app/private-music/<SKU>/master.mp3 or collection.zip, plus the exact legacy Break the Jar.mp3 path for SKU 0001. It pins the SKU verified by backend, exact host and private directory, generation, five-minute expiry, V4 RSA signature shape, response attachment type, and current planned signer identity shop-live-runtime. Do not widen validation without a deliberate reviewed change if deploying a distinct signer. Crypto authenticity of signature is enforced by Storage, not client. Test the actual resulting signed URL before activation.

## Apply only to the isolated release branch once ready
- Add new root files ccbg-live-api.js, gothic-ipod-live.js and shop-recover-live.js, plus staged shop-recover.html and shop-recover.js. Their CSP already permits the same exact Cloud Functions origins, no external script in recovery. Do not change any Sandbox checkout JS, track metadata, existing music files or planner.
- Add the two deferred scripts (ccbg-live-api.js then gothic-ipod-live.js) after gothic-ipod-sandbox.js and before gothic-ipod.js in index.html. Version cache bust names as unique release. Never directly include a live PayPal SDK URL in markup.
- In gothic-ipod.js replace the current checkout mount:
```js
 const live = window.CCBG_IPOD_LIVE?.(root);
 const checkout = live ? null : window.CCBG_IPOD_SANDBOX?.(root);
```
In reflect(), before checkout selection:
```js
 live?.select(track);
 const testing = checkout?.select(track) ?? false;
 buy.hidden = !!live || testing;
 const url = live || testing ? "" : payment(track && track.PAYPAL_URL);
```
Leave the direct payment helper Sandbox-host-only; never allow raw hosted button URLs in production. The approved-build normal page uses the gated live UI (instead of Sandbox checkout), and all test query modes use the existing Sandbox adapter. In the staged false build, live returns null before any DOM/network and the original Sandbox behavior remains exactly as before. Change no track sorting/preview controls.
- In gothic-ipod.css extend only three existing selectors #ipod-test-checkout, #ipod-test-checkout h3 and #ipod-test-checkout p to apply also to #ipod-live-checkout. Ensure no horizontal overflow; the live section's buttons use the existing ipod-buy class. Add width wrapping for the status, then check desktop and phone layouts. Don't redesign other website areas.
- Backend: take new production files, including /config and SKU-bearing signed download response, from draft. Keep exact separate live endpoint name shopLive as client expects, export only after disabled deployment approved. Keep /config off with no client ID until approved, even if accidentally requested publicly. Checkout calls use strict CORS same production domain. Separate webhook route still must pass live signature verification.
- Existing production email code builds the correct bare recovery fragment link. It needs NO code edit to target the staged recovery page.
- Test before any activation: disabled build no SDK/create even if server erroneously enabled; build enabled mock server disabled; test-only products blocked; all existing Sandbox paths untouched; clean browser valid email recovery including ZIP; actual live-size synthetic signed file transfers and expiration; faulted signer, stale expired URL, wrong host/asset/signer, forged webhook, declined/refunded/disputed states. Do not use real live PayPal order to exercise tests without later explicit authorization.
- Known pre-release UX limitation: a canceled/failed transaction may retain the same tab's pending attempt, which prevents a second accidental order while status is uncertain. Same-SKU retry uses same order; on definite failure a reviewed status/abandon flow is desirable. The user can still use verified email recovery. Test exact checkout cancellation and resume with sandbox parity before activation.

## Verification
`node --test browser-production.test.cjs`: 7 mocked browser integration/security tests. Tests strict signed path/issuer/expiry, no live SDK in default/Sandbox visit, server off at start or after SDK load, idempotent create and server capture, no live amount supplied by browser. No external requests.
`python test-live-recovery-browser.py`: real Chromium desktop process at 390px phone viewport; mocked API and GCS only. Verified clean email fragment with no local/session state, no unsolicited download, bad host blocked, synthetic MP3 fetched and repeated, signed URL and secret not persisted, no referrer or overflow, prior Sandbox recovery link still downloaded synthetic WAV with no production API requests. No real master, live orders or actual production credentials.
