/**
 * BaseAdapter — abstract platform adapter.
 *
 * Concrete adapters extend this and override the methods they can implement
 * for their platform. The PlaybackController calls these methods through a
 * stable interface, so adapter swaps are transparent.
 *
 * Lifecycle:
 *   1. PlaybackController creates an adapter instance per page load.
 *   2. adapter.init() is called once. Adapters should set up MutationObservers
 *      / SPA route listeners and emit 'video-changed' / 'ad-started' /
 *      'ad-ended' events via FocusFlow.emit().
 *   3. PlaybackController polls / listens for events to drive features.
 *   4. On page unload, adapter.destroy() is called.
 *
 * The base class implements sensible <video>-tag defaults that work for most
 * "vanilla" sites. Adapters override only what's platform-specific.
 */
(function () {
  'use strict';

  class BaseAdapter {
    static get name() { return 'base'; }

    /**
     * Override: return true if this adapter handles the given location.
     * Return false from BaseAdapter so it isn't auto-selected.
     */
    static matches(_location) { return false; }

    constructor() {
      this._observers = [];
      this._listeners = [];
      this._lastVideoSrc = null;
      this._adActive = false;
    }

    /* ───────────────────────────── lifecycle ─────────────────────────────── */

    init() {
      this._watchForVideoChanges();
    }

    destroy() {
      for (const obs of this._observers) {
        try { obs.disconnect(); } catch (_) { /* ignore */ }
      }
      this._observers = [];
      for (const { target, type, fn, opts } of this._listeners) {
        try { target.removeEventListener(type, fn, opts); } catch (_) { /* ignore */ }
      }
      this._listeners = [];
    }

    _addObserver(observer) {
      this._observers.push(observer);
      return observer;
    }

    _addListener(target, type, fn, opts) {
      target.addEventListener(type, fn, opts);
      this._listeners.push({ target, type, fn, opts });
    }

    /* ───────────────────────────── video element ─────────────────────────── */

    /**
     * Get the primary video element. Default: largest visible <video> on the page.
     * Subclasses can override with a more reliable selector.
     */
    getVideoElement() {
      const videos = Array.from(document.querySelectorAll('video'));
      if (!videos.length) return null;
      // Prefer videos that are actually playing or have non-zero size.
      const visible = videos.filter((v) => {
        const r = v.getBoundingClientRect();
        return r.width > 100 && r.height > 60;
      });
      const pool = visible.length ? visible : videos;
      pool.sort((a, b) => {
        const ar = a.getBoundingClientRect();
        const br = b.getBoundingClientRect();
        return (br.width * br.height) - (ar.width * ar.height);
      });
      return pool[0];
    }

    isPlaying() {
      const v = this.getVideoElement();
      if (!v) return false;
      return !v.paused && !v.ended && v.readyState > 2;
    }

    /**
     * Robust play: tries the video element's play() first. Many commercial
     * platforms (Udemy, some Vimeo embeds, video.js wrappers) intercept
     * direct video element control and either reject the play() promise or
     * pause it again immediately. We fall back to clicking the platform's
     * native play button if the video doesn't actually start playing within
     * a short window.
     */
    play() {
      const v = this.getVideoElement();
      if (!v) return;
      const promise = v.play();
      if (promise && typeof promise.catch === 'function') {
        promise.catch((err) => {
          // Direct play rejected (NotAllowedError or platform interception).
          // Fall back to clicking the native play button — which inherits
          // the platform's own play orchestration.
          if (!this.isPlaying()) this._clickNativeControl('play');
        });
      }
      // Also schedule a state check — sometimes play() resolves but the
      // platform's own logic pauses it again right after. The 350ms window
      // is generous enough for most loaders to settle.
      setTimeout(() => {
        if (!this.isPlaying()) this._clickNativeControl('play');
      }, 350);
    }

    pause() {
      const v = this.getVideoElement();
      if (!v) return;
      v.pause();
      // Same insurance: if pause() was a no-op (platform fights us), click
      // the native control.
      setTimeout(() => {
        if (this.isPlaying()) this._clickNativeControl('pause');
      }, 200);
    }

    togglePlay() { this.isPlaying() ? this.pause() : this.play(); }

    /**
     * Click the platform's native play/pause button. We use the same button
     * for both directions because virtually every platform's play/pause is a
     * single toggle button. Override `getNativePlayButton()` per-adapter to
     * give a precise selector; the default tries common heuristics.
     */
    _clickNativeControl(_intent) {
      const btn = this.getNativePlayButton && this.getNativePlayButton();
      if (btn && typeof btn.click === 'function') {
        try { btn.click(); } catch (_) { /* ignore */ }
      }
    }

    /** Override in adapters: return the platform's play/pause toggle button. */
    getNativePlayButton() { return null; }

    seekBy(seconds) {
      const v = this.getVideoElement();
      if (!v) return;
      v.currentTime = Math.max(0, Math.min((v.duration || Infinity), v.currentTime + seconds));
    }

    seekTo(seconds) {
      const v = this.getVideoElement();
      if (!v) return;
      v.currentTime = Math.max(0, seconds);
    }

    setPlaybackRate(rate) {
      const v = this.getVideoElement();
      if (!v) return;
      v.playbackRate = rate;
      // Some platforms (YouTube) override rate on internal events, so we set
      // defaultPlaybackRate too — when supported it sticks across video swaps.
      try { v.defaultPlaybackRate = rate; } catch (_) { /* ignore */ }
    }

    getPlaybackRate() {
      return this.getVideoElement()?.playbackRate || 1.0;
    }

    /* ───────────────────────────── playlist nav ──────────────────────────── */

    /** Override on platforms with playlists. Default: no-op. */
    nextVideo() { return false; }
    previousVideo() { return false; }
    hasPlaylist() { return false; }

    /* ───────────────────────────── ads & chapters ────────────────────────── */

    /** Override: return true if an ad is currently playing. */
    isAdPlaying() { return false; }

    /** Override: return Array<{ time, label }>. */
    getChapters() { return []; }

    /* ───────────────────────────── metadata ──────────────────────────────── */

    /** Override: return current video title. */
    getVideoTitle() {
      return document.title;
    }

    /** Override: return platform-specific identifier (e.g. YouTube video ID). */
    getVideoId() {
      const v = this.getVideoElement();
      return v?.currentSrc || v?.src || null;
    }

    /* ───────────────────────────── distraction-free ─────────────────────── */

    /**
     * Override: return CSS selectors of elements to hide in distraction-free
     * mode. Style application is centralized in PlaybackController so all
     * platforms get consistent behavior.
     */
    getDistractionSelectors() {
      return [];
    }

    /* ───────────────────────────── change detection ──────────────────────── */

    /**
     * Default video-change detection: poll the <video> element's currentSrc.
     * Subclasses with SPA frameworks should override with a route-aware listener.
     */
    _watchForVideoChanges() {
      const check = () => {
        const v = this.getVideoElement();
        const src = v?.currentSrc || v?.src || null;
        if (src && src !== this._lastVideoSrc) {
          this._lastVideoSrc = src;
          window.FocusFlow.emit('video-changed', {
            adapter: this.constructor.name,
            videoId: this.getVideoId(),
            title: this.getVideoTitle(),
          });
        }
      };
      // Poll lightly — the more event-driven subclasses don't need this fallback
      // and can disconnect it by overriding.
      const intervalId = setInterval(check, 1500);
      this._observers.push({ disconnect: () => clearInterval(intervalId) });
    }
  }

  window.FocusFlow.BaseAdapter = BaseAdapter;
})();
