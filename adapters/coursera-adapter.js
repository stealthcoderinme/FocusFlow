/**
 * CourseraAdapter — platform adapter for coursera.org.
 *
 * Coursera's course player uses a React SPA with various item types:
 *   - Video lectures (with embedded video player)
 *   - Reading materials (no video, just text content)
 *   - Quizzes / assessments
 *   - Peer-graded assignments
 *   - Discussion prompts
 *   - Programming assignments
 *
 * Key DOM signals:
 *   - Video: `video` inside `.video-container` or `[data-testid="video-player"]`
 *   - Next button: `button[data-testid="next-item-button"]`, `[aria-label*="next"]`
 *   - Item type indicators in URL: /learn/COURSE/lecture/ vs /learn/COURSE/supplement/
 *   - Reading pages: `.rc-DesktopTextContent`, `[data-testid="reading-content"]`
 *   - Quiz pages: `.rc-QuizComponent`, `[data-testid="quiz"]`
 *   - Complete button: `button[data-testid="complete-item"]`
 */
(function () {
  'use strict';

  const Base = window.FocusFlow.BaseAdapter;

  class CourseraAdapter extends Base {
    static get name() { return 'coursera'; }

    static matches(location) {
      const host = location.hostname;
      return host === 'www.coursera.org'
        || host === 'coursera.org'
        || host.endsWith('.coursera.org');
    }

    constructor() {
      super();
      this._lastPath = null;
    }

    init() {
      super.init();
      this._lastPath = window.location.pathname;

      // Coursera SPA navigation detection
      this._addListener(window, 'popstate', () => this._onRouteChange(), false);

      // Poll for URL changes (pushState doesn't fire popstate)
      const pathPoll = setInterval(() => {
        if (window.location.pathname !== this._lastPath) {
          this._lastPath = window.location.pathname;
          this._onRouteChange();
        }
      }, 800);
      this._observers.push({ disconnect: () => clearInterval(pathPoll) });
    }

    _onRouteChange() {
      this._lastPath = window.location.pathname;
      setTimeout(() => {
        window.FocusFlow.emit('video-changed', {
          adapter: this.constructor.name,
          videoId: this.getVideoId(),
          title: this.getVideoTitle(),
        });
      }, 600);
    }

    /* ─────────────────────── video element ────────────────────────────── */

    getVideoElement() {
      return document.querySelector('[data-testid="video-player"] video')
        || document.querySelector('.video-container video')
        || document.querySelector('.rc-VideoMiniPlayer video')
        || document.querySelector('video[preload]')
        || super.getVideoElement();
    }

    getNativePlayButton() {
      return document.querySelector('[data-testid="play-button"]')
        || document.querySelector('button[aria-label="Play" i]')
        || document.querySelector('button[aria-label="Pause" i]')
        || document.querySelector('.vjs-play-control')
        || null;
    }

    /* ─────────────────────── metadata ─────────────────────────────────── */

    getVideoTitle() {
      const el = document.querySelector('[data-testid="item-name"]')
        || document.querySelector('.rc-ItemPageHeader h1')
        || document.querySelector('h1[data-testid="lecture-name"]')
        || document.querySelector('.video-name')
        || document.querySelector('h1');
      return (el?.textContent || document.title || '').trim();
    }

    getVideoId() {
      // URL pattern: /learn/COURSE/TYPE/ITEM_ID
      const m = window.location.pathname.match(/\/learn\/[^/]+\/[^/]+\/([^/?#]+)/);
      if (m) return `coursera-${m[1]}`;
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
      const selectors = [
        'button[data-testid="previous-item-button"]',
        '[data-testid="prev-button"]',
        'button[aria-label*="previous" i]',
        'button[aria-label*="back" i]',
        '.rc-PreviousItemButton button',
      ];
      for (const sel of selectors) {
        const btn = document.querySelector(sel);
        if (btn && !btn.disabled) {
          try { btn.click(); return true; } catch (_) { /* ignore */ }
        }
      }
      return false;
    }

    /* ─────────────────────── autopilot helpers ────────────────────────── */

    getNextButton() {
      const selectors = [
        'button[data-testid="next-item-button"]',
        '[data-testid="next-button"]',
        'button[aria-label*="next" i]',
        '.rc-NextItemButton button',
        'a[data-testid="next-link"]',
        // "Continue" on completion screens
        'button[data-testid="continue-button"]',
        'button[data-testid="complete-and-continue"]',
        // Sidebar next
        '[data-testid="sidebar-next-button"]',
      ];
      for (const sel of selectors) {
        const el = document.querySelector(sel);
        if (el && !el.disabled) return el;
      }

      // Text-content fallback
      const buttons = document.querySelectorAll('button, a[role="button"]');
      for (const btn of buttons) {
        const text = (btn.textContent || '').trim().toLowerCase();
        if ((text === 'next' || text === 'continue' || text === 'go to next item'
            || text.includes('next item') || text.includes('continue to next'))
            && !btn.disabled) {
          return btn;
        }
      }
      return null;
    }

    getCompleteButton() {
      const selectors = [
        'button[data-testid="complete-item"]',
        'button[data-testid="mark-complete"]',
        '[data-testid="complete-button"]',
      ];
      for (const sel of selectors) {
        const el = document.querySelector(sel);
        if (el && !el.disabled) return el;
      }

      // Text fallback
      const buttons = document.querySelectorAll('button');
      for (const btn of buttons) {
        const text = (btn.textContent || '').trim().toLowerCase();
        if ((text.includes('mark as complete') || text.includes('mark complete')
            || text === 'complete') && !btn.disabled) {
          return btn;
        }
      }
      return null;
    }

    /**
     * Detect non-video sections: readings, quizzes, assignments, discussions.
     */
    isNonVideoSection() {
      // No video element at all
      const video = this.getVideoElement();
      if (!video) return true;

      // Video shell with no source
      if (video && !video.currentSrc && !video.src) return true;

      // URL-based detection
      const path = window.location.pathname.toLowerCase();
      const nonVideoTypes = [
        '/supplement/', '/quiz/', '/exam/', '/peer/',
        '/assignment/', '/discussion/', '/programming/',
        '/reading/', '/resource/',
      ];
      for (const type of nonVideoTypes) {
        if (path.includes(type)) return true;
      }

      // DOM-based detection
      const readingIndicators = [
        '.rc-DesktopTextContent',
        '[data-testid="reading-content"]',
        '.rc-QuizComponent',
        '[data-testid="quiz"]',
        '.rc-PeerReviewContent',
        '.rc-ProgrammingAssignment',
        '[data-testid="assignment-content"]',
        '.rc-DiscussionPrompt',
        '.supplement-content',
        // Key references / reading material page
        '.rc-KeyReferences',
        '[data-testid="key-references"]',
        '.rc-ReadingContent',
      ];
      for (const sel of readingIndicators) {
        if (document.querySelector(sel)) return true;
      }

      return false;
    }

    /**
     * Dismiss any "continue" or confirmation modals.
     */
    dismissModal() {
      // Coursera sometimes shows completion modals or "you passed" overlays
      const modals = document.querySelectorAll('[role="dialog"], .modal, [class*="Modal"]');
      for (const modal of modals) {
        const buttons = modal.querySelectorAll('button, a[role="button"]');
        for (const btn of buttons) {
          const text = (btn.textContent || '').trim().toLowerCase();
          if (text === 'continue' || text === 'next' || text === 'ok'
              || text === 'close' || text.includes('got it')) {
            try { btn.click(); return true; } catch (_) { /* ignore */ }
          }
        }
      }
      return false;
    }

    /* ─────────────────────── distraction-free ─────────────────────────── */

    getDistractionSelectors() {
      return [
        '[data-testid="sidebar"]',
        '.rc-CourseSidebar',
        '[class*="sidebar"]',
        '#rendered-content > div > div:last-child',
      ];
    }
  }

  window.FocusFlow.CourseraAdapter = CourseraAdapter;
  window.FocusFlow.registerAdapter(CourseraAdapter);
})();
