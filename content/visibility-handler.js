/**
 * VisibilityHandler — pause playback when the tab loses visibility.
 *
 * Design choices that matter:
 *
 *   1. We listen to `document.visibilitychange` and check `visibilityState`.
 *      We do NOT listen to `window.blur` — switching browser windows triggers
 *      blur but not a visibility change, and the user generally wants their
 *      music/lecture to keep playing while they answer a Slack ping in
 *      another window. Visibility hidden means the tab itself is no longer
 *      foregrounded (other tab activated, window minimised on some OSes).
 *
 *   2. On hidden: pause IF the user was playing AND we were the ones who
 *      paused (i.e. don't restart anything they had paused themselves). We
 *      record `_pausedByUs = true` so `visible` knows whether to show the
 *      cue.
 *
 *   3. On visible: we deliberately DO NOT auto-resume. The user pressed
 *      pause-by-leaving; pressing play-by-returning is their decision.
 *      A visual cue tells them "FocusFlow paused you — press play to resume"
 *      so they know what happened.
 *
 *   4. No synthetic delays. The cue appears immediately on return; the user
 *      acts when they're ready.
 */
(function () {
  'use strict';

  class VisibilityHandler {
    constructor({ controller }) {
      this.controller = controller;
      this._pausedByUs = false;
      this._enabled = false;
      this._onVisibilityChange = this._onVisibilityChange.bind(this);
    }

    setEnabled(enabled) {
      const next = !!enabled;
      if (next === this._enabled) return;
      this._enabled = next;
      if (next) {
        document.addEventListener('visibilitychange', this._onVisibilityChange);
      } else {
        document.removeEventListener('visibilitychange', this._onVisibilityChange);
        this._pausedByUs = false;
      }
    }

    _onVisibilityChange() {
      if (!this._enabled) return;

      // When autopilot is active, never pause — stealth handles visibility
      if (this.controller.autopilot && this.controller.autopilot.isActive) return;

      const adapter = this.controller.adapter;
      if (!adapter || !adapter.getVideoElement || !adapter.getVideoElement()) return;

      if (document.visibilityState === 'hidden') {
        // Only intervene if the video is actually playing. If it's already
        // paused (the user hit pause themselves before switching tabs) we
        // leave well alone.
        if (adapter.isPlaying()) {
          adapter.pause();
          this._pausedByUs = true;
        }
      } else if (document.visibilityState === 'visible') {
        // Show a cue ONLY if we were the cause of the pause. Don't pretend we
        // did something if the user paused before switching away.
        if (this._pausedByUs) {
          this.controller.cues.show('Paused — switched tabs', { durationMs: 2200 });
          this._pausedByUs = false;
        }
        // Intentionally no resume call here. User decides.
      }
    }

    destroy() {
      this.setEnabled(false);
    }
  }

  window.FocusFlow.VisibilityHandler = VisibilityHandler;
})();
