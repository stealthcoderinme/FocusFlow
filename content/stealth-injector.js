/**
 * stealth-injector.js — Content-script bridge for page-world stealth shim
 * and Web Worker timer bypass.
 *
 * Manages two stealth layers:
 *
 *   1. Page-world script (stealth-page.js) — injected into MAIN world via
 *      <script src> from web_accessible_resources. Overrides visibility,
 *      focus, timing, intersection, and analytics APIs.
 *
 *   2. Web Worker (stealth-worker.js) — dedicated worker that provides
 *      reliable tick events immune to Chrome's background tab throttling.
 *      The content script's poll loops can piggyback on these ticks.
 *
 * The stealth shim is gated on a data attribute on <html>:
 *   data-ff-autopilot-stealth — present = overrides active
 *
 * Exposes enable()/disable()/isActive()/onWorkerTick() on FocusFlow namespace.
 */
(function () {
  'use strict';

  const STEALTH_ATTR = 'data-ff-autopilot-stealth';
  let _pageScriptInjected = false;
  let _worker = null;
  let _workerTickCallbacks = [];

  /* ─────────────────────── page-world injection ──────────────────────── */

  function injectPageScript() {
    if (_pageScriptInjected) return;
    try {
      const script = document.createElement('script');
      const browserAPI = window.__FF_BROWSER__;
      script.src = browserAPI.runtime.getURL('content/stealth-page.js');
      // Use a generic attribute name that doesn't scream "extension"
      script.dataset.init = 'viewport';
      (document.head || document.documentElement).appendChild(script);
      script.onload = () => {
        try { script.remove(); } catch (_) {}
      };
      script.onerror = () => {
        try { script.remove(); } catch (_) {}
      };
      _pageScriptInjected = true;
    } catch (e) {
      // Silently fail — stealth is a best-effort feature
    }
  }

  /* ─────────────────────── web worker management ─────────────────────── */

  function startWorker() {
    if (_worker) return;
    try {
      const browserAPI = window.__FF_BROWSER__;
      const workerUrl = browserAPI.runtime.getURL('content/stealth-worker.js');
      _worker = new Worker(workerUrl);

      _worker.onmessage = (e) => {
        const msg = e.data;
        if (!msg) return;
        if (msg.type === 'tick') {
          // Dispatch to all registered tick callbacks
          for (const cb of _workerTickCallbacks) {
            try { cb(msg.timestamp); } catch (_) {}
          }
        }
      };

      _worker.onerror = () => {
        // Worker failed to load — not critical, fall back to regular timers
        _worker = null;
      };

      // Start ticking at autopilot poll rate
      _worker.postMessage({ type: 'start', intervalMs: 1500 });
    } catch (_) {
      _worker = null;
    }
  }

  function stopWorker() {
    if (!_worker) return;
    try {
      _worker.postMessage({ type: 'stop' });
      _worker.terminate();
    } catch (_) {}
    _worker = null;
  }

  /* ─────────────────────── public API ────────────────────────────────── */

  const StealthInjector = {
    /**
     * Enable stealth mode — inject page-world shim, start worker,
     * set activation attribute.
     */
    enable() {
      injectPageScript();
      startWorker();
      document.documentElement.setAttribute(STEALTH_ATTR, '');
    },

    /**
     * Disable stealth mode — remove activation attribute, stop worker.
     * The page-world shim stays loaded but becomes a no-op.
     */
    disable() {
      document.documentElement.removeAttribute(STEALTH_ATTR);
      stopWorker();
    },

    /**
     * Check if stealth is currently active.
     */
    isActive() {
      return document.documentElement.hasAttribute(STEALTH_ATTR);
    },

    /**
     * Register a callback to be called on each worker tick.
     * Returns an unsubscribe function.
     *
     * @param {Function} cb  Called with timestamp on each tick
     * @returns {Function}   Unsubscribe function
     */
    onWorkerTick(cb) {
      _workerTickCallbacks.push(cb);
      return () => {
        _workerTickCallbacks = _workerTickCallbacks.filter(fn => fn !== cb);
      };
    },

    /**
     * Check if the worker is alive and responding.
     * @returns {Promise<boolean>}
     */
    async isWorkerAlive() {
      if (!_worker) return false;
      return new Promise((resolve) => {
        const timeout = setTimeout(() => resolve(false), 2000);
        const handler = (e) => {
          if (e.data?.type === 'pong') {
            clearTimeout(timeout);
            _worker.removeEventListener('message', handler);
            resolve(true);
          }
        };
        _worker.addEventListener('message', handler);
        _worker.postMessage({ type: 'ping' });
      });
    },
  };

  window.FocusFlow.StealthInjector = StealthInjector;
})();
