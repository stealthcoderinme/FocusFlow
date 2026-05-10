# Adding a new platform

FocusFlow has two extension points. Pick the one that matches the level of
control you need.

| Path | When to use | Effort |
| --- | --- | --- |
| **Selector config** | The site has a normal `<video>` tag, navigation works on full page loads, and you just want speed control / distraction-free mode / a working "next" button. | 5 minutes, no code. |
| **Custom adapter** | The site is an SPA, has unusual ad markers, hides the real `<video>` behind shadow DOM, or needs special chapter extraction. | A short JS file, follow the YouTube adapter as a reference. |

---

## Path 1 — Selector config (no code)

This route works for most LMS-style platforms. Internally it tells the
**Generic Adapter** which DOM nodes correspond to which player controls. The
adapter caches the mapping per host and reuses it on every page load.

### How to do it

1. Click the FocusFlow toolbar icon, then click the gear icon to open the
   options page.
2. Scroll to **Per-site selectors**.
3. Enter the bare hostname (e.g. `coursera.org`, not `https://www.coursera.org`).
4. Fill in any selectors you know. Empty fields fall back to the generic
   heuristics (largest visible `<video>`, buttons whose `aria-label` contains
   "next", etc.).
5. Click **Save**. Reload the target tab.

### What each field means

| Field | What it should match | Tip |
| --- | --- | --- |
| `video` | The actual playing media element. | If the site has many videos in the page, pick a selector specific to the player container, e.g. `.player-container video`. |
| `next` | Button that advances to the next lesson/episode. | Prefer `aria-label` or stable `data-*` attributes over class names. |
| `prev` | Button for the previous lesson. | Optional — leave blank if the site has no concept of "previous". |
| `ad` | An element that exists **only while an ad is playing**. | The presence of the node is the trigger; we don't read its content. |
| `distraction` | Comma-separated selectors for stuff to hide in distraction-free mode (sidebar, recommendations, comments). | Multiple selectors are allowed: `#sidebar, .related-videos, .comments-section`. |

### Worked examples

These are starting points. Site DOM changes; verify in DevTools before
trusting them.

**Coursera lecture pages**

```
host:        coursera.org
video:       video.vjs-tech
next:        button[data-testid="next-item-btn"]
prev:        button[data-testid="prev-item-btn"]
ad:          (leave blank — no ads)
distraction: aside, [data-testid="lecture-sidebar"]
```

**Udemy course player**

```
host:        udemy.com
video:       video[data-purpose="video-player"]
next:        button[data-purpose="go-to-next"]
prev:        button[data-purpose="go-to-previous"]
ad:          (leave blank)
distraction: [data-purpose="curriculum-section-container"], aside
```

**A plain self-hosted course site**

```
host:        learn.example.com
video:       (leave blank — first <video> wins)
next:        a.next-lesson
prev:        a.prev-lesson
ad:          (leave blank)
distraction: .sidebar, footer
```

### Debugging selectors

- Open DevTools on the target page and run
  `document.querySelector('your-selector')`. If it returns `null`, your
  selector is wrong. If it returns the right element, you're done.
- For the `ad` selector, pause an actual ad and check that the element is
  in the DOM. Then unpause and check that it's gone. The adapter watches
  for both states.
- Distraction-free mode injects a stylesheet that prefixes each of your
  selectors with `.ff-distraction-free`. If something doesn't hide, check
  CSS specificity — the page may be applying `display: block !important`.

---

## Path 2 — Custom adapter (code)

Write this when selectors aren't enough. Common reasons:

- The site is an SPA — clicking "next lesson" updates the URL and swaps the
  video without a full page load. The Generic Adapter only re-reads
  selectors on full navigation.
- Ads are signaled by a class change on the player root, not by a separate
  DOM node appearing.
- Chapter timestamps live in a structured place (timed-text track, JSON
  blob in the page, an API call) rather than the description.

### Minimal adapter skeleton

Save as `adapters/example-adapter.js` and add it to `manifest.json`'s
`content_scripts[0].js` array, **before** `generic-adapter.js`. Order
matters — the first adapter whose `matches()` returns `true` wins, and
the Generic Adapter is the universal fallback.

```js
(function () {
  'use strict';

  const root = typeof window !== 'undefined' ? window : globalThis;
  const FF = root.FocusFlow;
  if (!FF || !FF.adapters || !FF.adapters.BaseAdapter) {
    console.error('[FocusFlow] BaseAdapter not loaded — check script order');
    return;
  }

  class ExampleAdapter extends FF.adapters.BaseAdapter {
    static matches(location) {
      const host = location.hostname;
      return host === 'example.com' || host.endsWith('.example.com');
    }

    static get id() {
      return 'example';
    }

    async init() {
      await super.init();
      this._watchForSpaNavigation();
    }

    // The site is an SPA — fire video-changed when the URL path shifts.
    _watchForSpaNavigation() {
      let lastPath = location.pathname;
      const check = () => {
        if (location.pathname !== lastPath) {
          lastPath = location.pathname;
          FF.emit('video-changed', { url: location.href });
        }
      };
      const interval = setInterval(check, 500);
      this._observers.push({ disconnect: () => clearInterval(interval) });
    }

    nextVideo() {
      const btn = document.querySelector('button.lesson-next');
      if (btn && !btn.disabled) {
        btn.click();
        return true;
      }
      return false;
    }

    previousVideo() {
      const btn = document.querySelector('button.lesson-prev');
      if (btn && !btn.disabled) {
        btn.click();
        return true;
      }
      return false;
    }

    getDistractionSelectors() {
      return ['aside.recommendations', 'section.comments', 'footer.site-footer'];
    }
  }

  FF.registerAdapter(ExampleAdapter);
})();
```

### Methods you can override

All optional except where noted. See `adapters/base-adapter.js` for the
full list and the default implementations — most defaults work fine.

| Method | Default behavior | Override when |
| --- | --- | --- |
| `static matches(location)` *(required)* | Returns `false`. | Always — this is how your adapter gets selected. Receives a `Location`-shaped object; check `location.hostname`. |
| `static get id()` | Returns class name. | You want a stable id for storage keys / debugging. |
| `init()` / `destroy()` | Sets up `_observers` and `_listeners` arrays. | You start MutationObservers, intervals, or event listeners — push their teardown into `this._observers` so cleanup is automatic. |
| `getVideoElement()` | Picks the largest visible `<video>` in the DOM. | The real video is in shadow DOM, an iframe, or there are decoy videos (autoplay previews, ambient backgrounds) that you need to skip. |
| `nextVideo()` / `previousVideo()` | Returns `false`. | The site has playlist/lesson navigation. Return `true` if you successfully advanced. |
| `getDistractionSelectors()` | Returns `[]`. | You want distraction-free mode to actually hide things. |
| `extractChapters()` | Returns `[]`. | You can pull `{ title, startSeconds }` objects from the page. |

### Firing events

The adapter is the source of truth for these events. The
`PlaybackController` listens for them and reacts.

| Event | When to emit it | Payload |
| --- | --- | --- |
| `video-changed` | A new video has loaded (SPA nav, playlist next, autoplay). | `{ url }` |
| `ad-started` | An ad just started playing. | `{}` |
| `ad-ended` | The ad ended and content resumed. | `{}` |
| `chapters-changed` | New chapter list is available. | `{ chapters: [...] }` |

Emit them via `FF.emit('event-name', payload)`.

### Testing checklist

Before you ship a new adapter:

- [ ] `chrome://extensions` → Reload the extension after every code change.
      Content scripts do **not** hot-reload; the page also needs a refresh.
- [ ] `getVideoElement()` returns the right `<video>` on first load.
- [ ] Speed change persists across page navigations on the same domain.
- [ ] If the site is an SPA: navigating between videos fires
      `video-changed` exactly once per transition (not zero, not three).
- [ ] `nextVideo()` works at the end of the playlist (returns `false`
      gracefully) and works mid-playlist (returns `true` and the page
      advances).
- [ ] Distraction-free mode hides what you expect and nothing more.
- [ ] On `pagehide`, no errors in the console — the cleanup path runs.

### Where to look in the existing code

- `adapters/youtube-adapter.js` — full real-world adapter. SPA detection,
  ad class observation, chapter extraction, distraction selectors.
- `adapters/vimeo-adapter.js` — minimum viable adapter, ~40 lines.
- `adapters/generic-adapter.js` — what the fallback already does, so you
  don't reinvent it.

---

## Submitting a new adapter

If you'd like an adapter included in the main extension:

1. Add the file under `adapters/`.
2. Register it in `manifest.json`'s content script array, **before**
   `generic-adapter.js`.
3. Add `host_permissions` and a `matches` entry for the site.
4. Test against the checklist above.
5. Open a PR with a screenshot of the extension working on the site.
