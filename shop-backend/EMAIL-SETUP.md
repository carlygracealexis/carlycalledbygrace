# CCBG purchase confirmation mail

The component is staging-only until the owner authorizes sender setup; it performs no external send when `enabled` is false. This package does not create a Resend account, update DNS, bind secrets, send any email, add an infrastructure bill, or deploy anything.

## Why use the API

- [Resend current pricing](https://resend.com/pricing): free tier currently includes 3,000 transactional emails/month, capped at 100/day. No payment plan or overage should be enabled without Carly's prior approval; this does not guarantee the existing Firebase bill is zero. Check usage when approaching limits.
- [Resend API](https://resend.com/features/email-api): one HTTPS request from the existing Firebase function, no new database, SMTP server, extension runtime, or dependency. Its idempotency key is honored for 24 hours.
- [Firebase Trigger Email](https://firebase.google.com/docs/extensions/official/firestore-send-email) would need both Cloud Firestore and a separately configured SMTP service; unnecessary when checkout already has a server function and private state.
- [PayPal Orders API](https://developer.paypal.com/api/orders/v2) provides a payer address in supported responses, but that field is optional. The PayPal receipt by itself does not have this site's privately minted recovery link. A Gmail/Outlook chat connector is not an unattended transactional runtime; do not use personal mailbox credentials or a Dot send tool for orders.

## Account authorization required once

1. Create or use an authorized Resend free account. Use a separate outbound sending subdomain, e.g. `mail.carlycalledbygrace.com`; do not change the apex site's DNS or existing mailbox records. Install only Resend's verified sender DKIM/SPF/return-path records for that subdomain, and confirm the resulting records. Disable open and click tracking so recovery URLs are not rewritten or tracked.
2. Generate a [send-only API key scoped to that domain](https://resend.com/docs/dashboard/api-keys/permissions) and enter it directly into Firebase [Secret Manager](https://firebase.google.com/docs/functions/config-env) as `CCBG_RESEND_API_KEY`. Never paste it in chat, code, workflow logs, or public Pages. Bind it only to an explicitly enabled receipt sender. Keep Sandbox and production sending configuration separated. You can use `delivered@resend.dev` for provider-only signal, but verifying the actual email and link requires an explicitly approved, controlled test inbox.
3. Choose an authorized test inbox and verify the exact email and recovery behavior on desktop/mobile before arming normal receipts. No genuine payment and no real track should be sent on Sandbox. No emails to arbitrary addresses in Sandbox.

## Integration in the existing server

Copy `confirmation-email.cjs` into `shop-backend/functions/` and `confirmation-email.test.cjs` into the tests folder (adjust require path there). Instantiate it with `state`, the correct environment's official PayPal client, the backend's strict `verifyCapture(order,saved)`, explicit sender mode/config and credential. Call after the verified payment has been durably committed, not before. Pass only the server-fetched saved order, stored paid receipt, and matching private customer recovery secret (verify the saved hash; module checks it again). Do not use a browser-supplied destination or public endpoint that can send arbitrary emails.

```js
const {makeConfirmation}=require("./confirmation-email.cjs");
const confirm=makeConfirmation({
  mode:"sandbox",enabled:false,state,paypal,verifyCapture,
  fromEmail:configuredSenderEmail,sandboxTo:approvedTestInbox,
  apiKey:secretParam.value()
});
const confirmation=await confirm({saved,paid,recoverySecret});
```

Never call `secretParam.value()` or bind a missing secret in the disabled deployment variant. Receipt deliverability is independent of payment/download success. Treat `sent` as accepted by the mail provider, **not** proof the user received it. `retry` is retryable at the next authorized capture confirmation/recovery interaction; store no email secrets in UI status/logs. `no-address` means no trustworthy PayPal response address was available, so rely on the recovery instructions on screen. There is no independent scheduled retry in this component. Do not claim one exists. If unattended retries across failures are a launch requirement, use a server-minted separate recovery code reproducible with a dedicated Secret Manager key or encrypt an email outbox with existing approved infrastructure. Schedule a bounded authenticated worker only after checking marginal cost and getting any required authorization. Checkout and saved recovery should work even during a mail outage.

The retry record contains a message fingerprint and a provider receipt ID, never recipient address or raw recovery code. It stops at 23 hours to avoid provider-key expiration causing duplicates. Repeated or racing eligible handler calls use one transaction-derived key. Any mismatch in recipient, template, or recovery credential fails closed against the original intent. This integration requires the private state adapter to keep email-intent and email-sent records for at least the 23-hour retry period, preferably the life of an order subject to data-retention policy. Production merchant/order/amount/refund verification belongs in the strict existing checkout verification and must not be relaxed here. Do not claim mailbox ownership was independently verified; recipient derives only from the PayPal response for the validated capture.

The recovery link puts private material after `#` so it is not sent in HTTP requests or referrers as query data. Read and remove the fragment promptly in an isolated same-origin recovery page without third-party scripts/analytics. Require an explicit click to mint a new grant so link scanners don't act on GET. Never include a long-lived Storage link, digital master, account data, or PayPal checkout credential in the email. Test a reloaded/new browser from the message and confirm a known captured order issues a fresh short-lived grant, while unpaid, refunded, and unrecognized items are denied.

```sh
node --test confirmation-email.test.cjs
```
