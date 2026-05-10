/**
 * Options page logic.
 *
 * Reads/writes the same storage keys as the content script:
 *   - ff:global               (numeric prefs and toggles)
 *   - ff:keyboard-bindings    (page-level keybindings)
 *   - ff:selectors:<host>     (per-host selector overrides)
 */

const browserAPI = (typeof browser !== 'undefined') ? browser : chrome;

const STORAGE_KEY_GLOBAL = 'ff:global';
const STORAGE_KEY_BINDINGS = 'ff:keyboard-bindings';

const $ = (s) => document.querySelector(s);
const $$ = (s) => Array.from(document.querySelectorAll(s));

const numericFields = {
  backwardJumpSeconds: $('#opt-back'),
  forwardJumpSeconds:  $('#opt-forward'),
  speedStep:           $('#opt-step'),
  autoNextDelaySeconds:$('#opt-autonext-delay'),
  targetLoudnessDb:    $('#opt-target-loudness'),
  pomodoroIntervalMinutes: $('#opt-pomodoro-interval'),
  pomodoroBreakMinutes:    $('#opt-pomodoro-break'),
  keyboardDebounceMs:      $('#opt-keyboard-debounce'),
  dwellMs:                 $('#opt-dwell-ms'),
  autopilotMinDelayMs:     $('#opt-autopilot-min-delay'),
  autopilotMaxDelayMs:     $('#opt-autopilot-max-delay'),
};

const toggleFields = {
  pauseOnTabHidden: $('#opt-pause-on-hidden'),
  pomodoroEnabled:  $('#opt-pomodoro-enabled'),
  iparEnabled:      $('#opt-ipar-enabled'),
  showVisualCues:   $('#opt-show-cues'),
  autopilotEnabled: $('#opt-autopilot-enabled'),
  autopilotMute:    $('#opt-autopilot-mute'),
  autopilotSkipQuiz: $('#opt-autopilot-skip-quiz'),
  autopilotMarkReadingComplete: $('#opt-autopilot-mark-reading'),
  keepAliveEnabled: $('#opt-keepalive'),
};

const hostFields = {
  host: $('#opt-host'),
  videoSelector: $('#opt-video-sel'),
  nextButtonSelector: $('#opt-next-sel'),
  prevButtonSelector: $('#opt-prev-sel'),
  adIndicatorSelector: $('#opt-ad-sel'),
  distractionSelectorsRaw: $('#opt-distraction-sel'),
};

/* ─────────────────────────── numeric prefs ──────────────────────────────── */

async function loadGlobal() {
  const data = await browserAPI.storage.sync.get(STORAGE_KEY_GLOBAL);
  const g = data[STORAGE_KEY_GLOBAL] || {};
  for (const [key, input] of Object.entries(numericFields)) {
    if (input && g[key] != null) input.value = String(g[key]);
  }
  for (const [key, input] of Object.entries(toggleFields)) {
    if (input && g[key] != null) input.checked = !!g[key];
  }
}

function attachNumericListeners() {
  for (const [key, input] of Object.entries(numericFields)) {
    if (!input) continue;
    input.addEventListener('change', async () => {
      const value = Number(input.value);
      if (!isFinite(value)) return;
      const data = await browserAPI.storage.sync.get(STORAGE_KEY_GLOBAL);
      const g = { ...(data[STORAGE_KEY_GLOBAL] || {}), [key]: value };
      await browserAPI.storage.sync.set({ [STORAGE_KEY_GLOBAL]: g });
      toast('Saved');
    });
  }
  for (const [key, input] of Object.entries(toggleFields)) {
    if (!input) continue;
    input.addEventListener('change', async () => {
      const data = await browserAPI.storage.sync.get(STORAGE_KEY_GLOBAL);
      const g = { ...(data[STORAGE_KEY_GLOBAL] || {}), [key]: !!input.checked };
      await browserAPI.storage.sync.set({ [STORAGE_KEY_GLOBAL]: g });
      toast('Saved');
    });
  }
}

/* ─────────────────────────── keyboard bindings ──────────────────────────── */

const DEFAULT_BINDINGS = {
  'shift+>': 'speed-up',
  'shift+<': 'speed-down',
  'j': 'jump-back',
  'l': 'jump-forward',
  'n': 'next-video',
  'd': 'toggle-distraction-free',
  'm': 'toggle-mute-ads',
};

// We display bindings in action -> combo orientation in the UI, but store as
// combo -> action (matching what KeyboardManager expects).
async function loadBindings() {
  const data = await browserAPI.storage.sync.get(STORAGE_KEY_BINDINGS);
  const stored = data[STORAGE_KEY_BINDINGS] || DEFAULT_BINDINGS;
  // Reverse for display.
  const actionToCombo = {};
  for (const [combo, action] of Object.entries(stored)) {
    actionToCombo[action] = combo;
  }
  for (const input of $$('input[data-binding]')) {
    const action = input.dataset.binding;
    input.value = actionToCombo[action] || '';
  }
}

function attachBindingListeners() {
  for (const input of $$('input[data-binding]')) {
    input.addEventListener('change', async () => {
      const data = await browserAPI.storage.sync.get(STORAGE_KEY_BINDINGS);
      const stored = { ...(data[STORAGE_KEY_BINDINGS] || DEFAULT_BINDINGS) };

      // Strip any existing binding for this action.
      const action = input.dataset.binding;
      for (const combo of Object.keys(stored)) {
        if (stored[combo] === action) delete stored[combo];
      }
      const newCombo = input.value.trim().toLowerCase();
      if (newCombo) stored[newCombo] = action;
      await browserAPI.storage.sync.set({ [STORAGE_KEY_BINDINGS]: stored });
    });
  }
}

/* ─────────────────────────── per-host selectors ─────────────────────────── */

function selectorsKey(host) {
  return `ff:selectors:${host}`;
}

async function loadHostConfig() {
  const host = hostFields.host.value.trim();
  if (!host) return toast('Enter a host first');
  const data = await browserAPI.storage.sync.get(selectorsKey(host));
  const cfg = data[selectorsKey(host)] || {};
  hostFields.videoSelector.value = cfg.videoSelector || '';
  hostFields.nextButtonSelector.value = cfg.nextButtonSelector || '';
  hostFields.prevButtonSelector.value = cfg.prevButtonSelector || '';
  hostFields.adIndicatorSelector.value = cfg.adIndicatorSelector || '';
  hostFields.distractionSelectorsRaw.value = (cfg.distractionSelectors || []).join(', ');
  toast(`Loaded config for ${host}`);
}

async function saveHostConfig() {
  const host = hostFields.host.value.trim();
  if (!host) return toast('Enter a host first');
  const cfg = {
    videoSelector: hostFields.videoSelector.value.trim() || null,
    nextButtonSelector: hostFields.nextButtonSelector.value.trim() || null,
    prevButtonSelector: hostFields.prevButtonSelector.value.trim() || null,
    adIndicatorSelector: hostFields.adIndicatorSelector.value.trim() || null,
    distractionSelectors: hostFields.distractionSelectorsRaw.value
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
  };
  // Drop nulls so we don't bloat storage.
  for (const k of Object.keys(cfg)) {
    if (cfg[k] == null || (Array.isArray(cfg[k]) && cfg[k].length === 0)) delete cfg[k];
  }
  await browserAPI.storage.sync.set({ [selectorsKey(host)]: cfg });
  toast(`Saved config for ${host}`);
}

/* ─────────────────────────── misc ────────────────────────────────────── */

function toast(msg) {
  const el = $('#opts-toast');
  el.textContent = msg;
  setTimeout(() => { if (el.textContent === msg) el.textContent = ''; }, 2400);
}

async function resetAll() {
  if (!confirm('Reset all FocusFlow settings to defaults? Per-site selector configs will be cleared too.')) return;
  await browserAPI.storage.sync.clear();
  await loadGlobal();
  await loadBindings();
  for (const f of Object.values(hostFields)) f.value = '';
  toast('All settings reset');
}

function openBrowserShortcuts() {
  // Each browser exposes its own shortcuts page at a different URL.
  const ua = navigator.userAgent.toLowerCase();
  let url = 'chrome://extensions/shortcuts';
  if (ua.includes('firefox')) url = 'about:addons';
  if (ua.includes('edg/')) url = 'edge://extensions/shortcuts';
  // chrome.tabs.create doesn't allow chrome:// in some contexts — fall back to alert.
  try {
    browserAPI.tabs.create({ url });
  } catch (_) {
    alert(`Open ${url} in a new tab to manage shortcuts.`);
  }
}

/* ─────────────────────────── boot ────────────────────────────────────── */

(async function boot() {
  await loadGlobal();
  await loadBindings();
  attachNumericListeners();
  attachBindingListeners();
  $('#load-host').addEventListener('click', loadHostConfig);
  $('#save-host').addEventListener('click', saveHostConfig);
  $('#reset-all').addEventListener('click', resetAll);
  $('#open-browser-shortcuts').addEventListener('click', openBrowserShortcuts);
})();
