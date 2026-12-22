# Shop launch checklist
**Live checkout disabled.** No live order, SDK, payment link, function, or credentials are enabled by this staging branch. The public music player and planner stay unchanged.

## Current Sandbox
- First purchase: actual $1.99 Sandbox buyer approved, test WAV downloaded, immediate retry passed, browser expired after 15 min. Private real master denied anonymous requests.
- Next deploy: existing shopSandbox runtime only, with private recovery grants. A separate recovery credential is retained independently of a temporary download claim. A successful renewal verifies the original order, payment amount, merchant and current capture status, then creates a fresh 15-minute grant. Unpaid/refunded/mismatched orders are rejected. No new payment.
- Second SKU: Devil Knows Scripture, illustrative $3.49 Sandbox only. Same private synthetic fixture, no new PayPal button/app or storage permissions.
- Confirm successful second transaction, file, saved receipt across tab closure/reload and on a new browser, new expiry; test denial via expired actual server grant, refund/incorrect-order/replay tests. Use no real songs.
- Receipt email sender staged disabled. See EMAIL-SETUP.md. Sender domain and scoped provider key require owner authorization. Run controlled Sandbox delivery after configuration; verify inbox and link, not just API acceptance. No paid plan without approval.

## Production (separate, final approval required)
- Independently sourced live PayPal merchant ID (not learned from the tested order), separate live SDK Client ID and Secret Manager secret; pin all three, validate OAuth without creating or charging an order. Shop Live endpoint must remain absent/disabled until approval. Production preflight rejects sandbox project/state/credential configuration and cannot activate sales.
- Separate least-privilege live runtime/signer; restrict state to shop-state/live and file access to approved private SKU paths, never grant access to planner or sandbox state. No service-account keys. Keep public-access prevention and deny-all client storage rules.
- Require server-verified immutable SKU, currency, exact amount, merchant, order, and completed capture. Revalidate current capture before renewing access; refunded, partially refunded, reversed, disputed, or unverifiable entitlement must fail closed. Implement verified refund/reversal/dispute webhook and idempotency before launch.
- Deliver large MP3/ZIP files by generation-pinned short-lived signed Storage GET (5 min), not Gen2 function streaming (10 MB cap). No URLs in mail, logs, public JSON or GitHub; link generated only after entitled request. Storage links are bearer credentials until expiry.
- Test exact private object generation/checksum, collection archive contains only intended songs, direct anonymous access denied, no public token, desktop/mobile successful full-size synthetic file, retry/expiry, receipt retry and recovery on a clean browser, and refund denial. Review billing/egress and provider limits; authorise new recurring/incremental costs before enabling.
- Final activation requires Carly's explicit approval and agreed real controlled purchase; verify provider dashboard, delivery and receipt. Have a kill switch ready. No live payment attempted in preflight.
