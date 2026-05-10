/**
 * PomodoroNudge — periodic break suggestion.
 *
 * How it works:
 *
 *   - Disabled by default. User opts in from the popup or options page.
 *   - When enabled, a timer counts down from `pomodoroIntervalMinutes` of
 *     ACTIVE PLAYBACK time. We don't count time while the video is paused
 *     or while the tab is hidden — pomodoro should reflect study time, not
 *     wall-clock.
 *   - When the timer fires: pause the video, show a prominent overlay with
 *     a "Take a break" message and a Resume button. The break length shown
 *     is `pomodoroBreakMinutes`, but we don't enforce it — there's no auto-
 *     resume timer. The user clicks Resume when they're ready.
 *   - Clicking Resume dismisses the overlay and restarts the interval. The
 *     video is NOT auto-played; the user presses play themselves (or the
 *     normal toggle-play shortcut).
 *
 * Why this shape:
 *   - Visible: user sees exactly when and why playback paused.
 *   - Consent-based: opt-in setting, dismissible overlay, no hidden timing.
 *   - User-controlled resume: same model as the visibility handler.
 */
(function () {
  'use strict';

  const OVERLAY_ID = 'ff-pomodoro-overlay';

  class PomodoroNudge {
    constructor({ controller }) {
      this.controller = controller;
      this._enabled = false;
      this._intervalMs = 25 * 60 * 1000;
      this._breakMinutes = 5;
      this._elapsedActiveMs = 0;
      this._lastTickAt = 0;
      this._tickTimer = null;
      this._overlay = null;
    }

    configure({ enabled, intervalMinutes, breakMinutes }) {
      this._intervalMs = Math.max(1, intervalMinutes) * 60 * 1000;
      this._breakMinutes = Math.max(1, breakMinutes);
      this.setEnabled(enabled);
    }

    setEnabled(enabled) {
      const next = !!enabled;
      if (next === this._enabled) return;
      this._enabled = next;
      if (next) {
        this._elapsedActiveMs = 0;
        this._startTicking();
      } else {
        this._stopTicking();
        this._dismissOverlay();
      }
    }

    /* ───────────────────────── timer loop ────────────────────────────────── */

    _startTicking() {
      this._stopTicking();
      this._lastTickAt = performance.now();
      this._tickTimer = setInterval(() => this._tick(), 1000);
    }

    _stopTicking() {
      if (this._tickTimer) {
        clearInterval(this._tickTimer);
        this._tickTimer = null;
      }
    }

    _tick() {
      if (!this._enabled) return;
      // Don't count time while the overlay is up — it would re-fire on dismiss.
      if (this._overlay) return;

      const now = performance.now();
      const dt = now - this._lastTickAt;
      this._lastTickAt = now;

      const adapter = this.controller.adapter;
      const isVisible = document.visibilityState === 'visible';
      const isPlaying = adapter && adapter.isPlaying && adapter.isPlaying();

      // Only accumulate study time when the video is actually playing AND
      // the user is looking at the page. Background playback or paused
      // playback shouldn't burn the timer.
      if (isVisible && isPlaying) {
        this._elapsedActiveMs += dt;
      }

      if (this._elapsedActiveMs >= this._intervalMs) {
        this._fireBreak();
      }
    }

    _fireBreak() {
      this._elapsedActiveMs = 0;
      const adapter = this.controller.adapter;
      if (adapter && adapter.isPlaying && adapter.isPlaying()) {
        adapter.pause();
      }
      this._showOverlay();
    }

    /* ───────────────────────── overlay UI ────────────────────────────────── */

    _showOverlay() {
      this._dismissOverlay(); // safety
      const Aria = window.FocusFlow.AriaHelper;
      const overlay = document.createElement('div');
      overlay.id = OVERLAY_ID;
      overlay.setAttribute('role', 'dialog');
      overlay.setAttribute('aria-modal', 'false');
      overlay.setAttribute('aria-labelledby', 'ff-pomodoro-title');
      overlay.setAttribute('data-ff-overlay', 'pomodoro');
      overlay.innerHTML = `
        <div class="ff-pomodoro-card">
          <div class="ff-pomodoro-icon" aria-hidden="true">⏸</div>
          <h2 id="ff-pomodoro-title" class="ff-pomodoro-title">Time for a break</h2>
          <p class="ff-pomodoro-body">
            You've been studying for ${this._intervalMs / 60000} minutes.
            Suggested break: ${this._breakMinutes} minutes. Stretch, hydrate,
            rest your eyes.
          </p>
          <div class="ff-pomodoro-actions">
            <button type="button" class="ff-pomodoro-btn ff-pomodoro-btn-primary"
                    data-action="resume" data-ff-dwell="true">Done — back to studying</button>
            <button type="button" class="ff-pomodoro-btn ff-pomodoro-btn-secondary"
                    data-action="snooze" data-ff-dwell="true">Snooze 5 min</button>
            <button type="button" class="ff-pomodoro-btn ff-pomodoro-btn-tertiary"
                    data-action="disable" data-ff-dwell="true">Turn off Pomodoro</button>
          </div>
        </div>
      `;

      overlay.addEventListener('click', (e) => {
        const action = e.target?.dataset?.action;
        if (!action) return;
        if (action === 'resume') {
          this._dismissOverlay();
        } else if (action === 'snooze') {
          this._elapsedActiveMs = Math.max(0, this._intervalMs - 5 * 60 * 1000);
          this._dismissOverlay();
        } else if (action === 'disable') {
          this._dismissOverlay();
          // Persist the change so it sticks across reloads.
          window.FocusFlow.Storage.setGlobal({ pomodoroEnabled: false });
          this.setEnabled(false);
        }
      });

      // Wire dwell-click if the user has it enabled.
      const dwellMs = this.controller.global.dwellMs || 0;
      if (dwellMs > 0 && window.FocusFlow.DwellClick) {
        const dwell = new window.FocusFlow.DwellClick({ dwellMs });
        if (Aria) dwell.setReducedMotion(Aria.prefersReducedMotion());
        dwell.attachRoot(overlay);
        overlay._ffDwell = dwell;
      }

      document.documentElement.appendChild(overlay);
      this._overlay = overlay;

      // Announce to screen readers.
      if (Aria) {
        Aria.announceAssertive(
          `Time for a break. You have studied for ${this._intervalMs / 60000} minutes. Suggested break: ${this._breakMinutes} minutes.`
        );
      }

      // Focus the primary button for keyboard users.
      const primary = overlay.querySelector('.ff-pomodoro-btn-primary');
      if (primary) primary.focus();
    }

    _dismissOverlay() {
      if (this._overlay) {
        try { this._overlay._ffDwell?.detachRoot(); } catch (_) { /* ignore */ }
        this._overlay.remove();
        this._overlay = null;
      }
      // Restart the active-time accumulator on dismissal so the next interval
      // starts cleanly from this moment.
      this._lastTickAt = performance.now();
    }

    destroy() {
      this._stopTicking();
      this._dismissOverlay();
    }
  }

  window.FocusFlow.PomodoroNudge = PomodoroNudge;
})();
