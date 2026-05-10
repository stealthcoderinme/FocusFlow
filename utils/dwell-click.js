/**
 * DwellClick — hover-to-click for users who can't reliably click.
 *
 * Scope: only applied to elements explicitly opted in via
 * `data-ff-dwell="true"` (or programmatically via DwellClick.attach(el)).
 * We deliberately do NOT apply this globally to host-page elements — that
 * would synthesize clicks on third-party pages, which is exactly the
 * boundary we don't want to cross. This is the EXTENSION's UI only:
 *   - The popup primary controls
 *   - The IPAR "Resume" overlay
 *   - The Pomodoro overlay buttons
 *
 * Behavior:
 *   - Pointer enters element → start a progress ring animation
 *   - Pointer stays for `dwellMs` → fire the element's click() method
 *   - Pointer leaves before completion → cancel, hide ring
 *   - Disabled or missing setting → no-op, normal click still works
 *   - Keyboard focus also starts dwell — this matters for users using a
 *     head-tracker mouse or eye-gaze that emits focus rather than enter.
 *
 * The dwell time is per-instance configurable; the default comes from
 * storage.global.dwellMs.
 */
(function () {
  'use strict';

  const DWELL_ATTR = 'data-ff-dwell';
  const RING_CLASS = 'ff-dwell-ring';
  const ARMED_CLASS = 'ff-dwell-armed';

  class DwellClick {
    constructor({ dwellMs = 0 } = {}) {
      this._dwellMs = Math.max(0, Number(dwellMs) || 0);
      this._currentTarget = null;
      this._currentTimer = null;
      this._currentStartedAt = 0;
      this._ring = null;
      this._attached = false;
      this._reducedMotion = false;

      this._onEnter = this._onEnter.bind(this);
      this._onLeave = this._onLeave.bind(this);
      this._onClick = this._onClick.bind(this);
    }

    setDwellMs(ms) {
      this._dwellMs = Math.max(0, Number(ms) || 0);
    }

    setReducedMotion(reduced) {
      this._reducedMotion = !!reduced;
    }

    /**
     * Attach to a root container — we use event delegation so dynamically
     * added elements with [data-ff-dwell] work without re-binding.
     */
    attachRoot(root) {
      if (this._attached) this.detachRoot();
      this._root = root;
      root.addEventListener('pointerenter', this._onEnter, true);
      root.addEventListener('pointerleave', this._onLeave, true);
      root.addEventListener('focusin', this._onEnter, true);
      root.addEventListener('focusout', this._onLeave, true);
      // Cancel pending dwell if a real click lands first.
      root.addEventListener('click', this._onClick, true);
      this._attached = true;
    }

    detachRoot() {
      if (!this._attached || !this._root) return;
      this._root.removeEventListener('pointerenter', this._onEnter, true);
      this._root.removeEventListener('pointerleave', this._onLeave, true);
      this._root.removeEventListener('focusin', this._onEnter, true);
      this._root.removeEventListener('focusout', this._onLeave, true);
      this._root.removeEventListener('click', this._onClick, true);
      this._cancel();
      this._attached = false;
      this._root = null;
    }

    _isDwellTarget(el) {
      if (!el || !el.getAttribute) return false;
      // Walk up to check for the attribute on parents (e.g., the ring is
      // inside the button, but only the button is marked).
      let cur = el;
      while (cur && cur !== this._root) {
        if (cur.getAttribute(DWELL_ATTR) === 'true') return cur;
        cur = cur.parentElement;
      }
      return null;
    }

    _onEnter(e) {
      if (this._dwellMs <= 0) return;
      const target = this._isDwellTarget(e.target);
      if (!target) return;
      // If the same target re-fires (e.g., enter from focus then pointer),
      // don't restart the timer — let the original one run.
      if (target === this._currentTarget) return;
      this._cancel();
      this._currentTarget = target;
      this._currentStartedAt = performance.now();
      target.classList.add(ARMED_CLASS);
      if (!this._reducedMotion) this._showRing(target);
      this._currentTimer = setTimeout(() => this._fire(target), this._dwellMs);
    }

    _onLeave(e) {
      const target = this._isDwellTarget(e.target);
      if (!target) return;
      if (target !== this._currentTarget) return;
      // Don't cancel if focus is still inside (focusout fires before
      // focusin on the next element, but pointerleave on container can
      // be spurious for nested elements).
      if (document.activeElement === target) return;
      this._cancel();
    }

    _onClick(e) {
      // Real click landed — cancel any pending dwell on the same target so
      // we don't double-fire. Keep the click itself going through normally.
      const target = this._isDwellTarget(e.target);
      if (target && target === this._currentTarget) {
        this._cancel();
      }
    }

    _showRing(target) {
      // Inject a single SVG ring as a child of the target; the target needs
      // position: relative (set by CSS rule on .ff-dwell-armed).
      const ring = document.createElement('span');
      ring.className = RING_CLASS;
      ring.setAttribute('aria-hidden', 'true');
      ring.style.setProperty('--ff-dwell-duration', `${this._dwellMs}ms`);
      target.appendChild(ring);
      this._ring = ring;
    }

    _cancel() {
      if (this._currentTimer) {
        clearTimeout(this._currentTimer);
        this._currentTimer = null;
      }
      if (this._currentTarget) {
        this._currentTarget.classList.remove(ARMED_CLASS);
        this._currentTarget = null;
      }
      if (this._ring) {
        this._ring.remove();
        this._ring = null;
      }
    }

    _fire(target) {
      this._cancel();
      // Synthesize a click on the OWN-UI element. This is the extension's
      // own popup or overlay, not the host page.
      try {
        target.click();
      } catch (e) {
        console.warn('[FocusFlow] dwell click failed:', e);
      }
    }
  }

  window.FocusFlow.DwellClick = DwellClick;
})();
