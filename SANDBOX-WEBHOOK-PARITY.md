# Genuine Sandbox webhook receipt parity — staged only
No live API, real payment, master file, new subscription, Secret Manager version, dedicated function, scheduler or unrelated website change. Staging directory independent of production OFF draft. No actual deployment or webhook call made by draft agent.

## Integration
Use existing Sandbox deployment branch (retaining original firebase.shop.json, functions/package.json and lock, delivery catalog and existing assets). Copy only these changed files from sandbox-webhook-parity into a reviewed test branch:
- shop-backend/functions/{checkout.cjs,paypal.cjs,http.cjs,index.cjs,sandbox-webhook.cjs,register-sandbox-webhook.cjs}
- shop-backend/functions/test/sandbox-webhook-parity.test.cjs
- shop-backend/setup-sandbox-webhook-parity.sh
Confirm unchanged products.json matching deployed collection checkout catalog. No production branch changes. Test node --test shop-backend/functions/test/*.test.cjs (59 baseline+parity tests).
Publish only standalone shop-webhook-test.html and shop-webhook-test.js to existing GitHub Pages main branch if owner authorizes this isolated test. No links from index, no music player/normal playlist/planner changes. It uses existing PayPal Sandbox ID and function only. No live SDK. Page requires private one-time setup ticket.

## One operator command after reviewed branch and page available
Existing Sandbox function already has PAYPAL_SANDBOX_CLIENT_SECRET, fixed approved CCBG_SANDBOX_RECEIPT_TO and CCBG_RESEND_API_KEY bound/configured. No new user data or secret inputs. Run authorized Cloud Shell from reviewed checkout:

    CCBG_ACK_EXISTING_BLAZE_COSTS=YES bash shop-backend/setup-sandbox-webhook-parity.sh

Notify user first that one existing-function deployment can consume normal metered build/Artifact Registry usage; no extra subscription or secret version. Script checks exact project/runtime, existing authorized test inbox, registers or reuses exact Sandbox PayPal webhook URL https://us-central1-ccbg-digital-shop.cloudfunctions.net/shopSandbox/webhook subscribed to PAYMENT.CAPTURE.COMPLETED. Existing same URL verified and reused; duplicates/malformed subscription fail; no other webhook changed. Registration uses existing Sandbox secret piped from Secret Manager, does not list transactions or create/capture order. Then deploy SAME existing shopSandbox in original digital-shop codebase once, with existing fixed inbox and hashed one-use ticket. No production endpoint or real song access.
Script confirms unsigned webhook rejection and prints one PRIVATE test link to Carly's terminal only. Random one-use Sandbox capability, not API secret. Do not paste into shared chat or logs. Never enters Git.

## Carly's only test action
1. Open private link directly from Cloud Shell; use same prior Sandbox Personal account, approve simulated $1.99 Break the Jar test. Dedicated page retains a single attempt. Buyer approval mandatory; no automatic capture by webhook.
2. After "Simulated payment verified", wait for genuine completed-capture webhook email or check Gmail. Page polls private proof and says PASS only when verified signature, strict completed capture and server-accepted receipt marker all exist. Browser capture deliberately does NOT send mail, reveal derived key, or link to download. It can close safely after simulated capture; durable state lets webhook handle receipt. Transient email failure returns 503 for PayPal retry, provider idempotency retained.
3. Open ordinary Sandbox email Download My Purchase in a different/new browser if possible. It should recover paid simulated order and download synthetic WAV, no new payment. User confirms actual inbox and download. If needed Sandbox app Webhooks Events dashboard can resend the actual genuine completed capture event for this SAME test. Do not use simulator (postback verification doesn't accept it), do not create another payment or fake signature. Replaying same verified event won't send duplicate receipt.
4. If page never reports proof, check Sandbox webhook delivery status for test event only; verify 2xx on exact URL. If signature/capture fields mismatch or delivery fails, stop instead of assuming test passed. No real payments.

## Security and lifecycle
Normal checkout paths unchanged unless explicit receiptMode=webhook-parity with valid one-use ticket. Existing client-secret-hash recovery orders retain claims/receipt behavior. Test mode only accepts SKU CCBG-MUS-0001; derives recovery token from domain-separated HKDF/HMAC key based on EXISTING Sandbox PayPal secret (no added Secret Manager version). Never derives from live credential. Key not written to state; hash only. Production uses dedicated versioned key. Sandbox credential rotation before test email arrives breaks new derivation; requires new test. Already-received recovery links still validate stored hash.
Webhook verifies exact raw JSON via PayPal Sandbox signature endpoint using registered ID and accepted Sandbox cert host. No unchecked external cert URL fetched. Only genuine PAYMENT.CAPTURE.COMPLETED with exact saved order/capture, status, final flag, amount, currency, merchant (checked again directly via Sandbox Orders/Captures GET) can write proof or send parity email. Older Sandbox orders ignored. CHECKOUT.ORDER.APPROVED never captured by webhook. Any mismatches fail closed.
Existing Sandbox fixture permissions unchanged, fixed authorized inbox only. Durable idempotent receipt intent/sent records and proof stop duplicates. One-use ticket stored by hash, raw token remains operator terminal/tab only.
When test succeeds, retain proof for launch review; don't activate live sales. Ticket consumed; if desired later turn CCBG_SANDBOX_WEBHOOK_PARITY_ENABLED false and remove isolated page in a separate reviewed deployment. Do not delete paid state, claims or existing webhook settings without approval. Existing 23h email retry limitation applies. Actual webhook delivery, signature, payload and inbox/download unverified until operator test. Local mocks cannot prove provider delivery.

Official references: https://developer.paypal.com/api/rest/webhooks/rest/ ; https://developer.paypal.com/api/webhooks/v1 .
