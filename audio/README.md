# Homepage music previews

Only upload **short preview clips** here. The browser can save any audio served from GitHub Pages even though the player has no download control. Keep paid full-length files off this public repository/site and deliver them separately.

- `audio/sample-01.mp3`: I Broke the Cycle
- `audio/sample-02.mp3`: In the Void
- `audio/sample-03.mp3`: No Other Name

Replace those files with your own preview cuts, or add `audio/sample-04.mp3` and copy a row in `gothic-ipod-tracks.js`. Use matching lowercase names.

For a per-track Buy / Download link, fill in that track's `PAYPAL_URL` in `gothic-ipod-tracks.js`. For a hosted **PayPal Business** button, paste PayPal's generated HTML/script into the `paypal-button-slot` div in `index.html`. That embed is a separate fixed button for the PayPal product you configured; selecting a different song only changes the per-track link. If PayPal separates its SDK snippet and button snippet, put the SDK in the head once and the button snippet in the slot per PayPal's instructions. Never paste a PayPal client secret or API credentials into GitHub. Test in PayPal Sandbox before using a live link. Checkout does not itself grant access to an audio file on this site.


The Break the Jar preview is `audio/break-the-jar-preview.mp3`. The public player currently uses a separate PayPal Sandbox SDK checkout for SKU CCBG-MUS-0001. This uses a public Sandbox client ID, test money, and no digital delivery. Per-track links are limited to Sandbox hosts. The separate hosted-button slot is retained for future integration but empty. Do not enable live payments without server-side verification, private delivery, and launch approval.
