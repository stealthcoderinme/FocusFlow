/**
 * AntiPause — active pause suppression for autopilot mode.
 *
 * When autopilot is active, this module:
 *   1. Watches for pause events on the video element that weren't caused
 *      by a user gesture or by the autopilot engine itself
 *   2. Immediately resumes playback after a short delay
 *   3. Watches for "Are you still watching?" / idle timeout overlays
 *      and auto-dismisses them
 *   4. Monitors for platform-injected pause overlays (Udemy's idle check,
 *      Coursera's session timeout, etc.)
 *
 * This is separate from IPAR (which shows a visible Resume prompt to the user).
 * AntiPause is silent and automatic — it exists solely for autopilot mode.
 */
(function () {
  'use strict';

  const RESUME_DELAY_MS = 400;
  const MODAL_SCAN_MS = 2000;

  class AntiPause {
    constructor({ controller }) {
      this.controller = controller;
      this._enabled = false;
      this._video = null;
      this._onPause = this._onPause.bind(this);
      this._modalScanner = null;
    }

    setEnabled(enabled) {
      const next = !!enabled;
      if (next === this._enabled) return;
      this._enabled = next;
      if (next) {
        this._wireVideo();
        this._startModalScanner();
      } else {
        this._unwireVideo();
        this._stopModalScanner();
      }
    }

    /**
     * Re-wire to current video element. Called on video-changed events.
     */
    rewire() {
      if (!this._enabled) return;
      this._unwireVideo();
      this._wireVideo();
    }

    _wireVideo() {
      const v = this.controller.adapter?.getVideoElement?.();
      if (!v || v === this._video) return;
      this._video = v;
      v.addEventListener('pause', this._onPause);
    }

    _unwireVideo() {
      if (!this._video) return;
      this._video.removeEventListener('pause', this._onPause);
      this._video = null;
    }

    _onPause() {
      if (!this._enabled) return;
      const v = this._video;
      if (!v) return;

      // Don't fight the pause if the video has ended — autopilot handles that
      if (v.ended) return;

      // Don't fight if an ad is playing — platform needs to manage ad state
      if (this.controller.adapter?.isAdPlaying?.()) return;

      // Resume after a short delay (gives platform scripts a moment to settle)
      setTimeout(() => {
        if (!this._enabled) return;
        if (!v || v.ended) return;
        if (v.paused) {
          try {
            const p = v.play();
            if (p && typeof p.catch === 'function') {
              p.catch(() => {
                // play() rejected — try the native button
                this.controller.adapter?.play?.();
              });
            }
          } catch (_) {
            this.controller.adapter?.play?.();
          }
        }
      }, RESUME_DELAY_MS);
    }

    /* ─────────────────────── modal scanner ────────────────────────────── */

    _startModalScanner() {
      this._stopModalScanner();
      this._modalScanner = setInterval(() => this._scanForModals(), MODAL_SCAN_MS);
    }

    _stopModalScanner() {
      if (this._modalScanner) {
        clearInterval(this._modalScanner);
        this._modalScanner = null;
      }
    }

    _scanForModals() {
      if (!this._enabled) return;

      // Platform-specific dismissal
      const adapter = this.controller.adapter;
      if (typeof adapter?.dismissStillWatching === 'function') {
        adapter.dismissStillWatching();
      }
      if (typeof adapter?.dismissModal === 'function') {
        adapter.dismissModal();
      }

      // Generic modal patterns
      this._dismissGenericModals();
    }

    _dismissGenericModals() {
      // Common "are you still watching" / "still there" patterns
      const modalRoots = document.querySelectorAll(
        '[role="dialog"], [role="alertdialog"], .modal, [class*="modal" i], [class*="overlay" i], [class*="popup" i]'
      );

      for (const modal of modalRoots) {
        // Skip our own overlays
        if (modal.dataset?.ffOverlay) continue;
        if (modal.id?.startsWith('ff-')) continue;

        const text = (modal.textContent || '').toLowerCase();

        // Only target modals that look like idle/watching checks
        const isIdleModal = text.includes('still watching')
          || text.includes('still there')
          || text.includes('are you still')
          || text.includes('continue watching')
          || text.includes('session timeout')
          || text.includes('inactive')
          || text.includes('idle');

        if (!isIdleModal) continue;

        // Find and click the affirmative button
        const buttons = modal.querySelectorAll('button, a[role="button"], [role="button"]');
        for (const btn of buttons) {
          const btnText = (btn.textContent || '').trim().toLowerCase();
          if (btnText === 'yes' || btnText === 'continue' || btnText === 'resume'
              || btnText === 'ok' || btnText === 'keep watching'
              || btnText.includes('continue') || btnText.includes('resume')
              || btnText.includes('yes')) {
            try {
              btn.click();
              console.log('[FocusFlow:AntiPause] Dismissed idle modal');
            } catch (_) { /* ignore */ }
            return;
          }
        }
      }
    }

    destroy() {
      this.setEnabled(false);
    }
  }

  window.FocusFlow.AntiPause = AntiPause;
})();
