/**
 * offscreen.js — Silent audio keepalive.
 *
 * Chrome MV3 aggressively terminates service workers after 30s of inactivity
 * and throttles background tabs. This offscreen document plays a silent audio
 * context to keep the event loop alive.
 *
 * The offscreen document is created by the service worker when autopilot is
 * active and destroyed when autopilot stops.
 */
(function () {
  'use strict';

  let ctx = null;
  let oscillator = null;

  function startSilentAudio() {
    if (ctx) return;
    try {
      ctx = new AudioContext();
      // Create a silent oscillator (gain = 0)
      oscillator = ctx.createOscillator();
      const gain = ctx.createGain();
      gain.gain.value = 0; // completely silent
      oscillator.connect(gain);
      gain.connect(ctx.destination);
      oscillator.start();
    } catch (e) {
      console.warn('[FocusFlow:Offscreen] Silent audio failed:', e.message);
    }
  }

  function stopSilentAudio() {
    try {
      if (oscillator) { oscillator.stop(); oscillator = null; }
      if (ctx) { ctx.close(); ctx = null; }
    } catch (_) { /* ignore */ }
  }

  // Listen for messages from service worker
  chrome.runtime.onMessage.addListener((msg) => {
    if (msg?.type === 'ff:keepalive-start') {
      startSilentAudio();
    } else if (msg?.type === 'ff:keepalive-stop') {
      stopSilentAudio();
    }
  });

  // Start immediately — the offscreen doc is only created when needed
  startSilentAudio();
})();
