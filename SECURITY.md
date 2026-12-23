# What this repository does, and what it does not

Someone scanning this repository may have flagged it. This page is the answer to
that, written so it can be checked line by line rather than taken on trust.

Patch Bay is a static website: HTML, CSS and JavaScript, served by GitHub Pages
straight from this branch. The website has no build step, no server, no database
and no backend of any kind, and no hand-written executable in the repository.
It runs inside the browser tab, in the browser's sandbox, with the permissions
the browser gives any web page.

There is one optional desktop download, `Patch-Bay-Windows.exe`, also packed as
`Patch-Bay-Windows.zip`, on the GitHub release. It is built from the same files
by GitHub Actions (`.github/workflows/windows.yml`) when the app or its wrapper
changes on `main`, and attached to that release by the workflow, with the
SHA-256 of each file beside it; it is not written by hand and is not needed by
the website. The source of the wrapper is `desktop/main.cjs`,
with Electron and electron-builder pinned in `package.json`. The exe bundles
Electron and Chromium, so it is a full application around the same static page
rather than a second implementation of the synth. It serves the page's own files
from its app bundle over `patchbay://app/`; it listens on no port and needs no
local server. Its microphone permission is granted only to that origin, and its
window opens external links in the default browser.

## The only network requests Patch Bay makes

The web page makes static-file requests to this GitHub Pages site (`index.html`,
`css/app.css`, the `js/` files, `manifest.json`), and, once per visit, the
visitor counter in the title row:

| What | Where |
| --- | --- |
| Add one to the visit count | `GET https://abacus.jasoncameron.dev/hit/patch-bay-fm3w/views` |
| Add or read the visitor count | `GET https://abacus.jasoncameron.dev/hit/patch-bay-fm3w/users` or `/get/...` |

The Windows app makes the same counter request and no other request of its own:
its static files come from inside its bundle over `patchbay://app/`. Electron's
spellchecker is turned off in `desktop/main.cjs` so Chromium does not fetch a
dictionary for the system language, and the app has no updater and no telemetry.
That is all of it — see `js/counter.js`, which does nothing else. Abacus is a
free public counter service; the request carries no data beyond the URL itself,
and the service stores two integers. The page keeps two values in the browser's
own `localStorage` (`patchbay.seen.v1`, `patchbay.count.v1`) so it can show the
last numbers it saw. Nothing about the visitor — no name, no fingerprint, no
recording, no file — is sent anywhere.

There are no remote scripts, no fonts or images loaded from another host, no
iframes, no `document.write`, no `eval`, no `new Function`, no `unescape`, no
cookies, no service worker, no `indexedDB`, no analytics, no ads, no affiliate
tags, and no redirects. The desktop wrapper uses the same page and the same
rules; its only extra code is the window and the `patchbay://` handler.

## The microphone

`navigator.mediaDevices.getUserMedia({ audio: true })` is called only when the
player presses **Mic**, **Rec sample** or the lyric channel themselves, and the
browser shows its own permission prompt first. The audio captured is held in
memory as an `AudioBuffer`, played back, and written into the exported WAV/FLAC/
OGG/song file on the visitor's own device. It is never uploaded — the page has no
API to upload it to.

In the Windows app the same calls ask Electron for the microphone, and
`desktop/main.cjs` grants it only to `patchbay://app/` (the app's own page).
Windows' own microphone privacy setting still applies, and the microphone is
still requested only on that press. The audio stays in memory and is written
only to files the player chooses to save.

## Files Patch Bay writes

Exports (`WAV`, `FLAC`, `OGG`, `Song file`) are built in the browser and handed to
the browser's normal download mechanism (`js/export.js`). They land where the
visitor's downloads go, like any downloaded file. In the Windows app they open
Electron's own save dialog, pointed at the user's Downloads folder with the
file's own name, and go only where the player chooses. Presets saved on purpose
stay in `localStorage`: in the browser under this site's origin, and in the
Windows app under `patchbay://app/`, which Electron keeps in
`%APPDATA%\Patch Bay`. The portable exe unpacks itself into a temporary folder
when opened and cleans that up on exit; it does not write to the repository or
install a service. No other file is written.

## The three minified files in `js/lib/`

`flac-decoder.min.js`, `ogg-opus-decoder.min.js` and `ogg-vorbis-decoder.min.js`
are the most likely reason for a "trojan" reading. They are third-party,
unmodified builds of **wasm-audio-decoders** by Ethan Halsall, MIT licensed:

- Source: <https://github.com/eshaz/wasm-audio-decoders>
- Packages: <https://www.npmjs.com/package/ogg-vorbis-decoder>,
  <https://www.npmjs.com/package/ogg-opus-decoder>,
  <https://www.npmjs.com/package/flac-decoder>

Patch Bay bundles them because iOS Safari before 18.4 cannot decode Ogg at all
and other browsers are patchy about Ogg and FLAC — see the comment at the top of
`js/decode-audio.js`. Each bundle is minified and carries its WebAssembly code
embedded as a string of bytes, which is why the files look dense, machine-made,
and contain non-ASCII characters. Minified bundles with embedded binary payloads
are a well-known false positive for heuristic scanners: no human wrote them, and
they pattern-match the shapes scanners look for.

They can be verified without trusting this page: fetch the same version from
npm or unpkg and compare, or simply delete all three — the app keeps working and
falls back to the browser's own decoder, losing only guaranteed Ogg/FLAC support
in Safari.

## How to check all of this in a minute

1. Open the site, open the browser's developer tools, and watch the **Network**
   tab while using it: the only third-party request is the counter. In the
   Windows app the same is true: its files are loaded from `patchbay://app/`, so
   only the counter leaves the app.
2. Search the source for `http` — every hit is a comment, an SVG namespace, a
   link on the promo pages, or the counter's address.
3. The web page has no build step; `package.json` and
   `.github/workflows/windows.yml` exist only to build the optional Windows exe,
   and GitHub Pages builds this branch as static files (`.nojekyll`).
   `desktop/main.cjs` is the whole desktop wrapper: it serves the same files
   from the app bundle over `patchbay://app/` and grants media only to that
   origin. `Patch-Bay-Windows.exe`, also packed as `Patch-Bay-Windows.zip`, on
   the GitHub release is the exe that workflow built and attached, with the
   SHA-256 of each beside them.

If a scanner still reports something, the report will name a file and a rule —
that is what to look at, and this page says what each file is for.
