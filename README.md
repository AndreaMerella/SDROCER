# WAXTRACE

> Formerly SDROCER. The repo and site address keep the old name for now.

> Audio-scanning tool for a Web3 hybrid workstation.  
> Hold it up to a speaker. Tap **LISTEN**. The track hits the crate.

---

## What it does

WAXTRACE captures 5 seconds of microphone audio, encodes it as a standard WAV file, and sends it to the [Shazam API via RapidAPI](https://rapidapi.com/apidojo/api/shazam) for identification. Matched tracks are stored locally in a scrollable **Crate** so your session history persists across page loads.

Built as a vanilla HTML/JS/CSS Progressive Web App — zero build step, zero dependencies, installable on any mobile device.

---

## Stack

| Layer | Tech |
|---|---|
| UI | Vanilla HTML + CSS + Canvas (dark theme, gold accents, reactive visuals) |
| Audio capture | Web Audio API — `AudioContext` + `ScriptProcessorNode` |
| Audio format | 16-bit mono WAV (built in JS, no codec dependency) |
| Recognition | Shazam `songs/v2/detect` via RapidAPI, through a Cloudflare Worker proxy |
| Persistence | `localStorage` |
| PWA | `manifest.json` + `sw.js` (stale-while-revalidate shell, cached cover art, network-only API) |

---

## Audio pipeline

The old implementation used `MediaRecorder` with a hardcoded `audio/webm` MIME type.  
This fails on **iOS Safari** (which does not support WebM) and can produce corrupted base64 strings when the browser silently ignores the requested codec.

The current pipeline avoids `MediaRecorder` entirely:

```
getUserMedia()
    → AudioContext.createMediaStreamSource()
    → AnalyserNode          (drives the orb visualizer + weak-signal check)
    → ScriptProcessorNode   (writes raw Float32 PCM into a preallocated buffer)
    → encodeWAV()           (builds a proper RIFF/WAV header in JS)
    → arrayBufferToBase64() (chunked, no call-stack overflow)
    → POST /songs/v2/detect (body: raw base64, content-type: text/plain)
```

`ScriptProcessorNode` is deprecated but chosen deliberately — it is the only PCM tap point with consistent support across iOS Safari, Chrome Android, and desktop browsers. `AudioWorkletNode` support on iOS is still inconsistent as of 2025.

---

## Interface

| Area | What it does |
|---|---|
| **Orb** | Tap to listen, tap again to cancel. A radial spectrum reacts to the mic live; a progress ring + countdown shows capture time. States: idle → listening → analyzing → secured / retry. |
| **Signal check** | Warns `SIGNAL WEAK — MOVE CLOSER` mid-capture if the mic hears almost nothing, and explains quiet captures on no-match. |
| **Ambient field** | Full-screen particle field + glow that react to audio energy; burst on match. Respects `prefers-reduced-motion`. |
| **Track card** | Bottom sheet with cover art, genre/album/label/release, 30s preview player, copy/share, a per-track note (key, BPM…), and dig-deeper links (Shazam, Spotify, Apple, YouTube, Beatport, Discogs, Bandcamp, SoundCloud). Drag down to dismiss. |
| **Search** | Shazam catalogue search with cover art, quick add (+) per result, recent-search chips and cached results (saves API quota). |
| **Crate** | Swipe-able tray of cover cards; open it for a full list with filter, sort (newest / oldest / artist / title), copy as text, CSV export, per-track delete with **undo**, and two-step clear with undo. Duplicates are bumped to the top instead of added twice. |
| **Settings** | Capture length (5 / 8 / 12s), auto-retry on no match, auto-open track card, haptics, install-app button. |
| **Shortcuts** | `Space` listen/cancel · `/` search · `1` / `2` switch tab · `C` crate · `Esc` close. Swipe left/right to switch tabs on mobile. |

## Error transparency

Every failure shows a short human-readable headline + hint under the orb. Tap **SHOW DETAILS** for the raw diagnostic (HTTP status, response excerpt, capture RMS, sample rate):

| Situation | Headline |
|---|---|
| Mic permission denied | `MIC DENIED` |
| No `getUserMedia` (HTTP / old browser) | `MIC UNAVAILABLE` |
| Device offline | `OFFLINE` |
| Network failure / >20s | `NETWORK ERROR` / `TIMED OUT` |
| HTTP 429 | `RATE LIMITED` |
| No proxy URL / key set | `NOT CONFIGURED` |
| Proxy rejects this site | `ORIGIN BLOCKED` |
| Proxy has no secret | `PROXY NOT READY` |
| HTTP 401 / 403 | `API KEY REJECTED` |
| Response is not JSON | `BAD RESPONSE` |
| No `track` in response | `NO MATCH` (with a tip based on signal level) |

All status messages are also `console.log`'d with the `[WAXTRACE]` prefix for easy mobile debugging via remote DevTools or Safari Web Inspector.

---|---|
| Mic permission denied | `MIC DENIED: NotAllowedError` |
| Network timeout / offline | `NETWORK ERR: Failed to fetch` |
| API returns non-2xx | `HTTP 429: Too Many Requests …` |
| Response is not valid JSON | `BAD JSON: <first 120 chars>` |
| API returns no `track` key | `NO MATCH — RESP KEYS: matches \| …` |


All status messages are also `console.log`'d with the `[WAXTRACE]` prefix for easy mobile debugging via remote DevTools or Safari Web Inspector.

---

## Setup

### 1. API key → proxy (keeps the key off the client)

The app contains **no API key**. All Shazam calls go through a tiny Cloudflare Worker in [`proxy/`](proxy/) that holds the key as a server-side secret and forwards only the two endpoints the app needs (`POST /detect`, `GET /search`). It only answers to sites listed in `ALLOWED_ORIGINS`.

1. Sign up at [rapidapi.com](https://rapidapi.com) and subscribe to the **Shazam** API (free tier is fine).
2. Deploy the proxy (free Cloudflare account):

```bash
cd proxy
npx wrangler login
npx wrangler secret put RAPIDAPI_KEY     # paste your key when prompted
npx wrangler deploy                      # prints https://sdrocer-proxy.<you>.workers.dev
```

3. Edit `ALLOWED_ORIGINS` in `proxy/wrangler.toml` to list where the app is hosted (e.g. `https://<user>.github.io`), and redeploy.
4. Point the app at the proxy — either set `DEFAULT_PROXY` in `index.html`, or paste the URL in **Settings → Recognition service** and tap **TEST CONNECTION**.

**Personal-use fallback:** Settings also accepts your own RapidAPI key. It is stored only in that browser's `localStorage` and never committed.

> ⚠️ A key was committed to this repo's history in earlier versions. Treat it as leaked: **rotate it in the RapidAPI dashboard** and use the new one only as the proxy secret.

### 2. Serve locally (HTTPS required for mic)

```bash
# Python 3
python3 -m http.server 8080

# Then open https://localhost:8080 (use a tunnelling tool like ngrok for mobile testing)
```

Mobile browsers require a **secure context** (`https://` or `localhost`) to call `getUserMedia`.  
For on-device testing, use [ngrok](https://ngrok.com) or deploy to any static host (GitHub Pages, Netlify, Vercel).

### 3. Deploy to GitHub Pages

```bash
git push origin main
# Enable Pages in Settings → Pages → Source: main / root
```

### 4. Install as PWA

On iOS Safari: **Share → Add to Home Screen**  
On Android Chrome: tap the **Install app** banner or use the three-dot menu.

Icons (`icon.svg`, `icon-192.png`, `icon-512.png`) are included — replace them with your own artwork if you like.

---

## File structure

```
SDROCER/
├── index.html      # App shell, all CSS and JS inline
├── manifest.json   # PWA manifest
├── proxy/
│   ├── worker.js   # Cloudflare Worker holding the RapidAPI key
│   └── wrangler.toml
├── sw.js           # Service worker (SWR shell, cover-art cache, network-only API)
├── icon.svg        # Vector icon / favicon (record crate)
├── icon-192.png    # PWA icon
└── icon-512.png    # PWA icon
```

---

## Browser support

| Browser | Status |
|---|---|
| Chrome / Edge (Android, desktop) | Full support |
| Safari 14.1+ (iOS, macOS) | Full support |
| Firefox (Android, desktop) | Full support |
| Samsung Internet | Full support |
| Safari < 14.1 | `getUserMedia` not available — graceful error shown |

---

## Known limitations

- The Shazam free tier rate-limits aggressively. If you see `HTTP 429`, wait a minute.
- `ScriptProcessorNode` runs on the main thread — very long recordings on low-end devices may drop frames. For production, migrate to `AudioWorkletProcessor` once iOS support is stable.
- The proxy restricts callers by `Origin`, which stops other websites from using it from a browser but not scripts that fake the header. For heavier abuse protection add a Cloudflare rate-limiting rule on the worker route.
