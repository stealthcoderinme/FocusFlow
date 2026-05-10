/**
 * VisualCues — small on-screen HUD for playback-rate changes, "Auto-Next
 * armed", "Ads muted", etc. We use a fixed-position element appended to the
 * document body so it floats over any player.
 *
 * Design goals:
 *   - Subtle: small, semi-transparent, auto-dismisses
 *   - Accessible: aria-live="polite" so screen readers announce changes
 *   - Non-blocking: pointer-events: none
 *
 * All styling is in content/styles.css under the .ff-cue / .ff-cue-* classes.
 */
(function () {
  'use strict';

  class VisualCues {
    constructor({ enabled = true } = {}) {
      this.enabled = enabled;
      this._el = null;
      this._hideTimer = null;
    }

    setEnabled(enabled) {
      this.enabled = !!enabled;
      if (!this.enabled && this._el) this._el.classList.remove('ff-cue-visible');
    }

    _ensure() {
      if (this._el) return this._el;
      const el = document.createElement('div');
      el.className = 'ff-cue';
      el.setAttribute('role', 'status');
      el.setAttribute('aria-live', 'polite');
      el.setAttribute('data-ff-overlay', 'visual-cue');
      document.documentElement.appendChild(el);
      this._el = el;
      return el;
    }

    show(text, { durationMs = 1400, variant = 'default', announce = true } = {}) {
      // Always announce to screen readers, even if visual cues are off — the
      // user may have disabled the visual flash but still want SR feedback.
      if (announce && window.FocusFlow.AriaHelper) {
        window.FocusFlow.AriaHelper.announce(text);
      }
      if (!this.enabled) return;
      const el = this._ensure();
      el.textContent = text;
      el.dataset.variant = variant;
      el.classList.add('ff-cue-visible');
      if (this._hideTimer) clearTimeout(this._hideTimer);
      this._hideTimer = setTimeout(() => {
        el.classList.remove('ff-cue-visible');
      }, durationMs);
    }

    destroy() {
      if (this._hideTimer) clearTimeout(this._hideTimer);
      this._el?.remove();
      this._el = null;
    }
  }

  window.FocusFlow.VisualCues = VisualCues;
})();
