/**
 * PlaybackController — the orchestration core.
 *
 * Owns:
 *   - Per-domain speed persistence and re-application on video-changed
 *   - Auto-next scheduling with configurable delay
 *   - Ad muting (volume + muted state, restored on ad end)
 *   - Distraction-free CSS toggling (using the active adapter's selectors)
 *   - Volume normalization wiring (delegates to VolumeNormalizer)
 *   - Visual cue dispatch
 *
 * Receives:
 *   - Settings updates from popup/options via runtime messages
 *   - Adapter events via the FocusFlow event bus
 */
(function () {
  'use strict';

  const Storage = window.FocusFlow.Storage;
  const VolumeNormalizer = window.FocusFlow.VolumeNormalizer;
  const VisualCues = window.FocusFlow.VisualCues;

  // CSS class applied to <html> when distraction-free mode is on; the
  // injected stylesheet uses this as a precondition for hiding selectors.
  const DISTRACTION_FREE_CLASS = 'ff-distraction-free';

  // ID of the dynamic stylesheet we inject for distraction-free selectors.
  const DISTRACTION_STYLE_ID = 'ff-distraction-style';

  class PlaybackController {
    constructor({ adapter, host }) {
      this.adapter = adapter;
      this.host = host;
      this.global = { ...Storage.DEFAULT_GLOBAL };
      this.domain = { ...Storage.DEFAULT_DOMAIN };

      this.normalizer = new VolumeNormalizer({ targetDb: this.global.targetLoudnessDb });
      this.cues = new VisualCues({ enabled: this.global.showVisualCues });
      this.visibility = new window.FocusFlow.VisibilityHandler({ controller: this });
      this.pomodoro = new window.FocusFlow.PomodoroNudge({ controller: this });
      this.ipar = new window.FocusFlow.IPAR({ controller: this });
      this.autopilot = new window.FocusFlow.AutopilotEngine({ controller: this });
      this.antiPause = new window.FocusFlow.AntiPause({ controller: this });

      this._adMuteState = null;          // saved volume/muted while an ad plays
      this._autoNextTimer = null;
      this._unsubAdapterEvents = [];
    }

    async init() {
      this.global = await Storage.getGlobal();
      this.domain = await Storage.getDomain(this.host);

      this.cues.setEnabled(this.global.showVisualCues);
      this.normalizer.setTargetDb(this.global.targetLoudnessDb);
      this.normalizer.setEnabled(this.global.volumeNormalize);
      this.visibility.setEnabled(this.global.pauseOnTabHidden);
      this.pomodoro.configure({
        enabled: this.global.pomodoroEnabled,
        intervalMinutes: this.global.pomodoroIntervalMinutes,
        breakMinutes: this.global.pomodoroBreakMinutes,
      });
      this.ipar.setEnabled(this.global.iparEnabled);

      // Autopilot: if enabled in settings, visibility handler should not pause
      if (this.global.autopilotEnabled) {
        this.visibility.setEnabled(false);
      }

      // Apply persisted speed on initial load if a video already exists.
      this._applyPersistedSpeed();

      // Re-apply speed and rewire normalizer on each video change.
      this._unsubAdapterEvents.push(
        window.FocusFlow.on('video-changed', () => this._onVideoChanged())
      );
      this._unsubAdapterEvents.push(
        window.FocusFlow.on('ad-started', () => this._onAdStarted())
      );
      this._unsubAdapterEvents.push(
        window.FocusFlow.on('ad-ended', () => this._onAdEnded())
      );

      // Schedule auto-next checks on `timeupdate` of the active video.
      this._wireTimeUpdate();

      // React to settings changes from popup/options.
      Storage.onChange((changes, area) => {
        if (area !== 'sync') return;
        if (changes['ff:global']) {
          this.global = { ...Storage.DEFAULT_GLOBAL, ...(changes['ff:global'].newValue || {}) };
          this.cues.setEnabled(this.global.showVisualCues);
          this.normalizer.setTargetDb(this.global.targetLoudnessDb);
          this.normalizer.setEnabled(this.global.volumeNormalize);
          this.visibility.setEnabled(this.global.pauseOnTabHidden);
          this.pomodoro.configure({
            enabled: this.global.pomodoroEnabled,
            intervalMinutes: this.global.pomodoroIntervalMinutes,
            breakMinutes: this.global.pomodoroBreakMinutes,
          });
          this.ipar.setEnabled(this.global.iparEnabled);
          this._applyDistractionFree();
        }
      });

      this._applyDistractionFree();
    }

    /* ───────────────────────── speed ─────────────────────────────────────── */

    async setSpeed(rate) {
      const clamped = Math.max(this.global.minSpeed, Math.min(this.global.maxSpeed, rate));
      // Update the protection-window target FIRST so the ratechange watchdog
      // doesn't undo this user-initiated change. (If no protection window is
      // active this is a harmless no-op.)
      this._protectedTargetSpeed = clamped;
      this.adapter.setPlaybackRate(clamped);
      this.domain = await Storage.setDomain(this.host, { speed: clamped });
      this.cues.show(`${clamped.toFixed(2)}×`, { variant: 'speed' });
    }

    bumpSpeed(delta) {
      const current = this.adapter.getPlaybackRate() || this.domain.speed || 1.0;
      return this.setSpeed(current + delta);
    }

    _applyPersistedSpeed() {
      const target = this.domain.speed || 1.0;
      // Single-shot apply is unreliable on platforms that reset the rate
      // during their own video init (YouTube being the worst offender).
      // _scheduleSpeedReassertion handles the timing-tolerant version.
      this._scheduleSpeedReassertion(target);
    }

    /**
     * Re-apply the target playback rate over a short protection window.
     *
     * Why this is needed:
     *   - YouTube (and similar platforms) sets playbackRate=1.0 internally
     *     during new-video initialization, AFTER our initial setRate call.
     *   - The exact timing varies — sometimes the reset happens within
     *     50ms of yt-navigate-finish, sometimes during loadedmetadata,
     *     sometimes during the first `playing` event.
     *
     * Strategy:
     *   1. Apply immediately (cheap, often works).
     *   2. Apply again on `loadedmetadata` of the new video element.
     *   3. Watch `ratechange` events for ~3s. If the rate gets reset to
     *      something OTHER than our target while we're in the window,
     *      restore it — but only if the reset wasn't the user clicking
     *      a preset (which we know about because setSpeed updates
     *      _userTargetSpeed first).
     *   4. After the window expires, stop fighting. The user's own
     *      playback rate menu must keep working mid-video.
     *
     * The window is short (3s) on purpose. After that, if YouTube is
     * STILL fighting us, we've lost — but in practice 3s covers every
     * reset path I've seen.
     */
    _scheduleSpeedReassertion(target) {
      // Cancel any previous protection window.
      this._cancelSpeedProtection();

      // Apply now.
      this.adapter.setPlaybackRate(target);

      const v = this.adapter.getVideoElement();
      if (!v) return;

      // The "intended" rate the user wants. Used by the ratechange handler
      // to distinguish a platform-driven reset (which we fight) from a
      // user-driven change via setSpeed (which we accept and update target).
      this._protectedTargetSpeed = target;
      this._protectedVideo = v;
      this._protectionStartedAt = performance.now();
      const PROTECTION_MS = 3000;

      // Re-apply on loadedmetadata — that's when YouTube finalizes init.
      const onLoadedMetadata = () => {
        if (Math.abs(v.playbackRate - this._protectedTargetSpeed) > 0.001) {
          this.adapter.setPlaybackRate(this._protectedTargetSpeed);
        }
      };
      v.addEventListener('loadedmetadata', onLoadedMetadata);

      // Watch for resets and restore.
      const onRateChange = () => {
        const elapsed = performance.now() - this._protectionStartedAt;
        if (elapsed > PROTECTION_MS) return;
        // If the current rate matches our target, no action needed —
        // we (or someone) already corrected it.
        if (Math.abs(v.playbackRate - this._protectedTargetSpeed) < 0.001) return;
        // The rate diverged from our target during the protection window.
        // Reassert. (If the user genuinely changed it via setSpeed, that
        // path updates _protectedTargetSpeed first, so we won't fight it.)
        this.adapter.setPlaybackRate(this._protectedTargetSpeed);
      };
      v.addEventListener('ratechange', onRateChange);

      // Also re-apply at fixed offsets — covers paths where neither event
      // fires in the order we expect.
      const apply = () => {
        if (!this._protectedVideo) return;
        if (Math.abs(v.playbackRate - this._protectedTargetSpeed) > 0.001) {
          this.adapter.setPlaybackRate(this._protectedTargetSpeed);
        }
      };
      const t1 = setTimeout(apply, 200);
      const t2 = setTimeout(apply, 600);
      const t3 = setTimeout(apply, 1500);

      // Tear-down at end of window.
      const teardown = setTimeout(() => {
        v.removeEventListener('loadedmetadata', onLoadedMetadata);
        v.removeEventListener('ratechange', onRateChange);
        this._protectedVideo = null;
      }, PROTECTION_MS);

      this._speedProtection = {
        video: v,
        onLoadedMetadata,
        onRateChange,
        timers: [t1, t2, t3, teardown],
      };
    }

    _cancelSpeedProtection() {
      const p = this._speedProtection;
      if (!p) return;
      try { p.video.removeEventListener('loadedmetadata', p.onLoadedMetadata); } catch (_) {}
      try { p.video.removeEventListener('ratechange', p.onRateChange); } catch (_) {}
      for (const t of p.timers) clearTimeout(t);
      this._speedProtection = null;
      this._protectedVideo = null;
    }

    /* ───────────────────────── playback / seek ───────────────────────────── */

    togglePlay() {
      const wasPaused = !this.adapter.isPlaying();
      this.adapter.togglePlay();
      // Many platforms (Udemy in particular) reset playbackRate to 1.0 when
      // transitioning from paused → playing. Re-arm the protection window so
      // we catch the reset and restore our persisted speed.
      if (wasPaused) this._scheduleSpeedReassertion(this.domain.speed || 1.0);
    }

    play() {
      const wasPaused = !this.adapter.isPlaying();
      this.adapter.play();
      if (wasPaused) this._scheduleSpeedReassertion(this.domain.speed || 1.0);
    }

    pause() { this.adapter.pause(); }

    jumpBack() {
      const sec = this.global.backwardJumpSeconds;
      this.adapter.seekBy(-sec);
      this.cues.show(`⏪ ${sec}s`);
    }

    jumpForward() {
      const sec = this.global.forwardJumpSeconds;
      this.adapter.seekBy(sec);
      this.cues.show(`⏩ ${sec}s`);
    }

    seekToChapter(timeSeconds, { scrollIntoView = false } = {}) {
      this.adapter.seekTo(timeSeconds);
      if (scrollIntoView && this.global.scrollVideoIntoViewOnSeek) {
        this._scrollVideoIntoView();
      }
    }

    /**
     * Smoothly scroll the video element into view. Used when the user clicks
     * a chapter in the popup — they explicitly asked to jump there, so it's
     * useful to surface the player. Pure CSS-driven smooth scroll; no
     * synthetic scroll events of any kind.
     */
    _scrollVideoIntoView() {
      const video = this.adapter.getVideoElement && this.adapter.getVideoElement();
      if (!video) return;
      const rect = video.getBoundingClientRect();
      const inViewport = rect.top >= 0 && rect.bottom <= window.innerHeight;
      if (inViewport) return;
      try {
        video.scrollIntoView({ behavior: 'smooth', block: 'center' });
      } catch (_) {
        // Older engines may not accept the options object — bail silently;
        // scrolling-the-page-to-the-player is a polish-only feature.
      }
    }

    /* ───────────────────────── playlist nav ──────────────────────────────── */

    nextVideo() {
      if (this.adapter.nextVideo()) {
        this.cues.show('Next video');
        return true;
      }
      return false;
    }

    previousVideo() {
      if (this.adapter.previousVideo()) {
        this.cues.show('Previous video');
        return true;
      }
      return false;
    }

    /* ───────────────────────── auto-next ─────────────────────────────────── */

    _wireTimeUpdate() {
      // We can't keep a stale reference because YT may swap the <video>; we
      // re-resolve on every video-changed and rebind.
      this._rebindTimeUpdate();
    }

    _rebindTimeUpdate() {
      const v = this.adapter.getVideoElement();
      if (!v) return;
      if (v === this._timeUpdateVideo) return;
      if (this._timeUpdateVideo) {
        this._timeUpdateVideo.removeEventListener('timeupdate', this._onTimeUpdate);
        this._timeUpdateVideo.removeEventListener('ended', this._onEnded);
      }
      this._timeUpdateVideo = v;
      this._onTimeUpdate = () => this._maybeArmAutoNext();
      this._onEnded = () => this._maybeFireAutoNext();
      v.addEventListener('timeupdate', this._onTimeUpdate);
      v.addEventListener('ended', this._onEnded);
    }

    _maybeArmAutoNext() {
      if (!this.global.autoNext) return;
      if (this.adapter.isAdPlaying()) return;
      const v = this.adapter.getVideoElement();
      if (!v || !v.duration || !isFinite(v.duration)) return;
      const remaining = v.duration - v.currentTime;
      // Arm only when we're very close to the end and not already armed.
      if (remaining > 1.5 || this._autoNextTimer) return;
      const delayMs = Math.max(0, this.global.autoNextDelaySeconds * 1000);
      this.cues.show(`Auto-Next in ${this.global.autoNextDelaySeconds}s`, { variant: 'autonext' });
      this._autoNextTimer = setTimeout(() => {
        this._autoNextTimer = null;
        // Final check before clicking — the user might have paused/seeked back.
        if (!this.global.autoNext) return;
        if (this.adapter.isAdPlaying()) return;
        const v2 = this.adapter.getVideoElement();
        if (v2 && (v2.duration - v2.currentTime) > 5) return;
        this.adapter.nextVideo();
      }, delayMs);
    }

    _maybeFireAutoNext() {
      // Belt-and-suspenders: if `ended` fired before the arm window, still go.
      if (!this.global.autoNext) return;
      if (this.adapter.isAdPlaying()) return;
      if (this._autoNextTimer) return;
      this._autoNextTimer = setTimeout(() => {
        this._autoNextTimer = null;
        this.adapter.nextVideo();
      }, Math.max(0, this.global.autoNextDelaySeconds * 1000));
    }

    /* ───────────────────────── ad muting ────────────────────────────────── */

    _onAdStarted() {
      if (!this.global.muteAds) return;
      const v = this.adapter.getVideoElement();
      if (!v) return;
      // Save current state so we can restore precisely.
      this._adMuteState = { volume: v.volume, muted: v.muted };
      v.muted = true;
      this.cues.show('Ad muted', { variant: 'ad' });
    }

    _onAdEnded() {
      const v = this.adapter.getVideoElement();
      if (!v || !this._adMuteState) {
        this._adMuteState = null;
        return;
      }
      // Only restore the muted state — leaving volume alone in case the user
      // changed it during the ad break.
      v.muted = this._adMuteState.muted;
      this._adMuteState = null;
      this.cues.show('Ad ended');
    }

    /* ───────────────────────── video change ─────────────────────────────── */

    _onVideoChanged() {
      // Re-apply persisted speed (YouTube resets it on navigation).
      this._applyPersistedSpeed();
      // Re-bind timeupdate listeners to whatever the new <video> is.
      this._rebindTimeUpdate();
      // Re-attach normalizer (idempotent — caches per element).
      const v = this.adapter.getVideoElement();
      if (v) this.normalizer.attach(v);
      // IPAR needs to listen on the new <video> element.
      this.ipar.rewire();
      // AntiPause needs to listen on the new <video> element.
      this.antiPause.rewire();
      // Notify autopilot of video change.
      this.autopilot.onVideoChanged();
      // Cancel any pending auto-next for the previous video.
      if (this._autoNextTimer) {
        clearTimeout(this._autoNextTimer);
        this._autoNextTimer = null;
      }
    }

    /* ───────────────────────── distraction-free ─────────────────────────── */

    _applyDistractionFree() {
      const root = document.documentElement;
      if (this.global.distractionFree) {
        root.classList.add(DISTRACTION_FREE_CLASS);
        this._injectDistractionStyle();
      } else {
        root.classList.remove(DISTRACTION_FREE_CLASS);
        const style = document.getElementById(DISTRACTION_STYLE_ID);
        if (style) style.remove();
      }
    }

    _injectDistractionStyle() {
      const selectors = this.adapter.getDistractionSelectors();
      if (!selectors.length) return;
      const css = selectors
        .map((s) => `.${DISTRACTION_FREE_CLASS} ${s}`)
        .join(',\n')
        + ' { display: none !important; }';
      let style = document.getElementById(DISTRACTION_STYLE_ID);
      if (!style) {
        style = document.createElement('style');
        style.id = DISTRACTION_STYLE_ID;
        document.documentElement.appendChild(style);
      }
      style.textContent = css;
    }

    async toggleDistractionFree() {
      this.global = await Storage.setGlobal({ distractionFree: !this.global.distractionFree });
      this._applyDistractionFree();
      this.cues.show(this.global.distractionFree ? 'Focus mode on' : 'Focus mode off');
    }

    async toggleAutoNext() {
      this.global = await Storage.setGlobal({ autoNext: !this.global.autoNext });
      this.cues.show(this.global.autoNext ? 'Auto-Next on' : 'Auto-Next off');
    }

    async toggleMuteAds() {
      this.global = await Storage.setGlobal({ muteAds: !this.global.muteAds });
      this.cues.show(this.global.muteAds ? 'Mute Ads on' : 'Mute Ads off');
    }

    /* ───────────────────────── autopilot ─────────────────────────────────── */

    toggleAutopilot({ mute } = {}) {
      const shouldMute = mute !== undefined ? mute : this.global.autopilotMute;
      const nowActive = this.autopilot.toggle({ mute: shouldMute });

      // When autopilot is on, disable visibility-pause and enable anti-pause
      this.visibility.setEnabled(nowActive ? false : this.global.pauseOnTabHidden);
      this.antiPause.setEnabled(nowActive);

      // IPAR should be silenced during autopilot (anti-pause handles it)
      if (nowActive) {
        this.ipar.setEnabled(false);
      } else {
        this.ipar.setEnabled(this.global.iparEnabled);
      }

      return nowActive;
    }

    getAutopilotState() {
      return {
        active: this.autopilot.isActive,
        state: this.autopilot.state,
        enabled: this.autopilot._enabled,
      };
    }

    /* ───────────────────────── teardown ─────────────────────────────────── */

    destroy() {
      this._unsubAdapterEvents.forEach((fn) => fn());
      this._unsubAdapterEvents = [];
      if (this._autoNextTimer) clearTimeout(this._autoNextTimer);
      if (this._timeUpdateVideo) {
        this._timeUpdateVideo.removeEventListener('timeupdate', this._onTimeUpdate);
        this._timeUpdateVideo.removeEventListener('ended', this._onEnded);
      }
      this._cancelSpeedProtection();
      this.normalizer.detach();
      this.cues.destroy();
      this.visibility.destroy();
      this.pomodoro.destroy();
      this.ipar.destroy();
      this.autopilot.destroy();
      this.antiPause.destroy();
    }
  }

  window.FocusFlow.PlaybackController = PlaybackController;
})();
