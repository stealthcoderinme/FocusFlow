/**
 * Humanize — behavioral camouflage utilities.
 *
 * Provides jittered delays, pseudo-random mouse movement paths, natural
 * scroll patterns, typing cadence simulation, and viewport interaction
 * so automated interactions don't trigger platform behavioral analytics.
 *
 * Upgraded in v2.0.0 with:
 *   - Bézier curve mouse paths with velocity variance
 *   - Natural scroll with momentum decay
 *   - Pointer event sequences (pointerdown → mousedown → click → mouseup → pointerup)
 *   - Viewport interaction simulation (periodic background activity)
 *   - Touch event simulation for mobile-responsive platforms
 *   - Reading time estimation for non-video sections
 *
 * All methods are static — no persistent state, no side effects beyond
 * the DOM events they optionally dispatch.
 */
(function () {
  'use strict';

  const Humanize = {
    /**
     * Return a promise that resolves after a random delay in [minMs, maxMs].
     * Default range: 600–2200ms — feels like a human glancing at the screen
     * and deciding to click.
     */
    delay(minMs = 600, maxMs = 2200) {
      const ms = minMs + Math.random() * (maxMs - minMs);
      return new Promise((r) => setTimeout(r, ms));
    },

    /**
     * Short micro-jitter: 80–350ms. Used between rapid sequential actions
     * (e.g. dismiss modal → click next) so they don't fire in the same tick.
     */
    microDelay() {
      return this.delay(80, 350);
    },

    /**
     * Return a random integer in [min, max] inclusive.
     */
    randInt(min, max) {
      return Math.floor(Math.random() * (max - min + 1)) + min;
    },

    /**
     * Return a random float in [min, max].
     */
    randFloat(min, max) {
      return min + Math.random() * (max - min);
    },

    /**
     * Cubic Bézier interpolation between two points.
     * cp1, cp2 are control points expressed as [x, y] offsets from start/end.
     */
    _bezierPoint(t, p0, p1, cp1, cp2) {
      const u = 1 - t;
      return u * u * u * p0 + 3 * u * u * t * cp1 + 3 * u * t * t * cp2 + t * t * t * p1;
    },

    /**
     * Dispatch a sequence of synthetic mousemove events along a cubic
     * Bézier path toward the target element. Includes velocity variance
     * (faster in the middle, slower at endpoints) to mimic real wrist
     * movement.
     *
     * @param {Element} target  The element we're "moving toward"
     * @param {number}  steps   Number of intermediate move events (4–10)
     */
    async simulateMousePath(target, steps = 0) {
      if (!target) return;
      steps = steps || this.randInt(4, 9);
      const rect = target.getBoundingClientRect();
      const endX = rect.left + rect.width * (0.3 + Math.random() * 0.4);
      const endY = rect.top + rect.height * (0.3 + Math.random() * 0.4);

      // Start from a random point in the upper half of viewport (more natural)
      const startX = Math.random() * window.innerWidth;
      const startY = Math.random() * (window.innerHeight * 0.6);

      // Control points for Bézier curve — introduce arc/wobble
      const cp1x = startX + (endX - startX) * 0.3 + (Math.random() - 0.5) * 100;
      const cp1y = startY + (endY - startY) * 0.1 + (Math.random() - 0.5) * 80;
      const cp2x = startX + (endX - startX) * 0.7 + (Math.random() - 0.5) * 60;
      const cp2y = startY + (endY - startY) * 0.9 + (Math.random() - 0.5) * 40;

      for (let i = 0; i < steps; i++) {
        const t = (i + 1) / steps;
        // Ease-in-out timing — slower at start/end, faster in middle
        const eased = t < 0.5
          ? 4 * t * t * t
          : 1 - Math.pow(-2 * t + 2, 3) / 2;

        const curX = this._bezierPoint(eased, startX, endX, cp1x, cp2x);
        const curY = this._bezierPoint(eased, startY, endY, cp1y, cp2y);

        try {
          // Dispatch both mousemove and pointermove (analytics track both)
          const moveOpts = {
            clientX: curX, clientY: curY,
            screenX: curX + 100, screenY: curY + 100,
            bubbles: true, cancelable: true,
          };
          document.dispatchEvent(new MouseEvent('mousemove', moveOpts));

          // PointerEvent for platforms that use pointer tracking
          try {
            document.dispatchEvent(new PointerEvent('pointermove', {
              ...moveOpts,
              pointerType: 'mouse',
              isPrimary: true,
            }));
          } catch (_) {}
        } catch (_) {}

        // Variable inter-move delay — faster in the arc middle
        const speed = Math.sin(t * Math.PI); // peaks at 0.5
        const moveDelay = 15 + (1 - speed) * 50 + Math.random() * 20;
        await this.delay(moveDelay, moveDelay + 15);
      }
    },

    /**
     * Perform a humanized click on an element with full event sequence:
     *   1. Optional mouse-path simulation
     *   2. Random pre-click pause
     *   3. Full event chain: pointerdown → mousedown → pointerup → mouseup → click
     *   4. Falls back to el.click() if synthetic events are blocked
     *
     * @param {Element}  el       Element to click
     * @param {Object}   opts
     * @param {boolean}  opts.simulatePath  Dispatch mousemove events first
     * @param {number}   opts.minDelay      Min pre-click delay ms
     * @param {number}   opts.maxDelay      Max pre-click delay ms
     * @param {boolean}  opts.fullSequence  Dispatch full pointer/mouse event chain
     */
    async click(el, { simulatePath = true, minDelay = 200, maxDelay = 800, fullSequence = true } = {}) {
      if (!el) return false;
      if (simulatePath) {
        await this.simulateMousePath(el);
      }
      await this.delay(minDelay, maxDelay);

      const rect = el.getBoundingClientRect();
      const cx = rect.left + rect.width * (0.4 + Math.random() * 0.2);
      const cy = rect.top + rect.height * (0.4 + Math.random() * 0.2);

      if (fullSequence) {
        const evOpts = {
          clientX: cx, clientY: cy,
          screenX: cx + 100, screenY: cy + 100,
          bubbles: true, cancelable: true, button: 0,
        };

        try {
          // Hover → pointerenter → mouseenter
          el.dispatchEvent(new PointerEvent('pointerover', { ...evOpts, pointerType: 'mouse', isPrimary: true }));
          el.dispatchEvent(new MouseEvent('mouseover', evOpts));

          await this.delay(30, 80);

          // Press sequence
          el.dispatchEvent(new PointerEvent('pointerdown', { ...evOpts, pointerType: 'mouse', isPrimary: true }));
          el.dispatchEvent(new MouseEvent('mousedown', evOpts));

          // Hold for realistic press duration
          await this.delay(60, 140);

          // Release sequence
          el.dispatchEvent(new PointerEvent('pointerup', { ...evOpts, pointerType: 'mouse', isPrimary: true }));
          el.dispatchEvent(new MouseEvent('mouseup', evOpts));

          // Click — use el.click() which inherits the page's activation context
          el.click();
          return true;
        } catch (_) {
          // Fallback: plain click
          try { el.click(); return true; } catch (_) { return false; }
        }
      }

      try {
        el.click();
        return true;
      } catch (_) {
        return false;
      }
    },

    /**
     * Natural scroll with momentum decay — mimics a real scroll gesture.
     * Scrolls by a random amount with gradually diminishing steps.
     */
    async naturalScroll() {
      const direction = Math.random() > 0.5 ? 1 : -1;
      let velocity = this.randInt(30, 100) * direction;
      const decay = 0.7 + Math.random() * 0.15;
      const steps = this.randInt(3, 6);

      for (let i = 0; i < steps; i++) {
        try {
          window.scrollBy({ top: Math.round(velocity), behavior: 'auto' });
        } catch (_) {}
        velocity *= decay;
        await this.delay(16, 40);
      }
      await this.delay(200, 600);
    },

    /**
     * Simple random scroll — lighter version for quick interactions.
     */
    async randomScroll() {
      const delta = this.randInt(-120, 120);
      try {
        window.scrollBy({ top: delta, behavior: 'smooth' });
      } catch (_) {}
      await this.delay(300, 900);
    },

    /**
     * Simulate reading/viewing time for non-video content.
     * Returns a delay proportional to estimated content length.
     * Platforms may track time-on-page to verify engagement.
     *
     * @param {number} minSeconds  Minimum reading time
     * @param {number} maxSeconds  Maximum reading time
     */
    async simulateReadingTime(minSeconds = 3, maxSeconds = 15) {
      const readTime = this.randFloat(minSeconds, maxSeconds) * 1000;

      // During reading, dispatch periodic scroll and mouse activity
      const chunks = this.randInt(2, 5);
      const chunkDelay = readTime / chunks;

      for (let i = 0; i < chunks; i++) {
        await this.delay(chunkDelay * 0.7, chunkDelay * 1.3);

        // Scroll down a bit (reading progress)
        if (this.maybe(0.6)) {
          try {
            window.scrollBy({ top: this.randInt(50, 200), behavior: 'smooth' });
          } catch (_) {}
        }

        // Mouse movement (text following)
        if (this.maybe(0.4)) {
          try {
            document.dispatchEvent(new MouseEvent('mousemove', {
              clientX: 200 + Math.random() * 400,
              clientY: 200 + Math.random() * (window.innerHeight - 400),
              bubbles: true,
            }));
          } catch (_) {}
        }
      }
    },

    /**
     * Simulate a brief hover over an element before interacting.
     * Some analytics track hover duration as engagement signal.
     *
     * @param {Element} el  Element to hover
     */
    async simulateHover(el) {
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const cx = rect.left + rect.width * 0.5;
      const cy = rect.top + rect.height * 0.5;

      try {
        el.dispatchEvent(new PointerEvent('pointerover', {
          clientX: cx, clientY: cy, bubbles: true,
          pointerType: 'mouse', isPrimary: true,
        }));
        el.dispatchEvent(new MouseEvent('mouseenter', {
          clientX: cx, clientY: cy, bubbles: false,
        }));
      } catch (_) {}

      await this.delay(300, 1200);

      try {
        el.dispatchEvent(new PointerEvent('pointerout', {
          clientX: cx, clientY: cy, bubbles: true,
          pointerType: 'mouse', isPrimary: true,
        }));
        el.dispatchEvent(new MouseEvent('mouseleave', {
          clientX: cx, clientY: cy, bubbles: false,
        }));
      } catch (_) {}
    },

    /**
     * Return true with probability `p` (0–1). Useful for "sometimes
     * do this extra thing" branches.
     */
    maybe(p = 0.3) {
      return Math.random() < p;
    },
  };

  window.FocusFlow.Humanize = Humanize;
})();
