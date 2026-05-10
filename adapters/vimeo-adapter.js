/**
 * VimeoAdapter — second platform reference to demonstrate extensibility.
 *
 * Vimeo's player is mostly DOM-standard but uses iframes for embedded contexts.
 * This adapter targets the standalone vimeo.com player; embedded iframes on
 * third-party sites would need either:
 *   (a) the parent site's adapter to manage them, or
 *   (b) Vimeo's player.js postMessage API (out of scope for this minimal example).
 *
 * The point of this file is to show how short a new adapter can be once the
 * BaseAdapter's defaults handle the basics.
 */
(function () {
  'use strict';

  const Base = window.FocusFlow.BaseAdapter;

  class VimeoAdapter extends Base {
    static get name() { return 'vimeo'; }

    static matches(location) {
      return location.hostname === 'vimeo.com'
        || location.hostname === 'www.vimeo.com'
        || location.hostname.endsWith('.vimeo.com');
    }

    init() {
      // Vimeo doesn't expose a custom navigation event — fall back to the
      // base poll-based detector, which is fine for this lower-volume platform.
      super.init();
    }

    getVideoElement() {
      // Vimeo's main player video lives inside `.vp-video`.
      return document.querySelector('.vp-video video')
        || document.querySelector('.vp-telecine video')
        || super.getVideoElement();
    }

    getVideoTitle() {
      const sel = 'h1[data-test-id="title"], .clip_info-header, [class*="ClipInfo_title"]';
      const el = document.querySelector(sel);
      return (el?.textContent || document.title || '').trim();
    }

    nextVideo() {
      const btn = document.querySelector('button[aria-label*="next" i], .next-button');
      if (btn && !btn.disabled) { btn.click(); return true; }
      return false;
    }

    previousVideo() {
      const btn = document.querySelector('button[aria-label*="previous" i], .prev-button');
      if (btn && !btn.disabled) { btn.click(); return true; }
      return false;
    }

    isAdPlaying() {
      // Vimeo doesn't run pre-roll on standard videos, but their OTT product
      // can. We expose a hook so users can configure custom ad selectors via
      // the generic selector store if needed.
      return false;
    }

    getDistractionSelectors() {
      return [
        '[data-test-id="comments"]',
        '[data-test-id="related-videos"]',
        '.related_videos',
      ];
    }
  }

  window.FocusFlow.VimeoAdapter = VimeoAdapter;
  window.FocusFlow.registerAdapter(VimeoAdapter);
})();
