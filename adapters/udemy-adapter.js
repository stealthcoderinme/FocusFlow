/**
 * UdemyAdapter — platform adapter for udemy.com.
 *
 * Udemy's course player is a React SPA using video.js under the hood.
 * Key DOM signals:
 *   - Video element lives inside `.vjs-tech` or `video[data-purpose]`
 *   - Curriculum sidebar: `[data-purpose="curriculum-section-container"]`
 *   - Current item marker: `[aria-current="true"]` or `.curriculum-item--is-current`
 *   - Non-video items: reading assignments, quizzes, coding exercises
 *   - Next button: `[data-purpose="go-to-next"]` or `a[data-purpose="next-lecture"]`
 *   - "Mark as complete" / "Complete and continue": various selectors
 *   - "Are you still watching?" modal
 *   - Reading material pages have no <video> element
 *
 * Autopilot integration:
 *   - isNonVideoSection() returns true when the current curriculum item
 *     is text/quiz/exercise (no playable video)
 *   - getNextButton() returns the "Next" / "Continue" / "Complete" element
 *   - getCompleteButton() returns "Mark as complete" if visible
 *   - dismissStillWatching() clicks away the idle modal
 */
(function () {
  'use strict';

  const Base = window.FocusFlow.BaseAdapter;

  class UdemyAdapter extends Base {
    static get name() { return 'udemy'; }

    static matches(location) {
      const host = location.hostname;
      return host === 'www.udemy.com'
        || host === 'udemy.com'
        || host.endsWith('.udemy.com');
    }

    constructor() {
      super();
      this._spaObserver = null;
      this._lastPath = null;
    }

    init() {
      super.init();
      this._lastPath = window.location.pathname;

      // Udemy is a React SPA — watch for URL changes via popstate and
      // MutationObserver on the main content area.
      this._addListener(window, 'popstate', () => this._onRouteChange(), false);

      // Also poll pathname since Udemy uses history.pushState without
      // always firing popstate.
      const pathPoll = setInterval(() => {
        if (window.location.pathname !== this._lastPath) {
          this._lastPath = window.location.pathname;
          this._onRouteChange();
        }
      }, 1000);
      this._observers.push({ disconnect: () => clearInterval(pathPoll) });
    }

    _onRouteChange() {
      this._lastPath = window.location.pathname;
      // Give React a moment to render the new view.
      setTimeout(() => {
        window.FocusFlow.emit('video-changed', {
          adapter: this.constructor.name,
          videoId: this.getVideoId(),
          title: this.getVideoTitle(),
        });
      }, 500);
    }

    /* ─────────────────────── video element ────────────────────────────── */

    getVideoElement() {
      return document.querySelector('video.vjs-tech')
        || document.querySelector('video[data-purpose="video-player"]')
        || document.querySelector('[data-purpose="video-player"] video')
        || document.querySelector('.shaka-video-container video')
        || super.getVideoElement();
    }

    getNativePlayButton() {
      return document.querySelector('button.vjs-play-control')
        || document.querySelector('[data-purpose="play-button"]')
        || document.querySelector('.vjs-big-play-button')
        || null;
    }

    /* ─────────────────────── metadata ─────────────────────────────────── */

    getVideoTitle() {
      const el = document.querySelector('[data-purpose="video-title"]')
        || document.querySelector('[data-purpose="lecture-title"]')
        || document.querySelector('.curriculum-item--is-current [data-purpose="item-title"]')
        || document.querySelector('[aria-current="true"] [data-purpose="item-title"]')
        || document.querySelector('h1');
      return (el?.textContent || document.title || '').trim();
    }

    getVideoId() {
      // Extract lecture ID from URL: /course-name/learn/lecture/12345
      const m = window.location.pathname.match(/\/lecture\/(\d+)/);
      if (m) return `udemy-${m[1]}`;
      return super.getVideoId();
    }

    /* ─────────────────────── playlist navigation ─────────────────────── */

    hasPlaylist() {
      return !!this.getNextButton();
    }

    nextVideo() {
      const btn = this.getNextButton();
      if (btn) {
        try { btn.click(); return true; } catch (_) { return false; }
      }
      return false;
    }

    previousVideo() {
      const btn = document.querySelector('[data-purpose="go-to-previous"]')
        || document.querySelector('a[data-purpose="prev-lecture"]')
        || document.querySelector('button[aria-label*="previous" i]');
      if (btn) {
        try { btn.click(); return true; } catch (_) { return false; }
      }
      return false;
    }

    /* ─────────────────────── autopilot helpers ────────────────────────── */

    /**
     * Return the "Next" / "Continue" / "Complete and continue" button.
     * Udemy uses several variants depending on item type.
     */
    getNextButton() {
      // Priority order: most specific first
      const selectors = [
        '[data-purpose="go-to-next"]',
        'a[data-purpose="next-lecture"]',
        'button[data-purpose="next-item-button"]',
        // "Complete and continue" button on reading/quiz pages
        'button[data-purpose="complete-button"]',
        'button[data-purpose="complete-and-next"]',
        // Generic fallbacks
        'button[class*="next"]',
        'a[class*="next-lecture"]',
      ];
      for (const sel of selectors) {
        const el = document.querySelector(sel);
        if (el && !el.disabled) return el;
      }
      return null;
    }

    /**
     * Return the "Mark as complete" button if visible.
     */
    getCompleteButton() {
      const selectors = [
        '[data-purpose="mark-as-complete"]',
        'button[data-purpose="complete-button"]',
        'button[data-purpose="mark-lecture-complete"]',
        // Text-based fallback
      ];
      for (const sel of selectors) {
        const el = document.querySelector(sel);
        if (el && !el.disabled) return el;
      }
      // Text-content fallback: look for buttons containing "Mark as"
      const buttons = document.querySelectorAll('button');
      for (const btn of buttons) {
        const text = (btn.textContent || '').trim().toLowerCase();
        if (text.includes('mark as complete') || text.includes('mark complete')) {
          if (!btn.disabled) return btn;
        }
      }
      return null;
    }

    /**
     * Detect if the current curriculum item is a non-video section
     * (reading material, quiz, coding exercise, assignment).
     */
    isNonVideoSection() {
      // No video element on page = non-video section
      const video = this.getVideoElement();
      if (!video) return true;

      // Video exists but has no source = reading page with lingering video shell
      if (video && !video.currentSrc && !video.src) return true;

      // Check for reading-material indicators
      const readingIndicators = [
        '[data-purpose="text-content"]',
        '[data-purpose="reading-content"]',
        '.text-asset-container',
        '.article-asset',
        '[data-purpose="assignment"]',
        '.quiz-container',
        '[data-purpose="quiz"]',
        '.practice-test-container',
        '.coding-exercise-container',
        '[data-purpose="coding-exercise"]',
      ];
      for (const sel of readingIndicators) {
        if (document.querySelector(sel)) return true;
      }

      return false;
    }

    /**
     * Dismiss the "Are you still watching?" / idle timeout modal.
     * Returns true if a modal was found and dismissed.
     */
    dismissStillWatching() {
      const selectors = [
        '[data-purpose="still-watching-continue"]',
        '[data-purpose="continue-watching"]',
        'button[data-purpose="still-watching"]',
      ];
      for (const sel of selectors) {
        const btn = document.querySelector(sel);
        if (btn) {
          try { btn.click(); return true; } catch (_) { /* ignore */ }
        }
      }

      // Text-content fallback: buttons saying "Yes" or "Continue" inside
      // a modal-like overlay
      const modals = document.querySelectorAll('[role="dialog"], .modal, [class*="modal"]');
      for (const modal of modals) {
        const buttons = modal.querySelectorAll('button');
        for (const btn of buttons) {
          const text = (btn.textContent || '').trim().toLowerCase();
          if (text === 'yes' || text === 'continue' || text.includes('still watching')
              || text.includes('continue watching') || text.includes('resume')) {
            try { btn.click(); return true; } catch (_) { /* ignore */ }
          }
        }
      }
      return false;
    }

    /* ─────────────────────── distraction-free ─────────────────────────── */

    getDistractionSelectors() {
      return [
        '[data-purpose="sidebar"]',
        '[data-purpose="course-header"]',
        '.ud-header',
        '[class*="sidebar"]',
      ];
    }
  }

  window.FocusFlow.UdemyAdapter = UdemyAdapter;
  window.FocusFlow.registerAdapter(UdemyAdapter);
})();
