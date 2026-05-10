# FocusFlow — Study Video Enhancer

An accessibility-first browser extension that adds advanced playback controls,
distraction-free viewing, smart skip, chapter navigation, and per-domain speed
memory to YouTube, Vimeo, and any custom video site you configure.

Built as an interface layer over standard video players. It does not rewrite
streams, intercept network traffic, or skip ads — it makes long study sessions
less mechanically tiring.

## Features

- **Variable speed control** (0.5×–3.0×) with per-domain memory and keyboard shortcuts.
- **Smart jumps** — configurable backward/forward intervals (default 10s).
- **Auto-Next** — seamlessly load the next video in a playlist with a configurable delay (default 3s).
- **Mute Ads** — automatically mutes when YouTube ads are detected and unmutes when content resumes. *Ads are not skipped.*
- **Volume normalization** — Web Audio loudness compensation so quiet videos and loud videos sit at similar perceived levels.
- **Chapter navigation** — extracts chapters from the description or DOM and renders a clickable list in the popup.
- **Distraction-free mode** — hides comments, recommendations, and sidebars on supported platforms.
- **Customizable shortcuts** at two layers: browser-global (work even when page isn't focused) and page-level (in the active tab).
- **Generic adapter** — point at any other video site by configuring CSS selectors in the options page.

## Install (unpacked, both browsers)

### Chrome / Edge / Brave / Arc / any Chromium

1. Open `chrome://extensions`
2. Toggle **Developer mode** (top right)
3. Click **Load unpacked**
4. Select this folder

### Firefox

1. Open `about:debugging#/runtime/this-firefox`
2. Click **Load Temporary Add-on…**
3. Select `manifest.json` inside this folder

A temporary Firefox install lasts only until the browser closes; for permanent install you'd need to package and sign via AMO.

## Default keyboard shortcuts

| Combo                 | Action                            | Layer          |
|-----------------------|-----------------------------------|----------------|
| `Alt+Space`           | Toggle play/pause                 | Browser-global |
| `Alt+.`               | Speed up by 0.25×                 | Browser-global |
| `Alt+,`               | Speed down by 0.25×               | Browser-global |
| `Alt+Shift+N`         | Next video in playlist            | Browser-global |
| `Alt+D`               | Toggle distraction-free mode      | Browser-global (no default; assign in browser shortcuts page — Chrome caps suggested defaults at 4) |
| `Shift+>` / `Shift+<` | Speed up / down                   | Page-level     |
| `J` / `L`             | Jump back / forward                | Page-level     |
| `N`                   | Next video                        | Page-level     |
| `D`                   | Toggle distraction-free            | Page-level     |
| `M`                   | Toggle mute-ads                   | Page-level     |

Browser-global shortcuts are rebindable at `chrome://extensions/shortcuts`. Page-level shortcuts are rebindable in the extension's options page.

## Project layout

```
focus-flow/
├─ manifest.json
├─ background/
│  └─ service-worker.js          # Forwards browser commands, install defaults
├─ content/
│  ├─ content-script.js          # Entrypoint: adapter selection, message bridge
│  ├─ playback-controller.js     # Orchestration core
│  ├─ visual-cues.js             # On-screen HUD
│  └─ styles.css                 # Cue + distraction-free CSS
├─ adapters/
│  ├─ base-adapter.js            # Abstract adapter
│  ├─ generic-adapter.js         # Selector-driven fallback
│  ├─ youtube-adapter.js         # Primary platform
│  └─ vimeo-adapter.js           # Reference second adapter
├─ utils/
│  ├─ browser-polyfill.js        # chrome/browser unification
│  ├─ namespace.js               # Shared FocusFlow global, event bus
│  ├─ storage.js                 # Promise wrappers + key namespacing
│  ├─ keyboard-manager.js        # Page-level shortcut handling
│  ├─ volume-normalizer.js       # Web Audio loudness compensation
│  └─ chapter-extractor.js       # Description / DOM chapter parsing
├─ popup/                        # Action popup (dashboard)
├─ options/                      # Settings page
├─ icons/                        # PNG icons + generation script
└─ docs/
   ├─ ARCHITECTURE.md            # Internal design, data flow, gotchas
   └─ ADD-PLATFORM.md            # How to add a new platform adapter
```

## Adding a new platform

You have two options, depending on how custom the platform is.

**Quick path (no code) — selector-only.** Open the extension options page, scroll to **Per-site selectors**, type the site's hostname, and fill in CSS selectors for the video element, next/prev buttons, ad indicator, and any DOM you want hidden in distraction-free mode. The Generic Adapter uses these automatically when you load the site. See `docs/ADD-PLATFORM.md` for selector examples.

**Code path — full adapter.** When you need SPA-aware change detection, custom ad heuristics, or richer chapter extraction, write a class that extends `BaseAdapter`. Walk through `adapters/vimeo-adapter.js` as a minimal example or `adapters/youtube-adapter.js` for the full picture. The detailed walkthrough is in `docs/ADD-PLATFORM.md`.

## Permissions rationale

| Permission         | Why it's needed                                                                  |
|--------------------|----------------------------------------------------------------------------------|
| `activeTab`        | Send messages to the focused tab when popup opens or shortcuts fire              |
| `scripting`        | Inject content scripts (declared in manifest, but the API call is needed in MV3) |
| `storage`          | Persist global settings, per-domain speed, and per-host selector configs         |
| `webNavigation`    | Optional SPA-route signal source (currently unused but reserved for future use)  |
| `<all_urls>`       | Run on educational sites the user configures (no remote code, no analytics)      |

The extension does not phone home, does not contain remote scripts, and does not modify network requests.

## Development notes

There is **no build step**. Files are loaded directly by the browser. Edit, save, and reload the extension at `chrome://extensions`. Hot-reloads aren't wired up — `Ctrl+R` in the popup reloads the popup; the extension's reload icon at `chrome://extensions` reloads everything else.

Open the service worker's DevTools by clicking **service worker** on the extension card. Open the popup's DevTools by right-clicking inside the popup and choosing **Inspect**. Open content-script logs in the regular page DevTools (look for `[FocusFlow]` prefix).

## Testing matrix

| Surface                | Status                |
|------------------------|-----------------------|
| YouTube watch page     | Primary target        |
| YouTube playlists      | Auto-Next + chapters  |
| YouTube Shorts         | Speed + jumps work    |
| YouTube live           | Speed + jumps work    |
| Vimeo standalone       | Speed + jumps work    |
| Vimeo embedded iframes | Out of scope          |
| Coursera, Udemy, etc.  | Via Generic Adapter + selector config |

## License

MIT — see `LICENSE`.
