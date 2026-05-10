/**
 * IPAR — Intelligent Pause Detection & Assistive Resume.
 *
 * Detects when the host site pauses the video without a corresponding user
 * gesture, and surfaces a visible "Resume" prompt so the user can continue
 * with one click / one keypress / one dwell.
 *
 * What counts as a "passive pause":
 *   - The <video> emits `pause` event
 *   - AND no user gesture (click on play control, spacebar, k, our toggle-
 *     play shortcut) fired in the last GESTURE_WINDOW_MS
 *   - AND the video has not just ended (`ended` event fires `pause` too,
 *     and we don't want to prompt at the natural end of a video)
 *
 * Why this shape, not a pause-suppression hook:
 *   - The user is the one who decides to keep watching. The button click is
 *     the act that says "I'm still here." Without it, watch-time accrues
 *     while no one is engaged — which is the spoofing failure mode.
 *   - Screen reader users get an `aria-live="assertive"` announcement and
 *     focus on the Resume button, so the experience is: announcement →
 *     Enter → playing again. Two beats, deterministic.
 *   - Dwell-click users can hover the button to resume with no click.
 *
 * State machine:
 *   IDLE  →  (pause event, no recent gesture)  →  PROMPTING
 *   PROMPTING  →  (resume click / dwell / Enter)  →  IDLE (video plays)
 *   PROMPTING  →  (user manually presses play in player)  →  IDLE
 *   PROMPTING  →  (dismiss button)  →  IDLE (video stays paused)
 */
(function () {
  'use strict';

  const GESTURE_WINDOW_MS = 1500;
  const OVERLAY_ID = 'ff-ipar-overlay';

  class IPAR {
    constructor({ controller }) {
      this.controller = controller;
      this._enabled = false;
      this._lastGestureAt = 0;
      this._video = null;
      this._overlay = null;

      this._onPause = this._onPause.bind(this);
      this._onPlay = this._onPlay.bind(this);
      this._onEnded = this._onEnded.bind(this);
      this._onUserGesture = this._onUserGesture.bind(this);
    }

    setEnabled(enabled) {
      const next = !!enabled;
      if (next === this._enabled) return;
      this._enabled = next;
      if (next) {
        this._wire();
      } else {
        this._unwire();
        this._dismissOverlay({ silent: true });
      }
    }

    /**
     * Called externally on every video-changed so we re-bind to the new
     * <video> element.
     */
    rewire() {
      if (!this._enabled) return;
      this._unwireVideo();
      this._wireVideo();
    }

    /**
     * Mark a user gesture happened — called from the keyboard manager and
     * from popup-driven play/pause. Suppresses the prompt for any pause that
     * happens within GESTURE_WINDOW_MS afterward.
     */
    noteUserGesture() {
      this._lastGestureAt = performance.now();
    }

    /* ───────────────────────── wiring ───────────────────────────────────── */

    _wire() {
      this._wireVideo();
      // Listen at capture for clicks/keys anywhere on the page so we can
      // tell which pauses were user-initiated.
      window.addEventListener('click', this._onUserGesture, true);
      window.addEventListener('keydown', this._onUserGesture, true);
    }

    _unwire() {
      this._unwireVideo();
      window.removeEventListener('click', this._onUserGesture, true);
      window.removeEventListener('keydown', this._onUserGesture, true);
    }

    _wireVideo() {
      const v = this.controller.adapter.getVideoElement &&
                this.controller.adapter.getVideoElement();
      if (!v || v === this._video) return;
      this._video = v;
      v.addEventListener('pause', this._onPause);
      v.addEventListener('play', this._onPlay);
      v.addEventListener('ended', this._onEnded);
    }

    _unwireVideo() {
      if (!this._video) return;
      this._video.removeEventListener('pause', this._onPause);
      this._video.removeEventListener('play', this._onPlay);
      this._video.removeEventListener('ended', this._onEnded);
      this._video = null;
    }

    /* ───────────────────────── event handlers ───────────────────────────── */

    _onUserGesture(e) {
      // We only count "real" user gestures — a synthesized event won't have
      // isTrusted === true. This filters out any clicks we ourselves fire
      // (e.g., from the popup) so popup-driven pauses still count as "user
      // pressed pause" and don't prompt.
      if (!e.isTrusted) return;
      this.noteUserGesture();
    }

    _onPause() {
      if (!this._enabled) return;

      // When autopilot is active, silently resume — no overlay needed.
      // AntiPause handles this, so IPAR should just stay out of the way.
      if (this.controller.autopilot && this.controller.autopilot.isActive) return;

      // If the video JUST ended, the pause event right before/after `ended`
      // is natural — never prompt.
      if (this._video && this._video.ended) return;
      // If the user just clicked or pressed a key, treat the pause as
      // theirs.
      const sinceGesture = performance.now() - this._lastGestureAt;
      if (sinceGesture < GESTURE_WINDOW_MS) return;
      // If an ad is playing the platform may pause/play the content video
      // around the ad — skip prompting during ad transitions.
      if (this.controller.adapter.isAdPlaying &&
          this.controller.adapter.isAdPlaying()) return;
      // If the visibility handler paused us (tab hidden), it shows its own
      // cue on return. Don't double up.
      if (document.visibilityState === 'hidden') return;

      this._showOverlay();
    }

    _onPlay() {
      this._dismissOverlay({ silent: true });
    }

    _onEnded() {
      this._dismissOverlay({ silent: true });
    }

    /* ───────────────────────── overlay ──────────────────────────────────── */

    _showOverlay() {
      if (this._overlay) return;
      const Aria = window.FocusFlow.AriaHelper;

      const overlay = document.createElement('div');
      overlay.id = OVERLAY_ID;
      overlay.setAttribute('role', 'dialog');
      overlay.setAttribute('aria-modal', 'false');
      overlay.setAttribute('aria-labelledby', 'ff-ipar-title');
      overlay.setAttribute('data-ff-overlay', 'ipar');
      overlay.innerHTML = `
        <div class="ff-ipar-card">
          <h2 id="ff-ipar-title" class="ff-ipar-title">Player paused by site</h2>
          <p class="ff-ipar-body">
            The site paused playback. Resume?
          </p>
          <div class="ff-ipar-actions">
            <button type="button" class="ff-ipar-btn ff-ipar-btn-primary"
                    data-action="resume" data-ff-dwell="true">
              Resume
            </button>
            <button type="button" class="ff-ipar-btn ff-ipar-btn-secondary"
                    data-action="dismiss" data-ff-dwell="true">
              Stay paused
            </button>
          </div>
        </div>
      `;

      overlay.addEventListener('click', (e) => {
        const action = e.target?.dataset?.action;
        if (action === 'resume') {
          this.noteUserGesture();
          this._dismissOverlay();
          this.controller.adapter.play();
        } else if (action === 'dismiss') {
          this._dismissOverlay();
        }
      });

      // Attach dwell-click engine to this overlay if dwell is enabled.
      const dwellMs = this.controller.global.dwellMs || 0;
      if (dwellMs > 0 && window.FocusFlow.DwellClick) {
        const dwell = new window.FocusFlow.DwellClick({ dwellMs });
        dwell.setReducedMotion(Aria.prefersReducedMotion());
        dwell.attachRoot(overlay);
        overlay._ffDwell = dwell;
      }

      document.documentElement.appendChild(overlay);
      this._overlay = overlay;

      // Announce + focus the Resume button.
      Aria.announceAssertive('Player paused by site. Press Enter to resume.');
      const primary = overlay.querySelector('.ff-ipar-btn-primary');
      Aria.focusElement(primary);
    }

    _dismissOverlay({ silent = false } = {}) {
      if (!this._overlay) return;
      try { this._overlay._ffDwell?.detachRoot(); } catch (_) { /* ignore */ }
      this._overlay.remove();
      this._overlay = null;
      if (!silent) {
        window.FocusFlow.AriaHelper.announce('Resume prompt dismissed.');
      }
    }

    destroy() {
      this.setEnabled(false);
    }
  }

  window.FocusFlow.IPAR = IPAR;
})();
