/**
 * GenericAdapter — fallback for any site with a <video> element.
 *
 * Behavior:
 *   - Tries user-configured CSS selectors stored under the page's host.
 *   - Falls back to the largest visible <video> (BaseAdapter default).
 *   - Tries to find a "next" button by common heuristics (text content, aria-label,
 *     class name) so playlist navigation works on simple educational sites.
 *
 * Power users can configure selectors per host via the options page; the
 * config is fetched from FocusFlow.Storage.getSelectors(host) at init time.
 *
 * Selector schema:
 *   {
 *     videoSelector: string,
 *     nextButtonSelector: string,
 *     prevButtonSelector: string,
 *     adIndicatorSelector: string,
 *     distractionSelectors: string[]
 *   }
 */
(function () {
  'use strict';

  const Base = window.FocusFlow.BaseAdapter;
  const Storage = window.FocusFlow.Storage;

  // Common patterns for "next" buttons across video-heavy sites.
  const NEXT_BUTTON_HEURISTICS = [
    'button[aria-label*="next" i]',
    'button[title*="next" i]',
    'a[aria-label*="next" i]',
    '[data-purpose*="next-lesson"]',
    '[data-test*="next"]',
    '.next-button',
    '.btn-next',
  ];

  const PREV_BUTTON_HEURISTICS = [
    'button[aria-label*="previous" i]',
    'button[title*="previous" i]',
    'a[aria-label*="previous" i]',
    '[data-purpose*="prev-lesson"]',
    '.prev-button',
    '.btn-prev',
  ];

  /**
   * Native play/pause toggle heuristics. The order matters — more specific
   * selectors (video.js, vimeo, etc.) come first so they win on platforms that
   * happen to have generic-looking buttons elsewhere on the page.
   *
   * Used as a fallback when direct video.play()/.pause() is intercepted by the
   * platform — clicking the platform's own button respects its play orchestration
   * (DRM, analytics, ad insertion, etc.) and inherits the page's user activation.
   */
  const PLAY_BUTTON_HEURISTICS = [
    'button.vjs-play-control',                  // video.js (Udemy, many course platforms)
    'button[data-purpose="play-button"]',       // some Udemy variants
    'button[data-test="play-button"]',
    '.vjs-big-play-button',                     // initial play overlay
    'button.plyr__control--overlaid',           // plyr.io
    '.plyr__control[data-plyr="play"]',
    'button[aria-label="Play" i]',
    'button[aria-label="Pause" i]',
    'button[aria-label*="play/pause" i]',
  ];

  function pickFirst(selectors, root = document) {
    for (const sel of selectors) {
      const el = root.querySelector(sel);
      if (el) return el;
    }
    return null;
  }

  class GenericAdapter extends Base {
    static get name() { return 'generic'; }

    // GenericAdapter is the universal fallback — it always "matches" but has
    // the lowest priority (registered last).
    static matches(_location) { return true; }

    constructor() {
      super();
      this._selectors = null;
    }

    async init() {
      // Pull user-configured selectors for this host, if any.
      try {
        this._selectors = await Storage.getSelectors(window.location.hostname);
      } catch (e) {
        console.warn('[FocusFlow] could not load selectors for host:', e);
      }
      super.init();
    }

    getVideoElement() {
      if (this._selectors?.videoSelector) {
        const el = document.querySelector(this._selectors.videoSelector);
        if (el && el.tagName === 'VIDEO') return el;
      }
      return super.getVideoElement();
    }

    nextVideo() {
      const fromConfig = this._selectors?.nextButtonSelector
        ? document.querySelector(this._selectors.nextButtonSelector)
        : null;
      const btn = fromConfig || pickFirst(NEXT_BUTTON_HEURISTICS);
      if (btn && !btn.disabled) {
        btn.click();
        return true;
      }
      return false;
    }

    previousVideo() {
      const fromConfig = this._selectors?.prevButtonSelector
        ? document.querySelector(this._selectors.prevButtonSelector)
        : null;
      const btn = fromConfig || pickFirst(PREV_BUTTON_HEURISTICS);
      if (btn && !btn.disabled) {
        btn.click();
        return true;
      }
      return false;
    }

    hasPlaylist() {
      // If we can find ANY next/prev button via heuristics, treat playlist as available.
      const next = this._selectors?.nextButtonSelector || pickFirst(NEXT_BUTTON_HEURISTICS);
      return !!next;
    }

    isAdPlaying() {
      if (this._selectors?.adIndicatorSelector) {
        return !!document.querySelector(this._selectors.adIndicatorSelector);
      }
      return false;
    }

    getDistractionSelectors() {
      return this._selectors?.distractionSelectors || [];
    }

    getNativePlayButton() {
      // Configured selector wins if present.
      if (this._selectors?.playButtonSelector) {
        const el = document.querySelector(this._selectors.playButtonSelector);
        if (el) return el;
      }
      return pickFirst(PLAY_BUTTON_HEURISTICS);
    }
  }

  window.FocusFlow.GenericAdapter = GenericAdapter;
  // Generic adapter is registered LAST (lowest priority) — see content-script.js.
})();
