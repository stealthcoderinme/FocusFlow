# FocusFlow — Architecture

A reference for understanding the runtime model and data flow. Read this if you're modifying the core or debugging something subtle.

## Runtime contexts

Manifest V3 splits the extension across three isolated JS contexts:

```
┌────────────────────────────┐    runtime.sendMessage      ┌──────────────────────────────┐
│   Popup (popup.html)       │ ─────────────────────────► │ Content script (per tab)     │
│   - Reads/writes storage   │ ◄───────────────────────── │   - Adapter + Controller     │
│   - Sends actions to tab   │       sendResponse          │   - Listens to <video>       │
└────────────────────────────┘                             └──────────────────────────────┘
            ▲                                                          ▲
            │ chrome.storage events                                    │ chrome.commands events
            │                                                          │
            └─────────────────► Service Worker (background) ◄──────────┘
                                - chrome.commands → tab message bridge
                                - install-time defaults
```

Each context has its own globals. Sharing happens via `chrome.storage.sync`, `chrome.runtime.sendMessage`, and `chrome.tabs.sendMessage`.

## Content-script module loading

We deliberately do not bundle. All files are listed in `manifest.content_scripts.js` in dependency order, executed sequentially in the same JS realm. Each file attaches its exports to a single `window.FocusFlow` namespace (set up by `utils/namespace.js`). The last file, `content/content-script.js`, picks up the registered modules and wires them together.

This works because content scripts in the same `content_scripts` entry share an isolated world. It also means **order matters** in the manifest — utilities first, adapters second, controller third, entrypoint last.

If you add a file, slot it into `manifest.json` at the right point.

## Adapter selection

`window.FocusFlow.selectAdapter(window.location)` walks the registry in registration order and returns the first adapter whose `static matches(location)` returns truthy. `GenericAdapter` is registered last and always matches, so it acts as a universal fallback.

Each concrete adapter is responsible for:

- `getVideoElement()` — return the active `<video>`
- `setPlaybackRate()` / `getPlaybackRate()` — speed
- `play()` / `pause()` / `togglePlay()` / `seekBy()` / `seekTo()`
- `nextVideo()` / `previousVideo()` / `hasPlaylist()`
- `isAdPlaying()`
- `getChapters()` — `Array<{ time: number, label: string }>`
- `getDistractionSelectors()` — CSS selectors to hide in focus mode
- `getVideoTitle()` / `getVideoId()`
- Emitting events on the FocusFlow bus: `video-changed`, `ad-started`, `ad-ended`

`BaseAdapter` provides defaults that work on most "vanilla" sites with a single `<video>` tag — concrete adapters override only what's platform-specific. See `adapters/vimeo-adapter.js` for how short an adapter can be when the defaults fit.

## Event bus

The `FocusFlow` global exposes a tiny pub/sub:

```js
const off = window.FocusFlow.on('video-changed', (payload) => { ... });
window.FocusFlow.emit('video-changed', { videoId, title });
off(); // unsubscribe
```

Three events are first-class:

- `video-changed` — the page has switched to a new video, or the `<video>` element was replaced. PlaybackController re-applies persisted speed and rebinds the `timeupdate` listener.
- `ad-started` — emitted by the adapter when ads begin. PlaybackController saves the user's mute state and mutes if `muteAds` is on.
- `ad-ended` — emitted when ads stop. PlaybackController restores the saved mute state.

Adapters that lack reliable ad detection should simply never emit ad events.

## Storage layout

All keys live in `chrome.storage.sync`:

| Key                       | Type     | Contents                                    |
|---------------------------|----------|---------------------------------------------|
| `ff:global`               | object   | Numeric settings + boolean toggles          |
| `ff:domain:<host>`        | object   | `{ speed, lastSeenAt }` per domain          |
| `ff:selectors:<host>`     | object   | Per-host selector overrides for GenericAdapter |
| `ff:keyboard-bindings`    | object   | `{ "<combo>": "<action>" }` map             |

`chrome.storage.sync` has a 100KB total quota and 8KB per-key quota — well above what we use.

## Popup ↔ content script protocol

All messages are objects with a `type` field starting with `ff:`. The popup talks directly to the active tab via `chrome.tabs.sendMessage`. The service worker only relays commands it receives from `chrome.commands`.

| Type                            | Direction        | Payload                  | Response                       |
|---------------------------------|------------------|--------------------------|--------------------------------|
| `ff:get-status`                 | popup → content  | —                        | `{ host, adapter, videoTitle, videoId, isPlaying, speed, hasPlaylist, chapters, isAdPlaying, global, domain }` |
| `ff:set-speed`                  | popup → content  | `{ speed: number }`      | `{ ok, speed }`                |
| `ff:toggle-play`                | both             | —                        | `{ ok, isPlaying }`            |
| `ff:jump-back` / `ff:jump-forward` | popup → content | —                     | `{ ok }`                        |
| `ff:next-video` / `ff:previous-video` | popup → content | —                  | `{ ok, navigated: bool }`       |
| `ff:seek-to`                    | popup → content  | `{ time: number }`       | `{ ok }`                        |
| `ff:toggle-auto-next`           | popup → content  | —                        | `{ ok, autoNext }`              |
| `ff:toggle-distraction-free`    | both             | —                        | `{ ok, distractionFree }`       |
| `ff:toggle-mute-ads`            | popup → content  | —                        | `{ ok, muteAds }`               |

All handlers return `true` synchronously and call `sendResponse` async, so the channel stays open across promises (per the MV3 messaging contract).

## YouTube specifics

YouTube is the highest-friction surface. The adapter handles:

- **SPA navigation** — listens for `yt-navigate-finish` on `document`. This is YouTube's own event, fired after every client-side route. Far more reliable than hashchange or popstate. We also keep a fallback `pageshow` listener for back/forward cache restorations.
- **Player element wait** — `.html5-video-player` may not exist at `document_idle`. A MutationObserver on `document.documentElement` waits for it to appear, then attaches the class observer.
- **Ad detection** — the `.html5-video-player` element gains class `ad-showing` (and sometimes `ad-interrupting`) for the duration of an ad. A class-attribute MutationObserver is the cleanest signal.
- **Speed persistence across navigation** — YouTube resets `playbackRate` on each navigation. PlaybackController re-applies the persisted per-domain speed on every `video-changed` event.
- **Auto-Next click target** — `.ytp-next-button` carries `.ytp-button-disabled` when it's not actionable (no next video). We respect that flag.

When YouTube's DOM changes (which happens regularly — they ship A/B tests constantly), the symptoms will be: chapters stop populating, ads stop muting, or distraction-free fails to hide a section. All three are localized to specific selectors in the YouTube adapter and the chapter extractor.

## Volume normalization gotchas

The `Web Audio API` route via `createMediaElementSource` has subtle constraints worth knowing:

- **One-shot per element.** Calling `createMediaElementSource(el)` twice on the same element throws `InvalidStateError`. We cache by element via a `WeakMap`.
- **Connected graph required.** Once an element is tapped, its native audio is rerouted through the graph. If your graph isn't connected to `ctx.destination`, audio goes silent. We always connect.
- **Cross-origin restrictions.** Some media URLs require CORS to be readable in a graph; if `createMediaElementSource` throws, we log and disable normalization for that element rather than break audio.
- **AudioContext suspension.** Browsers block `AudioContext` until a user gesture. The first time we try to attach inside a freshly-loaded page, the context may be suspended. The element's `play` event itself counts as a gesture trigger in most browsers, so by the time normalization runs, the context is alive.

If the user reports "audio went silent on site X", check the console for `[FocusFlow] cannot tap media element for normalization` — that's the expected fail-soft path.

## Why no popup framework

The popup is small enough that React/Vue would be net-negative: bundler config, larger zip, slower cold start. Vanilla DOM + ES modules covers it in ~300 lines. If the popup grows beyond ~600 lines, reconsider.

## Known limitations

- **No iframe support.** `all_frames: false` in the manifest. Vimeo embeds on third-party sites won't be controlled. Adding iframe support requires either per-frame controllers (lots of duplication) or postMessage relay (lots of state coordination). Out of scope for v0.
- **No audio normalization on cross-origin streams.** As noted above, `createMediaElementSource` throws on streams without proper CORS. Most YouTube content works; some embeds don't.
- **No DRM / EME paths.** We don't touch Widevine streams, so platforms like Netflix or Disney+ won't be enhanced.
- **Per-domain speed in `chrome.storage.sync` not `local`.** This means heavy use across hundreds of unique hosts could approach the sync quota. The auto-cleanup of `lastSeenAt < 90 days` is a future enhancement, not yet implemented.
