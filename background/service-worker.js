/**
 * Background service worker — v2.0.0.
 *
 * Responsibilities:
 *   - Forward chrome.commands keyboard events to the active tab's content script.
 *   - Provide a webNavigation hook for SPAs.
 *   - Act as a relay between popup.js and the active tab.
 *   - Keepalive via chrome.alarms when autopilot is active.
 *   - Manage offscreen document for silent audio keepalive.
 *   - Track autopilot state across tabs.
 */

const COMMAND_TO_MESSAGE = Object.freeze({
  'toggle-play':              { type: 'ff:toggle-play' },
  'speed-up':                 { type: 'ff:set-speed-delta', payload: { delta: +0.25 } },
  'speed-down':               { type: 'ff:set-speed-delta', payload: { delta: -0.25 } },
  'next-video':               { type: 'ff:next-video' },
  'toggle-distraction-free':  { type: 'ff:toggle-distraction-free' },
  'toggle-autopilot':         { type: 'ff:toggle-autopilot' },
});

const KEEPALIVE_ALARM = 'ff-keepalive';
let autopilotActiveTabId = null;

async function sendToActiveTab(message) {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) return null;
  try {
    return await chrome.tabs.sendMessage(tab.id, message);
  } catch (_e) {
    return null;
  }
}

async function sendToTab(tabId, message) {
  if (!tabId) return null;
  try {
    return await chrome.tabs.sendMessage(tabId, message);
  } catch (_e) {
    return null;
  }
}

/* ─────────────────────── keepalive ──────────────────────────────────────── */

async function startKeepalive() {
  try {
    await chrome.alarms.create(KEEPALIVE_ALARM, { periodInMinutes: 0.4 });
  } catch (_) { /* ignore */ }
  await ensureOffscreen();
}

async function stopKeepalive() {
  try { await chrome.alarms.clear(KEEPALIVE_ALARM); } catch (_) { /* ignore */ }
  await closeOffscreen();
}

async function ensureOffscreen() {
  if (typeof chrome.offscreen === 'undefined') return;
  try {
    const contexts = await chrome.runtime.getContexts({
      contextTypes: ['OFFSCREEN_DOCUMENT'],
    });
    if (contexts.length > 0) return;
    await chrome.offscreen.createDocument({
      url: 'background/offscreen.html',
      reasons: ['AUDIO_PLAYBACK'],
      justification: 'Silent audio keepalive for autopilot mode',
    });
  } catch (e) {
    if (!e.message?.includes('already exists')) {
      console.warn('[FocusFlow:BG] offscreen creation failed:', e.message);
    }
  }
}

async function closeOffscreen() {
  if (typeof chrome.offscreen === 'undefined') return;
  try { await chrome.offscreen.closeDocument(); } catch (_) { /* ignore */ }
}

/* ─────────────────────── alarm handler ──────────────────────────────────── */

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name !== KEEPALIVE_ALARM) return;
  if (autopilotActiveTabId) {
    const status = await sendToTab(autopilotActiveTabId, { type: 'ff:get-status' });
    if (!status?.ok) {
      autopilotActiveTabId = null;
      await stopKeepalive();
    }
  }
});

/* ─────────────────────── command handler ────────────────────────────────── */

chrome.commands.onCommand.addListener(async (command) => {
  const message = COMMAND_TO_MESSAGE[command];
  if (!message) return;

  if (message.type === 'ff:set-speed-delta') {
    const status = await sendToActiveTab({ type: 'ff:get-status' });
    if (!status?.ok) return;
    const next = (status.speed || 1.0) + message.payload.delta;
    await sendToActiveTab({ type: 'ff:set-speed', payload: { speed: next } });
  } else {
    await sendToActiveTab(message);
  }
});

/* ─────────────────────── message handler ────────────────────────────────── */

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg?.type) return false;

  if (msg.type === 'ff:autopilot-state') {
    const active = !!msg.payload?.active;
    if (active) {
      autopilotActiveTabId = sender.tab?.id || null;
      startKeepalive();
    } else {
      if (sender.tab?.id === autopilotActiveTabId) {
        autopilotActiveTabId = null;
      }
      stopKeepalive();
    }
    sendResponse({ ok: true });
    return false;
  }

  if (msg.type === 'ff:bg-relay') {
    sendToActiveTab(msg.payload).then((res) => sendResponse(res));
    return true;
  }

  if (msg.type === 'ff:get-autopilot-tab') {
    sendResponse({ tabId: autopilotActiveTabId });
    return false;
  }

  return false;
});

/* ─────────────────────── tab removal cleanup ───────────────────────────── */

chrome.tabs.onRemoved.addListener((tabId) => {
  if (tabId === autopilotActiveTabId) {
    autopilotActiveTabId = null;
    stopKeepalive();
  }
});

/* ─────────────────────── install defaults ───────────────────────────────── */

chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  if (reason !== 'install') return;
  const { 'ff:global': existing } = await chrome.storage.sync.get('ff:global');
  if (existing) return;
  await chrome.storage.sync.set({
    'ff:global': {
      autoNext: false,
      autoNextDelaySeconds: 3,
      distractionFree: false,
      muteAds: true,
      volumeNormalize: false,
      targetLoudnessDb: -16,
      backwardJumpSeconds: 10,
      forwardJumpSeconds: 10,
      speedStep: 0.25,
      minSpeed: 0.5,
      maxSpeed: 3.0,
      showVisualCues: true,
      pauseOnTabHidden: false,
      pomodoroEnabled: false,
      pomodoroIntervalMinutes: 25,
      pomodoroBreakMinutes: 5,
      keyboardDebounceMs: 0,
      scrollVideoIntoViewOnSeek: true,
      iparEnabled: false,
      dwellMs: 0,
      autopilotEnabled: false,
      autopilotMute: true,
      autopilotMinDelayMs: 600,
      autopilotMaxDelayMs: 2200,
      autopilotSkipQuiz: true,
      autopilotMarkReadingComplete: true,
      keepAliveEnabled: true,
    },
  });
});
