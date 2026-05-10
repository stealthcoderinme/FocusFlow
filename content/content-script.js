/**
 * content-script.js — entrypoint.
 *
 * Runs LAST in the content_scripts list. By this point all utilities and
 * adapters have registered themselves on `window.FocusFlow`. We:
 *
 *   1. Pick the right adapter for this location
 *   2. Instantiate the PlaybackController, wire keyboard manager, kick off init
 *   3. Listen for runtime messages from popup / service worker
 *
 * Note: we deliberately don't run on iframes (`all_frames: false` in manifest)
 * because most platforms have ad iframes / chat iframes and we don't want
 * duplicate controllers.
 */
(function () {
  'use strict';

  // The GenericAdapter is registered as the universal fallback.
  // Register it AFTER the more specific adapters so it's checked last.
  if (window.FocusFlow.GenericAdapter
      && !window.FocusFlow._adapterRegistry.includes(window.FocusFlow.GenericAdapter)) {
    window.FocusFlow.registerAdapter(window.FocusFlow.GenericAdapter);
  }

  const browserAPI = window.__FF_BROWSER__;
  const host = window.location.hostname;

  const AdapterClass = window.FocusFlow.selectAdapter(window.location);
  if (!AdapterClass) {
    // No adapter at all — we can stop here.
    return;
  }

  const adapter = new AdapterClass();
  const controller = new window.FocusFlow.PlaybackController({ adapter, host });
  const keyboard = new window.FocusFlow.KeyboardManager();

  // Bind keyboard handlers to controller actions.
  keyboard.on('speed-up', () => controller.bumpSpeed(controller.global.speedStep));
  keyboard.on('speed-down', () => controller.bumpSpeed(-controller.global.speedStep));
  keyboard.on('jump-back', () => controller.jumpBack());
  keyboard.on('jump-forward', () => controller.jumpForward());
  keyboard.on('next-video', () => controller.nextVideo());
  keyboard.on('toggle-distraction-free', () => controller.toggleDistractionFree());
  keyboard.on('toggle-mute-ads', () => controller.toggleMuteAds());

  // Apply keyboard debounce setting and keep it in sync with storage.
  // We read from the change payload directly rather than from controller.global
  // because storage listeners fire in registration order — content-script's
  // listener was registered before the controller's, so controller.global may
  // not yet reflect the new value when this fires.
  const applyKeyboardDebounce = (settings) => {
    keyboard.setDebounceMs(settings?.keyboardDebounceMs || 0);
  };
  window.FocusFlow.Storage.onChange((changes, area) => {
    if (area !== 'sync') return;
    const next = changes['ff:global']?.newValue;
    if (next) applyKeyboardDebounce(next);
  });

  // Boot sequence.
  (async () => {
    try {
      // Adapter init may be async (GenericAdapter loads selectors from storage).
      await Promise.resolve(adapter.init());
      await controller.init();
      applyKeyboardDebounce(controller.global);
      keyboard.attach();
    } catch (e) {
      console.error('[FocusFlow] init failed:', e);
    }
  })();

  // Tear down when the page unloads. (Service-worker messages will also be
  // invalidated by the browser at that point.)
  window.addEventListener('pagehide', () => {
    try { keyboard.detach(); } catch (_) { /* ignore */ }
    try { controller.destroy(); } catch (_) { /* ignore */ }
    try { adapter.destroy(); } catch (_) { /* ignore */ }
  });

  /* ───────────────────────── runtime messages ───────────────────────────── */

  // Popup / service worker -> content script bridge.
  // Message shape: { type: 'ff:<action>', payload?: any }
  browserAPI.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (!msg || typeof msg.type !== 'string' || !msg.type.startsWith('ff:')) return false;

    (async () => {
      try {
        switch (msg.type) {
          case 'ff:get-status': {
            sendResponse({
              ok: true,
              host,
              adapter: AdapterClass.name,
              videoTitle: adapter.getVideoTitle(),
              videoId: adapter.getVideoId(),
              isPlaying: adapter.isPlaying(),
              speed: adapter.getPlaybackRate(),
              hasPlaylist: adapter.hasPlaylist(),
              chapters: adapter.getChapters(),
              isAdPlaying: adapter.isAdPlaying(),
              global: controller.global,
              domain: controller.domain,
              autopilot: controller.getAutopilotState(),
            });
            return;
          }
          case 'ff:set-speed':
            await controller.setSpeed(msg.payload?.speed);
            sendResponse({ ok: true, speed: adapter.getPlaybackRate() });
            return;
          case 'ff:toggle-play':
            controller.togglePlay();
            // Wait briefly for the play()/pause() to take effect. Direct
            // videoEl.play() returns a promise; the native-button fallback
            // takes another ~350ms. 400ms is enough for the common case.
            await new Promise((r) => setTimeout(r, 400));
            sendResponse({ ok: true, isPlaying: adapter.isPlaying() });
            return;
          case 'ff:jump-back':
            controller.jumpBack();
            sendResponse({ ok: true });
            return;
          case 'ff:jump-forward':
            controller.jumpForward();
            sendResponse({ ok: true });
            return;
          case 'ff:next-video':
            sendResponse({ ok: true, navigated: controller.nextVideo() });
            return;
          case 'ff:previous-video':
            sendResponse({ ok: true, navigated: controller.previousVideo() });
            return;
          case 'ff:seek-to':
            controller.seekToChapter(
              msg.payload?.time || 0,
              { scrollIntoView: !!msg.payload?.scrollIntoView }
            );
            sendResponse({ ok: true });
            return;
          case 'ff:toggle-auto-next':
            await controller.toggleAutoNext();
            sendResponse({ ok: true, autoNext: controller.global.autoNext });
            return;
          case 'ff:toggle-distraction-free':
            await controller.toggleDistractionFree();
            sendResponse({ ok: true, distractionFree: controller.global.distractionFree });
            return;
          case 'ff:toggle-mute-ads':
            await controller.toggleMuteAds();
            sendResponse({ ok: true, muteAds: controller.global.muteAds });
            return;
          case 'ff:toggle-autopilot': {
            const mute = msg.payload?.mute;
            const active = controller.toggleAutopilot({ mute });
            sendResponse({ ok: true, autopilot: controller.getAutopilotState() });
            return;
          }
          case 'ff:get-autopilot-status':
            sendResponse({ ok: true, autopilot: controller.getAutopilotState() });
            return;
          case 'ff:set-autopilot-mute': {
            const autopilotMute = !!msg.payload?.mute;
            if (controller.autopilot._enabled) {
              controller.autopilot._muted = autopilotMute;
              if (autopilotMute) {
                controller.autopilot._applyMute();
              } else {
                controller.autopilot._restoreMute();
              }
            }
            sendResponse({ ok: true });
            return;
          }
          default:
            sendResponse({ ok: false, error: 'unknown message type' });
        }
      } catch (e) {
        sendResponse({ ok: false, error: String(e?.message || e) });
      }
    })();

    // Returning true tells the runtime we'll call sendResponse asynchronously.
    return true;
  });
})();
