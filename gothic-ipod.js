(() => {
 "use strict";
 const root = document.getElementById("music-player");
 if (!root) return;
 const find = selector => root.querySelector(selector);
 const list = find("#ipod-list"), name = find("#ipod-track"), status = find("#ipod-status");
 const seek = find("#ipod-seek"), elapsed = find("#ipod-elapsed"), length = find("#ipod-duration");
 const buy = find("#ipod-buy"), play = find(".ipod-play"), menu = find(".ipod-menu");
 const checkout = window.CCBG_IPOD_SANDBOX?.(root);
 const audio = new Audio();
 audio.preload = "metadata";
 audio.setAttribute("controlsList", "nodownload");
 audio.disableRemotePlayback = true;
 const tracks = (window.CCBG_IPOD_TRACKS || []).filter(track =>
  track && typeof track.title === "string" && /^\.\/audio\/[a-z0-9][a-z0-9_.-]*\.mp3$/i.test(track.preview)
 );
 let selected = 0, current = -1, request = 0, dragging = false;
 const format = seconds => {
  const whole = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0;
  return Math.floor(whole / 60) + ":" + String(whole % 60).padStart(2, "0");
 };
 function payment(value) {
  try {
   const url = new URL(value);
   const host = url.hostname.toLowerCase();
   // While live payments are disabled, direct payment links must also be Sandbox-only.
   return url.protocol === "https:" && !url.username && !url.password && !url.port &&
    (host === "sandbox.paypal.com" || host === "www.sandbox.paypal.com") ? url.href : "";
  } catch { return ""; }
 }
 function refreshTime() {
  const duration = audio.duration;
  const ready = Number.isFinite(duration) && duration > 0;
  elapsed.textContent = format(audio.currentTime);
  length.textContent = ready ? format(duration) : "–:–";
  seek.disabled = !ready;
  if (!dragging) seek.value = ready ? Math.round(audio.currentTime / duration * 1000) : 0;
  seek.setAttribute("aria-valuetext", format(audio.currentTime) + " of " + format(duration));
 }
 function reflect() {
  const track = tracks[selected];
  name.textContent = track ? track.title : "No Previews Yet";
  for (const [index, button] of [...list.querySelectorAll("button")].entries()) {
   if (index === selected) button.setAttribute("aria-current", "true");
   else button.removeAttribute("aria-current");
  }
  const testing = checkout?.select(track) ?? false;
  buy.hidden = testing;
  const url = testing ? "" : payment(track && track.PAYPAL_URL);
  if (url) {
   buy.href = url; buy.removeAttribute("aria-disabled");
   buy.setAttribute("aria-label", "Buy / Download " + track.title + " with PayPal (opens new tab)");
  } else {
   buy.removeAttribute("href"); buy.setAttribute("aria-disabled", "true");
   buy.setAttribute("aria-label", "Buy / Download (PayPal checkout not configured for this track)");
  }
  buy.tabIndex = url ? 0 : -1;
 }
 function markPlaying() {
  play.setAttribute("aria-label", audio.paused ? "Play preview" : "Pause preview");
 }
 function start() {
  const id = ++request;
  status.textContent = "Loading preview…";
  audio.play().catch(error => {
   if (id !== request || error.name === "AbortError") return;
   status.textContent = error.name === "NotAllowedError" ? "Press Play to start the preview." : "Preview unavailable. Try another track.";
   markPlaying();
  });
 }
 function choose(index, autoplay) {
  if (!tracks.length) return;
  ++request;
  const next = (index + tracks.length) % tracks.length;
  selected = next;
  if (current !== next) {
   audio.pause();
   current = next; dragging = false;
   audio.src = tracks[next].preview;
   elapsed.textContent = "0:00"; length.textContent = "–:–";
   seek.value = 0; seek.disabled = true;
  }
  reflect();
  if (autoplay) start();
  else status.textContent = "Ready to preview.";
 }
 tracks.forEach((track, index) => {
  const row = document.createElement("li"), button = document.createElement("button");
  button.type = "button";
  button.textContent = String(index + 1).padStart(2, "0") + "  " + track.title;
  button.addEventListener("click", () => choose(index, true));
  row.append(button); list.append(row);
 });
 play.addEventListener("click", () => {
  if (!tracks.length) return;
  if (!audio.paused) { ++request; audio.pause(); status.textContent = "Paused."; }
  else choose(selected, true);
 });
 find(".ipod-prev").addEventListener("click", () => choose(selected - 1, !audio.paused));
 find(".ipod-next").addEventListener("click", () => choose(selected + 1, !audio.paused));
 find(".ipod-select").addEventListener("click", () => choose(selected, true));
 menu.addEventListener("click", () => {
  list.hidden = !list.hidden; menu.setAttribute("aria-expanded", String(!list.hidden));
 });
 seek.addEventListener("input", () => {
  if (Number.isFinite(audio.duration) && audio.duration > 0) {
   dragging = true;
   audio.currentTime = Number(seek.value) * audio.duration / 1000;
   refreshTime();
   dragging = false;
  }
 });
 ["loadedmetadata", "durationchange", "timeupdate", "emptied"].forEach(event => audio.addEventListener(event, refreshTime));
 audio.addEventListener("playing", () => { markPlaying(); status.textContent = "Playing preview."; });
 audio.addEventListener("pause", markPlaying);
 audio.addEventListener("ended", () => { markPlaying(); refreshTime(); status.textContent = "Preview ended."; });
 audio.addEventListener("error", () => { status.textContent = "Preview unavailable. Try another track."; markPlaying(); });
 root.addEventListener("contextmenu", event => {
  if (event.target.closest(".ipod-lcd, .ipod-wheel")) event.preventDefault();
 });
 if (tracks.length) choose(0, false);
 else reflect();
 if (!tracks.length) {
  status.textContent = "Check back for new music.";
  root.querySelectorAll(".ipod-wheel button").forEach(button => { button.disabled = true; });
 }
})();
