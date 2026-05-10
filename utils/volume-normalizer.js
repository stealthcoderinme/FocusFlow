/**
 * Volume normalizer.
 *
 * Goal: smooth out loudness differences between videos. We measure the running
 * RMS of the audio stream and apply a compensating gain so perceived loudness
 * tracks a user-configured target (default -16 LUFS-ish, using simple RMS as
 * an approximation — true LUFS would need K-weighting + integration windows
 * which is overkill for an in-browser tool).
 *
 * Implementation:
 *   1. Tap the <video> element with createMediaElementSource (one-shot per
 *      element — re-tapping the same element throws).
 *   2. Pipe through an AnalyserNode to read PCM samples.
 *   3. Pipe through a GainNode that we adjust to hit the target RMS.
 *   4. Connect to destination.
 *
 * IMPORTANT GOTCHAS:
 *   - Once you tap a media element with createMediaElementSource, the element's
 *     audio is rerouted through the graph. If your graph isn't connected to
 *     destination, audio goes silent. We always connect to destination.
 *   - Tapping the same element twice throws InvalidStateError. We cache by
 *     element.
 *   - On YouTube SPA navigation the <video> element often persists across
 *     videos, so we don't need to re-tap. But if the element is replaced we
 *     reset.
 *   - Some sites set crossorigin attributes that block tapping. We catch and
 *     log gracefully — normalization just won't run on those.
 */
(function () {
  'use strict';

  const TAPPED = new WeakMap(); // HTMLMediaElement -> { ctx, gain, analyser, sourceNode }

  function dbToGain(db) {
    return Math.pow(10, db / 20);
  }
  function gainToDb(gain) {
    return 20 * Math.log10(Math.max(1e-6, gain));
  }

  /**
   * Compute RMS (root-mean-square) over a Float32Array of PCM samples.
   * Returns linear amplitude in [0, ~1].
   */
  function computeRms(buffer) {
    let sumSq = 0;
    for (let i = 0; i < buffer.length; i++) {
      const x = buffer[i];
      sumSq += x * x;
    }
    return Math.sqrt(sumSq / buffer.length);
  }

  class VolumeNormalizer {
    constructor({ targetDb = -16, maxBoostDb = 12, attackMs = 200, releaseMs = 1500 } = {}) {
      this.targetDb = targetDb;
      this.maxBoostDb = maxBoostDb;
      this.attackMs = attackMs;
      this.releaseMs = releaseMs;
      this._enabled = false;
      this._loop = null;
      this._currentEl = null;
    }

    setEnabled(enabled) {
      this._enabled = !!enabled;
      if (!this._enabled && this._currentEl) {
        // Reset gain to unity but leave the graph connected (re-tapping is expensive).
        const node = TAPPED.get(this._currentEl);
        if (node) node.gain.gain.setTargetAtTime(1.0, node.ctx.currentTime, 0.05);
      }
    }

    setTargetDb(db) {
      this.targetDb = db;
    }

    /**
     * Attach to the given video/audio element. Idempotent per element.
     * Returns true if newly attached or already attached, false on failure.
     */
    attach(el) {
      if (!el) return false;
      this._currentEl = el;

      if (TAPPED.has(el)) {
        if (this._enabled) this._startLoop(el);
        return true;
      }

      let ctx;
      try {
        ctx = new (window.AudioContext || window.webkitAudioContext)();
      } catch (e) {
        console.warn('[FocusFlow] AudioContext unavailable:', e);
        return false;
      }

      let sourceNode;
      try {
        sourceNode = ctx.createMediaElementSource(el);
      } catch (e) {
        // Most likely the element is cross-origin without proper headers, or
        // already tapped by another extension. Bail without breaking audio.
        console.warn('[FocusFlow] cannot tap media element for normalization:', e.message);
        ctx.close();
        return false;
      }

      const analyser = ctx.createAnalyser();
      analyser.fftSize = 2048;
      analyser.smoothingTimeConstant = 0.0; // raw samples; we do our own smoothing

      const gain = ctx.createGain();
      gain.gain.value = 1.0;

      sourceNode.connect(analyser);
      analyser.connect(gain);
      gain.connect(ctx.destination);

      TAPPED.set(el, { ctx, sourceNode, analyser, gain });

      if (this._enabled) this._startLoop(el);
      return true;
    }

    _startLoop(el) {
      if (this._loop) cancelAnimationFrame(this._loop);
      const node = TAPPED.get(el);
      if (!node) return;

      const buffer = new Float32Array(node.analyser.fftSize);
      const targetRms = dbToGain(this.targetDb);
      const maxBoost = dbToGain(this.maxBoostDb);

      const tick = () => {
        if (!this._enabled || this._currentEl !== el) {
          this._loop = null;
          return;
        }
        node.analyser.getFloatTimeDomainData(buffer);
        const rms = computeRms(buffer);
        if (rms > 1e-4) {
          // Gain we'd like to apply to push current RMS to target.
          let desired = targetRms / rms;
          // Clamp between attenuation (no floor — we always allow turning down)
          // and a sane boost ceiling so we don't amplify silence into hiss.
          if (desired > maxBoost) desired = maxBoost;
          // Smooth using setTargetAtTime — short attack, longer release.
          const isAttacking = desired < node.gain.gain.value;
          const tau = (isAttacking ? this.attackMs : this.releaseMs) / 1000;
          node.gain.gain.setTargetAtTime(desired, node.ctx.currentTime, tau);
        }
        this._loop = requestAnimationFrame(tick);
      };
      this._loop = requestAnimationFrame(tick);
    }

    detach() {
      if (this._loop) {
        cancelAnimationFrame(this._loop);
        this._loop = null;
      }
      this._currentEl = null;
      // We deliberately don't tear down the graph — re-tapping is expensive
      // and risky. Disabled state already routes unity gain.
    }
  }

  VolumeNormalizer.dbToGain = dbToGain;
  VolumeNormalizer.gainToDb = gainToDb;
  window.FocusFlow.VolumeNormalizer = VolumeNormalizer;
})();
