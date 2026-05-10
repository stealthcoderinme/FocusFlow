/**
 * AutopilotEngine — end-to-end course completion engine.
 *
 * Orchestrates continuous playback through an entire course by:
 *   1. Detecting when the current video ends
 *   2. Detecting non-video sections (readings, quizzes, resources)
 *   3. Clicking "Next" / "Continue" / "Mark as complete" with humanized timing
 *   4. Muting audio during autopilot (configurable)
 *   5. Dismissing "Are you still watching?" modals
 *   6. Activating stealth mode so tab-away doesn't pause
 *   7. Retrying failed navigations with exponential backoff
 *
 * State machine:
 *   IDLE → (user enables autopilot) → WATCHING
 *   WATCHING → (video ends) → ADVANCING
 *   WATCHING → (non-video detected) → SKIPPING
 *   ADVANCING → (next page loads) → WATCHING | SKIPPING
 *   SKIPPING → (next button clicked) → ADVANCING
 *   ADVANCING → (no next button found after retries) → COMPLETE
 *   any → (user disables) → IDLE
 *
 * The engine runs a single poll loop at ~1.5s intervals. Each tick:
 *   - Checks for and dismisses modals
 *   - Checks video state (ended? playing? stalled?)
 *   - Checks if we're on a non-video page
 *   - Takes the appropriate action
 */
(function () {
  'use strict';

  const STATES = Object.freeze({
    IDLE: 'idle',
    WATCHING: 'watching',
    ADVANCING: 'advancing',
    SKIPPING: 'skipping',
    COMPLETE: 'complete',
  });

  const MAX_RETRY = 5;
  const POLL_MS = 1500;
  const ADVANCE_COOLDOWN_MS = 4000; // min time between "Next" clicks

  class AutopilotEngine {
    constructor({ controller }) {
      this.controller = controller;
      this._state = STATES.IDLE;
      this._enabled = false;
      this._muted = true;
      this._pollTimer = null;
      this._retryCount = 0;
      this._lastAdvanceAt = 0;
      this._lastVideoSrc = null;
      this._videoEndedHandled = false;
      this._savedVolume = null;
      this._savedMuted = null;
    }

    get state() { return this._state; }
    get isActive() { return this._enabled && this._state !== STATES.IDLE; }

    /* ─────────────────────── public API ───────────────────────────────── */

    /**
     * Enable autopilot. Called from popup toggle or keyboard shortcut.
     */
    enable({ mute = true } = {}) {
      if (this._enabled) return;
      this._enabled = true;
      this._muted = mute;
      this._state = STATES.WATCHING;
      this._retryCount = 0;
      this._videoEndedHandled = false;
      this._lastAdvanceAt = 0;

      // Activate stealth (visibility spoofing)
      if (window.FocusFlow.StealthInjector) {
        window.FocusFlow.StealthInjector.enable();
      }

      // Apply mute
      if (this._muted) {
        this._applyMute();
      }

      // Ensure video is playing
      this._ensurePlaying();

      // Start the poll loop
      this._startPolling();

      // Notify background to keep service worker alive
      try {
        window.__FF_BROWSER__.runtime.sendMessage({
          type: 'ff:autopilot-state',
          payload: { active: true },
        });
      } catch (_) { /* ignore */ }

      this._log('Autopilot enabled');
      this.controller.cues.show('Autopilot ON', { variant: 'autopilot', durationMs: 2000 });
    }

    /**
     * Disable autopilot. Restore audio state, disable stealth.
     */
    disable() {
      if (!this._enabled) return;
      this._enabled = false;
      this._state = STATES.IDLE;

      this._stopPolling();

      // Disable stealth
      if (window.FocusFlow.StealthInjector) {
        window.FocusFlow.StealthInjector.disable();
      }

      // Restore audio
      this._restoreMute();

      // Notify background
      try {
        window.__FF_BROWSER__.runtime.sendMessage({
          type: 'ff:autopilot-state',
          payload: { active: false },
        });
      } catch (_) { /* ignore */ }

      this._log('Autopilot disabled');
      this.controller.cues.show('Autopilot OFF', { durationMs: 1500 });
    }

    /**
     * Toggle autopilot on/off.
     */
    toggle({ mute = true } = {}) {
      if (this._enabled) {
        this.disable();
      } else {
        this.enable({ mute });
      }
      return this._enabled;
    }

    /**
     * Called externally on video-changed events so we know to re-evaluate.
     */
    onVideoChanged() {
      if (!this._enabled) return;
      this._videoEndedHandled = false;
      this._retryCount = 0;
      this._state = STATES.WATCHING;

      // Re-apply mute to new video
      if (this._muted) {
        setTimeout(() => this._applyMute(), 300);
      }

      // Ensure the new video starts playing
      setTimeout(() => this._ensurePlaying(), 800);
    }

    /* ─────────────────────── poll loop ────────────────────────────────── */

    _startPolling() {
      this._stopPolling();
      this._pollTimer = setInterval(() => this._tick(), POLL_MS);

      // Register Worker tick as backup — immune to Chrome's bg tab throttling.
      // If setInterval gets throttled to 1/min, Worker ticks keep us alive.
      if (window.FocusFlow.StealthInjector?.onWorkerTick) {
        this._unsubWorkerTick = window.FocusFlow.StealthInjector.onWorkerTick(() => {
          this._tick();
        });
      }
    }

    _stopPolling() {
      if (this._pollTimer) {
        clearInterval(this._pollTimer);
        this._pollTimer = null;
      }
      if (this._unsubWorkerTick) {
        this._unsubWorkerTick();
        this._unsubWorkerTick = null;
      }
    }

    async _tick() {
      if (!this._enabled) return;

      // Throttle guard — prevent double-firing from both setInterval and Worker
      const now = Date.now();
      if (now - (this._lastTickAt || 0) < 800) return;
      this._lastTickAt = now;

      try {
        const adapter = this.controller.adapter;

        // 1. Dismiss any modals (still watching, completion, etc.)
        this._dismissModals(adapter);

        // 2. Check current state
        const video = adapter.getVideoElement();
        const isNonVideo = this._isNonVideoSection(adapter);

        if (isNonVideo) {
          // We're on a non-video page (reading, quiz, resource)
          await this._handleNonVideoSection(adapter);
          return;
        }

        if (!video) {
          // No video element found — might be loading
          this._retryCount++;
          if (this._retryCount > MAX_RETRY * 2) {
            // Probably a non-video page that our detector missed
            await this._handleNonVideoSection(adapter);
          }
          return;
        }

        // Reset retry count since we found a video
        this._retryCount = 0;

        // 3. Check if video has ended
        if (video.ended && !this._videoEndedHandled) {
          this._videoEndedHandled = true;
          this._state = STATES.ADVANCING;
          await this._advanceToNext(adapter);
          return;
        }

        // 4. Check if video is stalled/paused (and we're in WATCHING state)
        if (this._state === STATES.WATCHING && video.paused && !video.ended) {
          // Re-apply mute (some platforms unmute on resume)
          if (this._muted) this._applyMute();
          this._ensurePlaying();
        }

        // 5. Track video src changes (SPA navigation within same page)
        const currentSrc = video.currentSrc || video.src;
        if (currentSrc && currentSrc !== this._lastVideoSrc) {
          this._lastVideoSrc = currentSrc;
          this._videoEndedHandled = false;
          this._state = STATES.WATCHING;
          if (this._muted) {
            setTimeout(() => this._applyMute(), 200);
          }
        }

      } catch (e) {
        // Swallow errors so the poll loop never dies
        this._log('tick error:', e.message);
      }
    }

    /* ─────────────────────── non-video handling ───────────────────────── */

    _isNonVideoSection(adapter) {
      // Check adapter-specific detection first
      if (typeof adapter.isNonVideoSection === 'function') {
        return adapter.isNonVideoSection();
      }

      // Generic fallback: no video element on page
      const video = adapter.getVideoElement();
      if (!video) {
        // Double-check: are we on a known course platform?
        const host = window.location.hostname;
        const isCoursePlatform = host.includes('udemy') || host.includes('coursera')
          || host.includes('edx') || host.includes('pluralsight')
          || host.includes('linkedin.com/learning');
        if (isCoursePlatform) return true;
      }

      return false;
    }

    async _handleNonVideoSection(adapter) {
      this._state = STATES.SKIPPING;
      this._log('Non-video section detected, skipping...');

      // Try to mark as complete first
      const completeBtn = typeof adapter.getCompleteButton === 'function'
        ? adapter.getCompleteButton()
        : null;

      if (completeBtn) {
        await window.FocusFlow.Humanize.delay(800, 1800);
        await window.FocusFlow.Humanize.click(completeBtn, { simulatePath: true, minDelay: 300, maxDelay: 700 });
        this._log('Clicked "Mark as complete"');
        await window.FocusFlow.Humanize.delay(500, 1200);
      }

      // Now advance to next
      await this._advanceToNext(adapter);
    }

    /* ─────────────────────── navigation ───────────────────────────────── */

    async _advanceToNext(adapter) {
      // Cooldown check: don't spam the next button
      const now = Date.now();
      if (now - this._lastAdvanceAt < ADVANCE_COOLDOWN_MS) {
        return;
      }

      this._state = STATES.ADVANCING;

      // Try adapter-specific next button first
      let nextBtn = typeof adapter.getNextButton === 'function'
        ? adapter.getNextButton()
        : null;

      // Fallback to generic next-video
      if (!nextBtn) {
        // Try generic heuristics
        nextBtn = this._findGenericNextButton();
      }

      if (nextBtn) {
        // Humanized click with random delay
        if (window.FocusFlow.Humanize.maybe(0.3)) {
          await window.FocusFlow.Humanize.randomScroll();
        }
        await window.FocusFlow.Humanize.delay(600, 2000);
        const clicked = await window.FocusFlow.Humanize.click(nextBtn, {
          simulatePath: true,
          minDelay: 200,
          maxDelay: 600,
        });

        if (clicked) {
          this._lastAdvanceAt = Date.now();
          this._retryCount = 0;
          this._videoEndedHandled = false;
          this._log('Advanced to next item');
          this.controller.cues.show('⏭ Next', { variant: 'autopilot', durationMs: 1200 });

          // Wait for page to load, then re-evaluate
          await window.FocusFlow.Humanize.delay(2000, 4000);
          this._state = STATES.WATCHING;
          return;
        }
      }

      // No next button found — retry with backoff
      this._retryCount++;
      if (this._retryCount >= MAX_RETRY) {
        this._state = STATES.COMPLETE;
        this._log('Course appears complete — no more items found');
        this.controller.cues.show('🎉 Course complete!', { durationMs: 5000 });
        this.disable();
        return;
      }

      // Retry after delay
      this._log(`Next button not found, retry ${this._retryCount}/${MAX_RETRY}`);
      this._state = STATES.WATCHING;
    }

    /**
     * Generic "Next" button finder for platforms without a specific adapter.
     */
    _findGenericNextButton() {
      const selectors = [
        'button[aria-label*="next" i]',
        'button[title*="next" i]',
        'a[aria-label*="next" i]',
        '[data-purpose*="next"]',
        '[data-test*="next"]',
        '[data-testid*="next"]',
        '.next-button',
        '.btn-next',
        'button.next',
        'a.next',
      ];
      for (const sel of selectors) {
        const el = document.querySelector(sel);
        if (el && !el.disabled) return el;
      }

      // Text-content scan
      const candidates = document.querySelectorAll('button, a[role="button"]');
      for (const el of candidates) {
        const text = (el.textContent || '').trim().toLowerCase();
        if ((text === 'next' || text === 'continue' || text === 'next lesson'
            || text === 'next lecture' || text === 'next video'
            || text.includes('complete and continue')
            || text.includes('mark as done'))
            && !el.disabled && el.offsetParent !== null) {
          return el;
        }
      }
      return null;
    }

    /* ─────────────────────── modal dismissal ─────────────────────────── */

    _dismissModals(adapter) {
      // Adapter-specific dismissal
      if (typeof adapter.dismissStillWatching === 'function') {
        adapter.dismissStillWatching();
      }
      if (typeof adapter.dismissModal === 'function') {
        adapter.dismissModal();
      }

      // Generic: look for common "are you still watching" patterns
      const genericModalButtons = document.querySelectorAll(
        '[role="dialog"] button, .modal button, [class*="modal"] button, [class*="Modal"] button'
      );
      for (const btn of genericModalButtons) {
        const text = (btn.textContent || '').trim().toLowerCase();
        if (text === 'yes' || text === 'continue' || text === 'resume'
            || text === 'ok' || text.includes('still here')
            || text.includes('continue watching')
            || text.includes('still watching')) {
          try { btn.click(); } catch (_) { /* ignore */ }
          this._log('Dismissed modal');
          return;
        }
      }
    }

    /* ─────────────────────── playback helpers ─────────────────────────── */

    _ensurePlaying() {
      const adapter = this.controller.adapter;
      if (!adapter) return;

      const video = adapter.getVideoElement();
      if (!video) return;
      if (video.ended) return;

      if (video.paused) {
        try {
          adapter.play();
        } catch (_) { /* ignore */ }
      }
    }

    _applyMute() {
      const video = this.controller.adapter.getVideoElement();
      if (!video) return;

      // Save original state only once
      if (this._savedVolume === null) {
        this._savedVolume = video.volume;
        this._savedMuted = video.muted;
      }

      video.muted = true;
    }

    _restoreMute() {
      const video = this.controller.adapter.getVideoElement();
      if (!video) return;

      if (this._savedVolume !== null) {
        video.muted = this._savedMuted || false;
        video.volume = this._savedVolume;
        this._savedVolume = null;
        this._savedMuted = null;
      }
    }

    /* ─────────────────────── logging ──────────────────────────────────── */

    _log(...args) {
      console.log('[FocusFlow:Autopilot]', `[${this._state}]`, ...args);
    }

    /* ─────────────────────── teardown ─────────────────────────────────── */

    destroy() {
      this.disable();
    }
  }

  AutopilotEngine.STATES = STATES;
  window.FocusFlow.AutopilotEngine = AutopilotEngine;
})();
