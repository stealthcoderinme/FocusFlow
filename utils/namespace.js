/**
 * FocusFlow shared namespace.
 *
 * Content scripts in MV3 share an isolated world per frame. Files declared in
 * `content_scripts.js` execute in order in the same JS realm but cannot use
 * ES module imports (without dynamic import + web_accessible_resources, which
 * breaks ergonomics). We use a single namespace object on `window` to hang
 * classes/utilities off, and each module registers itself.
 *
 * Convention: every file that wants to expose something does
 *   window.FocusFlow.XYZ = ClassOrFn;
 *
 * The content-script.js entrypoint is the LAST file in the manifest list and
 * orchestrates the wiring.
 */
(function () {
  'use strict';

  if (window.FocusFlow) return; // idempotent

  window.FocusFlow = {
    version: '2.0.0',

    // Module slots (filled by individual files)
    Storage: null,
    KeyboardManager: null,
    VolumeNormalizer: null,
    ChapterExtractor: null,
    Humanize: null,
    BaseAdapter: null,
    GenericAdapter: null,
    YouTubeAdapter: null,
    VimeoAdapter: null,
    UdemyAdapter: null,
    CourseraAdapter: null,
    PlaybackController: null,
    VisualCues: null,
    AutopilotEngine: null,
    AntiPause: null,
    StealthInjector: null,

    // Registered adapter classes, ordered by selection priority (most specific first).
    _adapterRegistry: [],

    /**
     * Register a platform adapter. Adapters are tried in registration order;
     * the first one whose `static matches(location)` returns true wins.
     */
    registerAdapter(adapterClass) {
      if (!this._adapterRegistry.includes(adapterClass)) {
        this._adapterRegistry.push(adapterClass);
      }
    },

    /**
     * Find the best adapter for the current location, falling back to GenericAdapter.
     */
    selectAdapter(location = window.location) {
      for (const A of this._adapterRegistry) {
        try {
          if (typeof A.matches === 'function' && A.matches(location)) return A;
        } catch (e) {
          // A misbehaving adapter shouldn't crash detection.
          console.warn('[FocusFlow] Adapter match check failed:', A.name, e);
        }
      }
      return this.GenericAdapter;
    },

    // Lightweight pub/sub for in-page events (e.g. video changed, ad started).
    _listeners: new Map(),
    on(event, fn) {
      if (!this._listeners.has(event)) this._listeners.set(event, new Set());
      this._listeners.get(event).add(fn);
      return () => this._listeners.get(event)?.delete(fn);
    },
    emit(event, payload) {
      const set = this._listeners.get(event);
      if (!set) return;
      for (const fn of set) {
        try { fn(payload); } catch (e) { console.error('[FocusFlow] listener error:', e); }
      }
    },
  };
})();
