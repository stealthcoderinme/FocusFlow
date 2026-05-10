/**
 * Storage layer. Wraps chrome.storage with promise-friendly helpers and a
 * domain-scoped key namespace so per-site preferences are isolated.
 *
 * Layout:
 *   - global settings        → chrome.storage.sync, key "ff:global"
 *   - per-domain settings    → chrome.storage.sync, key "ff:domain:<host>"
 *   - per-domain selectors   → chrome.storage.sync, key "ff:selectors:<host>"
 *
 * `sync` is preferred so settings follow the user across devices, but values
 * stay small (well under the 100KB sync quota).
 */
(function () {
  'use strict';

  const browserAPI = window.__FF_BROWSER__;
  const STORAGE_KEY_GLOBAL = 'ff:global';

  const DEFAULT_GLOBAL = Object.freeze({
    autoNext: false,
    autoNextDelaySeconds: 3,
    distractionFree: false,
    muteAds: true,
    volumeNormalize: false,
    targetLoudnessDb: -16,
    backwardJumpSeconds: 10,
    forwardJumpSeconds: 10,
    speedStep: 0.25,
    minSpeed: 0.5,
    maxSpeed: 3.0,
    showVisualCues: true,

    // Visibility handling — pause when the tab is hidden, surface a cue so the
    // user knows we paused them. Resume is user-initiated; we never auto-resume
    // on visibility change.
    pauseOnTabHidden: false,

    // Pomodoro nudge — opt-in. Off by default. Visible overlay, video pauses,
    // user dismisses to continue. No auto-resume.
    pomodoroEnabled: false,
    pomodoroIntervalMinutes: 25,
    pomodoroBreakMinutes: 5,

    // Keyboard debounce — minimum gap between repeated invocations of the SAME
    // shortcut. 0 means off. Useful for users with motor tremor or sticky keys.
    keyboardDebounceMs: 0,

    // Smooth-scroll the video into view when a chapter is clicked from the
    // popup. CSS-easing only — no synthetic events of any kind.
    scrollVideoIntoViewOnSeek: true,

    // IPAR — Intelligent Pause Detection & Assistive Resume.
    // Surfaces a visible "Resume" prompt when the platform pauses without a
    // user gesture. The user clicks/dwell-clicks/Enters to resume; nothing
    // resumes automatically.
    iparEnabled: false,

    // Dwell-click — hover-to-click for the extension's own UI elements
    // (popup controls, IPAR overlay, Pomodoro overlay). 0 disables.
    // Range: 0 or 200-2000 ms. Applied only to elements marked
    // [data-ff-dwell="true"] within the extension's own UI.
    dwellMs: 0,

    // Autopilot — end-to-end course completion engine.
    // Runs muted, skips non-video items, clicks Next/Continue automatically.
    autopilotEnabled: false,
    autopilotMute: true,
    autopilotMinDelayMs: 600,
    autopilotMaxDelayMs: 2200,
    autopilotSkipQuiz: true,
    autopilotMarkReadingComplete: true,
    keepAliveEnabled: true,
  });

  const DEFAULT_DOMAIN = Object.freeze({
    speed: 1.0,
    lastSeenAt: 0,
  });

  function domainKey(host) {
    return `ff:domain:${host}`;
  }
  function selectorsKey(host) {
    return `ff:selectors:${host}`;
  }

  // Promisify chrome.storage.sync.get / set / remove since older chromium
  // builds may still expose callback-only forms.
  function syncGet(keys) {
    return new Promise((resolve, reject) => {
      try {
        const result = browserAPI.storage.sync.get(keys, (data) => {
          if (browserAPI.runtime.lastError) {
            reject(browserAPI.runtime.lastError);
          } else {
            resolve(data);
          }
        });
        // Firefox returns a Promise directly; if so, prefer it.
        if (result && typeof result.then === 'function') {
          result.then(resolve, reject);
        }
      } catch (e) { reject(e); }
    });
  }

  function syncSet(items) {
    return new Promise((resolve, reject) => {
      try {
        const result = browserAPI.storage.sync.set(items, () => {
          if (browserAPI.runtime.lastError) {
            reject(browserAPI.runtime.lastError);
          } else {
            resolve();
          }
        });
        if (result && typeof result.then === 'function') {
          result.then(resolve, reject);
        }
      } catch (e) { reject(e); }
    });
  }

  const Storage = {
    DEFAULT_GLOBAL,
    DEFAULT_DOMAIN,

    async getGlobal() {
      const data = await syncGet(STORAGE_KEY_GLOBAL);
      return { ...DEFAULT_GLOBAL, ...(data[STORAGE_KEY_GLOBAL] || {}) };
    },

    async setGlobal(partial) {
      const current = await this.getGlobal();
      const next = { ...current, ...partial };
      await syncSet({ [STORAGE_KEY_GLOBAL]: next });
      return next;
    },

    async getDomain(host) {
      const key = domainKey(host);
      const data = await syncGet(key);
      return { ...DEFAULT_DOMAIN, ...(data[key] || {}) };
    },

    async setDomain(host, partial) {
      const key = domainKey(host);
      const current = await this.getDomain(host);
      const next = { ...current, ...partial, lastSeenAt: Date.now() };
      await syncSet({ [key]: next });
      return next;
    },

    async getSelectors(host) {
      const key = selectorsKey(host);
      const data = await syncGet(key);
      return data[key] || null;
    },

    async setSelectors(host, selectors) {
      const key = selectorsKey(host);
      await syncSet({ [key]: selectors });
      return selectors;
    },

    /**
     * Subscribe to changes. Callback receives (changes, areaName).
     * Returns an unsubscribe function.
     */
    onChange(callback) {
      const listener = (changes, area) => callback(changes, area);
      browserAPI.storage.onChanged.addListener(listener);
      return () => browserAPI.storage.onChanged.removeListener(listener);
    },
  };

  window.FocusFlow.Storage = Storage;
})();
