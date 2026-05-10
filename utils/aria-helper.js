/**
 * AriaHelper — utilities for screen-reader announcements and focus management.
 *
 * We maintain TWO singleton live regions appended to <html>:
 *   - polite  (aria-live="polite")  for non-urgent state changes (speed, volume)
 *   - assertive (aria-live="assertive") for events the user needs to know
 *     about right now (passive pauses, break nudges)
 *
 * Why two: assertive announcements interrupt whatever the screen reader is
 * currently saying; polite ones queue. Misusing assertive is a known a11y
 * anti-pattern (it talks over the user's own navigation), so it's reserved
 * for things the user genuinely needs to react to.
 *
 * Implementation note: we set the same text twice with a clear in between for
 * cases where the same message fires consecutively — screen readers
 * deduplicate identical text in a live region, so without the clear, a second
 * "Speed 1.5x" announcement after the first wouldn't be heard. The 50ms gap
 * is enough for the reader to register the change without being noticeable.
 */
(function () {
  'use strict';

  const POLITE_ID = 'ff-aria-live-polite';
  const ASSERTIVE_ID = 'ff-aria-live-assertive';

  function ensureRegion(id, level) {
    let el = document.getElementById(id);
    if (el) return el;
    el = document.createElement('div');
    el.id = id;
    el.setAttribute('aria-live', level);
    el.setAttribute('aria-atomic', 'true');
    el.setAttribute('role', 'status');
    // Visually hidden but readable by AT — standard sr-only pattern.
    Object.assign(el.style, {
      position: 'absolute',
      width: '1px',
      height: '1px',
      padding: '0',
      margin: '-1px',
      overflow: 'hidden',
      clip: 'rect(0, 0, 0, 0)',
      whiteSpace: 'nowrap',
      border: '0',
    });
    document.documentElement.appendChild(el);
    return el;
  }

  const AriaHelper = {
    /**
     * Announce a message via the polite live region. Use for state changes
     * the user doesn't need to drop everything for.
     */
    announce(text) {
      const el = ensureRegion(POLITE_ID, 'polite');
      this._announceTo(el, text);
    },

    /**
     * Announce via the assertive region. Use sparingly — for events the user
     * must know about (passive pause, break nudge appearing).
     */
    announceAssertive(text) {
      const el = ensureRegion(ASSERTIVE_ID, 'assertive');
      this._announceTo(el, text);
    },

    _announceTo(el, text) {
      // Clear-then-set so identical consecutive messages fire.
      el.textContent = '';
      // Microtask is enough; some readers need a frame though, so we use
      // a short timeout to be safe.
      setTimeout(() => { el.textContent = text; }, 50);
    },

    /**
     * Move keyboard focus to an element if possible. Returns true if the
     * element accepted focus.
     */
    focusElement(el) {
      if (!el || typeof el.focus !== 'function') return false;
      try {
        el.focus({ preventScroll: false });
        return document.activeElement === el;
      } catch (_) {
        return false;
      }
    },

    /**
     * Returns true if the user has prefers-reduced-motion set. Modules use
     * this to skip animations and easings.
     */
    prefersReducedMotion() {
      try {
        return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      } catch (_) {
        return false;
      }
    },

    destroy() {
      document.getElementById(POLITE_ID)?.remove();
      document.getElementById(ASSERTIVE_ID)?.remove();
    },
  };

  window.FocusFlow.AriaHelper = AriaHelper;
})();
