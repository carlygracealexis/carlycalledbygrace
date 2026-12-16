# CCBG music previews

This public folder is for exported previews only. Keep the full tracks, uploaded source samples, and API secrets out of GitHub. The browser can save anything served by GitHub Pages, even without a Download button.

- Break the Jar: `break-the-jar-preview-60.mp3`
- I Broke the Cycle: `sample-01.mp3`
- In the Void: `sample-02.mp3`
- No Other Name: `sample-03.mp3`

- Devil Knows Scripture: `devil-knows-scripture-preview.mp3`
- Girl Who Kept Receipts: `girl-who-kept-receipts-preview.mp3`
- Hammer Falls: `hammer-falls-preview.mp3`
- He’ll Never Know: `hell-never-know-preview.mp3`
- Iron Sharpens Iron: `iron-sharpens-iron-preview.mp3`
- Jesus Found Me: `jesus-found-me-preview.mp3`
- Name Above Every Name: `name-above-every-name-preview.mp3`
- Scarlet Cord: `scarlet-cord-preview.mp3`

## Use your own samples

Send the sample in chat, with the track title and (if wanted) a start and end relative to that sample, for example: **Break the Jar, 0:35–1:25**. When no times are given, a longer sample uses its last 60 seconds. A sample already 60 seconds or shorter stays its full length; an MP3 is copied unchanged. Custom excerpts must be within the sample and at most 60 seconds. The original is never overwritten. Only the resulting preview is published. The player reads the actual file duration.

For local export, install FFmpeg and Python 3. Run this with an owner-supplied sample stored outside the repository and a new output name:

```sh
python scripts/export-music-preview.py "/path/outside/repo/my-sample.mp3" "audio/my-preview.mp3"
python scripts/export-music-preview.py "/path/outside/repo/my-sample.mp3" "audio/my-custom-preview.mp3" --start 0:35 --end 1:25
```

Point the track’s `preview` field in `gothic-ipod-tracks.js` to the exported MP3. Use a new public filename when changing an existing cut to avoid stale browser caches. Never add a public link to a full track.

The existing PayPal Sandbox checkout for Break the Jar uses test money only, with no download delivery. The separate hosted-button slot is reserved for future integration. Do not enable live payments without server-side verification, private delivery, and launch approval.
