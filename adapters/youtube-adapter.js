/**
 * YouTubeAdapter.
 *
 * Handles YouTube's SPA architecture, ad detection, playlist navigation,
 * and chapter extraction. The hard parts of YouTube are:
 *
 *   1. SPA navigation: YouTube fires `yt-navigate-finish` on the document
 *      whenever a new video page loads. We listen to this AND a MutationObserver
 *      on the player wrapper as a fallback.
 *
 *   2. Ad detection: the `.html5-video-player` element gains the class
 *      `ad-showing` (and optionally `ad-interrupting`) while ads play.
 *      MutationObserver on `class` attribute is reliable.
 *
 *   3. Auto-next on playlist end: when the video reaches its last few seconds,
 *      we click `.ytp-next-button` after a configurable delay. We refuse to
 *      do this during ads.
 *
 *   4. Volume rate persistence: YouTube resets playbackRate on navigation.
 *      We re-apply on each `video-changed` event in the controller layer.
 */
(function () {
  'use strict';

  const Base = window.FocusFlow.BaseAdapter;
  const ChapterExtractor = window.FocusFlow.ChapterExtractor;

  const VIDEO_PAGE_PATTERNS = [
    /^\/watch$/,           // standard
    /^\/shorts\//,
    /^\/live\//,
    /^\/embed\//,
  ];

  function isVideoPage(loc = window.location) {
    if (loc.hostname.endsWith('youtube.com') || loc.hostname === 'youtu.be') {
      return VIDEO_PAGE_PATTERNS.some((re) => re.test(loc.pathname));
    }
    return false;
  }

  class YouTubeAdapter extends Base {
    static get name() { return 'youtube'; }

    static matches(location) {
      const host = location.hostname;
      return host === 'www.youtube.com'
        || host === 'youtube.com'
        || host === 'm.youtube.com'
        || host === 'youtu.be'
        || host.endsWith('.youtube.com');
    }

    constructor() {
      super();
      this._playerEl = null;
      this._classObserver = null;
      this._playerObserver = null;
    }

    init() {
      // YouTube fires this on every SPA navigation (initial load + subsequent).
      this._addListener(document, 'yt-navigate-finish', () => this._onNavigation(), false);
      this._addListener(window, 'pageshow', () => this._onNavigation(), false);

      // Watch for the player element appearing in the DOM (it may not exist
      // at document_idle on cold loads).
      this._waitForPlayer();
      // Don't call super._watchForVideoChanges — yt-navigate-finish is a
      // strictly better signal for YouTube. (The base poll would still work
      // but we'd be doing duplicate work.)
    }

    _waitForPlayer() {
      const observer = new MutationObserver(() => {
        const player = document.querySelector('.html5-video-player');
        if (player && player !== this._playerEl) {
          this._playerEl = player;
          this._attachPlayerObservers();
          this._onNavigation();
        }
      });
      observer.observe(document.documentElement, { childList: true, subtree: true });
      this._addObserver(observer);

      // If player already exists, hook up immediately.
      const existing = document.querySelector('.html5-video-player');
      if (existing) {
        this._playerEl = existing;
        this._attachPlayerObservers();
        // Defer slightly so other modules have time to wire up.
        setTimeout(() => this._onNavigation(), 100);
      }
    }

    _attachPlayerObservers() {
      // Class-attribute observer for ad state.
      if (this._classObserver) this._classObserver.disconnect();
      this._classObserver = new MutationObserver(() => this._checkAdState());
      this._classObserver.observe(this._playerEl, { attributes: true, attributeFilter: ['class'] });
      this._addObserver(this._classObserver);
      this._checkAdState();
    }

    _checkAdState() {
      if (!this._playerEl) return;
      const adNow = this._playerEl.classList.contains('ad-showing')
        || this._playerEl.classList.contains('ad-interrupting');
      if (adNow !== this._adActive) {
        this._adActive = adNow;
        window.FocusFlow.emit(adNow ? 'ad-started' : 'ad-ended', {
          adapter: this.constructor.name,
        });
      }
    }

    _onNavigation() {
      if (!isVideoPage()) return;
      const v = this.getVideoElement();
      const id = this.getVideoId();
      if (id && id !== this._lastVideoSrc) {
        this._lastVideoSrc = id;
        // Microtask delay so YouTube finishes wiring up the new video.
        setTimeout(() => {
          window.FocusFlow.emit('video-changed', {
            adapter: this.constructor.name,
            videoId: id,
            title: this.getVideoTitle(),
            element: v,
          });
        }, 50);
      }
    }

    /* ───────────────────────── overrides ─────────────────────────────────── */

    getVideoElement() {
      // YouTube reuses the same <video> element across navigations on most pages.
      const player = this._playerEl || document.querySelector('.html5-video-player');
      const v = player?.querySelector('video') || document.querySelector('video.html5-main-video');
      return v || super.getVideoElement();
    }

    getVideoId() {
      try {
        const url = new URL(window.location.href);
        const v = url.searchParams.get('v');
        if (v) return v;
        // /shorts/<id> and /embed/<id>
        const m = url.pathname.match(/^\/(?:shorts|embed|live)\/([^/?#]+)/);
        if (m) return m[1];
        // youtu.be/<id>
        if (url.hostname === 'youtu.be') {
          const id = url.pathname.replace(/^\//, '').split('/')[0];
          if (id) return id;
        }
      } catch (_) { /* ignore */ }
      return super.getVideoId();
    }

    getVideoTitle() {
      const sel = 'h1.ytd-watch-metadata, h1.title.ytd-video-primary-info-renderer, ytd-watch-metadata h1';
      const el = document.querySelector(sel);
      return (el?.textContent || document.title || '').trim();
    }

    isAdPlaying() {
      return this._adActive;
    }

    /* ───────────────────────── playlist & navigation ─────────────────────── */

    hasPlaylist() {
      // A playlist exists if either the URL has a `list=` param OR the next
      // button on the player is enabled (chrome shows it as not disabled).
      const url = new URL(window.location.href);
      if (url.searchParams.has('list')) return true;
      const next = document.querySelector('.ytp-next-button');
      return !!(next && !next.classList.contains('ytp-button-disabled'));
    }

    nextVideo() {
      const btn = document.querySelector('.ytp-next-button');
      if (btn && !btn.classList.contains('ytp-button-disabled')) {
        btn.click();
        return true;
      }
      return false;
    }

    previousVideo() {
      const btn = document.querySelector('.ytp-prev-button');
      if (btn && !btn.classList.contains('ytp-button-disabled')) {
        btn.click();
        return true;
      }
      return false;
    }

    /* ───────────────────────── chapters ──────────────────────────────────── */

    getChapters() {
      return ChapterExtractor.extractForYouTube(document);
    }

    /* ───────────────────────── native controls ──────────────────────────── */

    getNativePlayButton() {
      // YouTube's play/pause toggle is .ytp-play-button. It exists on every
      // page that has the player and toggles based on current state.
      return document.querySelector('.ytp-play-button');
    }

    /* ───────────────────────── distraction-free ──────────────────────────── */

    getDistractionSelectors() {
      // The player itself, top bar, search, and chat must remain. Hide:
      //  - secondary column (Up Next / recommendations)
      //  - comments section
      //  - merch shelves
      //  - end-screen recommendations are already after the video, fine to leave
      return [
        '#secondary',                   // right rail with Up Next
        '#comments',                    // comments section
        'ytd-merch-shelf-renderer',
        'ytd-clip-creation-renderer',
        '#related',                     // mobile-style related rail
        'ytd-promoted-sparkles-web-renderer',
        // On the home page (no video), keep this neutral by not over-hiding.
      ];
    }
  }

  window.FocusFlow.YouTubeAdapter = YouTubeAdapter;
  window.FocusFlow.registerAdapter(YouTubeAdapter);
})();
