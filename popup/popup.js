/**
 * Popup script.
 *
 * Communicates with the content script via chrome.tabs.sendMessage. The popup
 * runs in its own document, so it does NOT have access to FocusFlow's
 * namespace or directly to the video. Instead it asks the content script for
 * status and dispatches actions.
 *
 * This file uses ES modules (the manifest declares popup.html as the action
 * page, which loads it as a regular HTML page), so we can use modern syntax
 * freely.
 */

const browserAPI = (typeof browser !== 'undefined') ? browser : chrome;

const $ = (selector) => document.querySelector(selector);
const root = $('.ff-popup');

const els = {
  videoTitle: $('#video-title'),
  adapterPill: $('#adapter-pill'),
  hostPill: $('#host-pill'),
  statusDot: $('#status-dot'),
  speedReadout: $('#speed-readout'),
  speedSlider: $('#speed-slider'),
  speedPresets: document.querySelectorAll('.ff-chip[data-speed]'),
  chaptersSection: $('#chapters-section'),
  chapterList: $('#chapter-list'),
  jumpBackLabel: $('#jump-back-label'),
  jumpForwardLabel: $('#jump-forward-label'),
  toggles: {
    autoNext: $('#toggle-auto-next'),
    distractionFree: $('#toggle-distraction-free'),
    muteAds: $('#toggle-mute-ads'),
    volumeNormalize: $('#toggle-volume-normalize'),
  },
  buttons: {
    jumpBack: $('#btn-jump-back'),
    jumpForward: $('#btn-jump-forward'),
    togglePlay: $('#btn-toggle-play'),
    prevVideo: $('#btn-prev-video'),
    nextVideo: $('#btn-next-video'),
    options: $('#open-options'),
  },
  autopilot: {
    toggle: $('#btn-autopilot-toggle'),
    label: $('#autopilot-label'),
    mute: $('#autopilot-mute'),
    stateBadge: $('#autopilot-state-badge'),
    hint: $('#autopilot-hint'),
  },
};

let activeTabId = null;

/* ─────────────────────────── messaging ─────────────────────────────────── */

async function getActiveTab() {
  const [tab] = await browserAPI.tabs.query({ active: true, currentWindow: true });
  return tab || null;
}

async function send(message) {
  if (activeTabId == null) return null;
  try {
    return await browserAPI.tabs.sendMessage(activeTabId, message);
  } catch {
    return null;
  }
}

/* ─────────────────────────── render ────────────────────────────────────── */

function formatTime(s) {
  if (!isFinite(s)) return '0:00';
  const total = Math.floor(s);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const sec = total % 60;
  if (h) return `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
  return `${m}:${String(sec).padStart(2, '0')}`;
}

function applyStatus(status) {
  if (!status?.ok) {
    root.dataset.state = 'empty';
    return;
  }
  root.dataset.state = 'ready';

  els.videoTitle.textContent = status.videoTitle || '—';
  els.videoTitle.title = status.videoTitle || '';
  // Friendlier adapter labels — drop the "Adapter" suffix and rename
  // "Generic" → "auto" so users see something legible rather than internal jargon.
  let adapterName = (status.adapter || 'Generic').replace(/Adapter$/i, '').toLowerCase();
  if (adapterName === 'generic' || adapterName === 'base') adapterName = 'auto';
  els.adapterPill.textContent = adapterName;
  els.hostPill.textContent = status.host || '—';

  // Status dot — playing / paused / ad.
  if (els.statusDot) {
    let s = 'paused';
    if (status.isAdPlaying) s = 'ad';
    else if (status.isPlaying) s = 'playing';
    els.statusDot.dataset.state = s;
  }

  // Speed: split readout into number + unit, update slider value AND CSS
  // variable for the gradient fill on the track.
  const speed = Number(status.speed) || 1.0;
  els.speedSlider.value = String(speed);
  applySpeedReadout(speed);
  applySliderProgress(speed);
  for (const chip of els.speedPresets) {
    const v = Number(chip.dataset.speed);
    chip.setAttribute('aria-pressed', Math.abs(v - speed) < 0.001 ? 'true' : 'false');
  }

  // Play/pause button — reflect actual state with icon swap and aria-label.
  if (els.buttons.togglePlay) {
    const playing = !!status.isPlaying;
    els.buttons.togglePlay.dataset.state = playing ? 'playing' : 'paused';
    els.buttons.togglePlay.setAttribute('aria-label', playing ? 'Pause' : 'Play');
  }

  const g = status.global || {};
  els.toggles.autoNext.checked = !!g.autoNext;
  els.toggles.distractionFree.checked = !!g.distractionFree;
  els.toggles.muteAds.checked = !!g.muteAds;
  els.toggles.volumeNormalize.checked = !!g.volumeNormalize;
  els.jumpBackLabel.textContent = String(g.backwardJumpSeconds ?? 10);
  els.jumpForwardLabel.textContent = String(g.forwardJumpSeconds ?? 10);

  // Disable playlist nav buttons if there's no playlist context.
  els.buttons.nextVideo.disabled = !status.hasPlaylist;
  els.buttons.prevVideo.disabled = !status.hasPlaylist;

  // Autopilot state.
  const ap = status.autopilot || {};
  const apActive = !!ap.active;
  els.autopilot.toggle.dataset.active = String(apActive);
  els.autopilot.label.textContent = apActive ? 'Stop Autopilot' : 'Start Autopilot';
  const apState = ap.state || 'idle';
  els.autopilot.stateBadge.dataset.state = apState;
  els.autopilot.stateBadge.textContent = apActive ? apState : 'off';

  // Update status dot for autopilot
  if (els.statusDot && apActive) {
    els.statusDot.dataset.state = 'autopilot';
  }

  // Render chapters if present.
  const chapters = status.chapters || [];
  if (chapters.length) {
    els.chaptersSection.hidden = false;
    els.chapterList.innerHTML = '';
    for (const ch of chapters) {
      const li = document.createElement('li');
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.innerHTML = `<span class="ff-time">${formatTime(ch.time)}</span><span>${escapeHtml(ch.label)}</span>`;
      btn.addEventListener('click', () => {
        send({ type: 'ff:seek-to', payload: { time: ch.time, scrollIntoView: true } });
      });
      li.appendChild(btn);
      els.chapterList.appendChild(li);
    }
  } else {
    els.chaptersSection.hidden = true;
  }
}

/** Update the split readout (number + ×). The output element keeps its
 *  inner `.ff-speed__num` and `.ff-speed__unit` spans so the typography
 *  remains differentiated. */
function applySpeedReadout(speed) {
  const num = els.speedReadout.querySelector('.ff-speed__num');
  const unit = els.speedReadout.querySelector('.ff-speed__unit');
  if (num) num.textContent = speed.toFixed(2);
  if (unit) unit.textContent = '×';
  // Fallback for screen readers — set the output's value attribute to the
  // full readable string.
  els.speedReadout.setAttribute('aria-valuenow', String(speed));
  els.speedReadout.setAttribute('aria-valuetext', `${speed.toFixed(2)} times`);
}

/** Drive the gradient fill on the slider track via a CSS custom property
 *  on the input itself. Min 0.5, Max 3.0 → percentage. */
function applySliderProgress(speed) {
  const min = 0.5, max = 3.0;
  const pct = Math.max(0, Math.min(100, ((speed - min) / (max - min)) * 100));
  els.speedSlider.style.setProperty('--ff-progress', `${pct}%`);
}

function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}

/* ─────────────────────────── interactions ──────────────────────────────── */

function bindInteractions() {
  // Speed slider — debounce so we don't spam messages.
  let sliderTimer = null;
  els.speedSlider.addEventListener('input', () => {
    const speed = Number(els.speedSlider.value);
    applySpeedReadout(speed);
    applySliderProgress(speed);
    if (sliderTimer) clearTimeout(sliderTimer);
    sliderTimer = setTimeout(() => {
      send({ type: 'ff:set-speed', payload: { speed } });
      announce(`Speed ${speed.toFixed(2)} times`);
    }, 80);
  });

  // Speed presets.
  for (const chip of els.speedPresets) {
    chip.addEventListener('click', async () => {
      const speed = Number(chip.dataset.speed);
      // Optimistic UI: mark this chip pressed immediately.
      for (const c of els.speedPresets) c.setAttribute('aria-pressed', 'false');
      chip.setAttribute('aria-pressed', 'true');
      applySpeedReadout(speed);
      applySliderProgress(speed);
      els.speedSlider.value = String(speed);
      const res = await send({ type: 'ff:set-speed', payload: { speed } });
      announce(`Speed ${speed.toFixed(2)} times`);
      if (res?.ok) refresh();
    });
  }

  // Toggles.
  els.toggles.autoNext.addEventListener('change', async () => {
    await send({ type: 'ff:toggle-auto-next' });
    announce(`Auto-next ${els.toggles.autoNext.checked ? 'on' : 'off'}`);
    refresh();
  });
  els.toggles.distractionFree.addEventListener('change', async () => {
    await send({ type: 'ff:toggle-distraction-free' });
    announce(`Focus mode ${els.toggles.distractionFree.checked ? 'on' : 'off'}`);
    refresh();
  });
  els.toggles.muteAds.addEventListener('change', async () => {
    await send({ type: 'ff:toggle-mute-ads' });
    announce(`Mute ads ${els.toggles.muteAds.checked ? 'on' : 'off'}`);
    refresh();
  });
  els.toggles.volumeNormalize.addEventListener('change', async () => {
    // No dedicated message — write storage directly. Controller listens.
    const data = await browserAPI.storage.sync.get('ff:global');
    const next = { ...(data['ff:global'] || {}), volumeNormalize: els.toggles.volumeNormalize.checked };
    await browserAPI.storage.sync.set({ 'ff:global': next });
    announce(`Volume normalization ${els.toggles.volumeNormalize.checked ? 'on' : 'off'}`);
    refresh();
  });

  // Quick action buttons.
  els.buttons.jumpBack.addEventListener('click', () => {
    send({ type: 'ff:jump-back' });
    announce(`Jumped back ${els.jumpBackLabel?.textContent || 10} seconds`);
  });
  els.buttons.jumpForward.addEventListener('click', () => {
    send({ type: 'ff:jump-forward' });
    announce(`Jumped forward ${els.jumpForwardLabel?.textContent || 10} seconds`);
  });
  els.buttons.togglePlay.addEventListener('click', async () => {
    const res = await send({ type: 'ff:toggle-play' });
    // Optimistic local state flip — immediate UI feedback even before refresh
    // returns. refresh() will reconcile from authoritative state.
    if (res?.ok) {
      const playing = !!res.isPlaying;
      els.buttons.togglePlay.dataset.state = playing ? 'playing' : 'paused';
      els.buttons.togglePlay.setAttribute('aria-label', playing ? 'Pause' : 'Play');
      if (els.statusDot) els.statusDot.dataset.state = playing ? 'playing' : 'paused';
      announce(playing ? 'Playing' : 'Paused');
    }
    refresh();
  });
  els.buttons.prevVideo.addEventListener('click', async () => {
    const res = await send({ type: 'ff:previous-video' });
    if (res?.navigated) announce('Previous video');
    refresh();
  });
  els.buttons.nextVideo.addEventListener('click', async () => {
    const res = await send({ type: 'ff:next-video' });
    if (res?.navigated) announce('Next video');
    refresh();
  });

  els.buttons.options.addEventListener('click', () => {
    if (browserAPI.runtime.openOptionsPage) browserAPI.runtime.openOptionsPage();
  });

  // Autopilot toggle.
  els.autopilot.toggle.addEventListener('click', async () => {
    const mute = els.autopilot.mute.checked;
    const res = await send({ type: 'ff:toggle-autopilot', payload: { mute } });
    if (res?.ok) {
      const ap = res.autopilot || {};
      const active = !!ap.active;
      els.autopilot.toggle.dataset.active = String(active);
      els.autopilot.label.textContent = active ? 'Stop Autopilot' : 'Start Autopilot';
      els.autopilot.stateBadge.dataset.state = ap.state || 'idle';
      els.autopilot.stateBadge.textContent = active ? (ap.state || 'idle') : 'off';
      announce(active ? 'Autopilot started' : 'Autopilot stopped');
    }
    refresh();
  });

  // Autopilot mute toggle.
  els.autopilot.mute.addEventListener('change', async () => {
    const mute = els.autopilot.mute.checked;
    await send({ type: 'ff:set-autopilot-mute', payload: { mute } });
    // Also persist to storage
    const data = await browserAPI.storage.sync.get('ff:global');
    const next = { ...(data['ff:global'] || {}), autopilotMute: mute };
    await browserAPI.storage.sync.set({ 'ff:global': next });
    announce(mute ? 'Autopilot muted' : 'Autopilot unmuted');
  });
}

async function refresh() {
  const status = await send({ type: 'ff:get-status' });
  applyStatus(status);
}

/**
 * Announce a message via the popup's polite live region. Screen readers
 * pick it up; sighted users see nothing. Used after every popup-driven
 * action to confirm what just happened.
 *
 * The clear-then-set pattern is necessary because most screen readers
 * deduplicate identical consecutive content in a live region. Setting
 * empty first and then the new text after a short tick guarantees an
 * announcement even when the message hasn't changed.
 */
const liveEl = document.getElementById('popup-live');
let _liveTimer = null;
function announce(text) {
  if (!liveEl || !text) return;
  liveEl.textContent = '';
  if (_liveTimer) clearTimeout(_liveTimer);
  _liveTimer = setTimeout(() => { liveEl.textContent = text; }, 50);
}

/* ─────────────────────────── dwell-click ───────────────────────────────── */

/**
 * Lightweight dwell-click for the popup. We can't share the content-script's
 * DwellClick class directly (different document, different window), so we
 * inline a minimal version here. Same contract: hover an element with
 * [data-ff-dwell="true"] for `dwellMs`, it fires a click().
 */
function setupPopupDwellClick(dwellMs) {
  if (!dwellMs || dwellMs <= 0) return;
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let timer = null;
  let target = null;
  let ring = null;

  function cancel() {
    if (timer) { clearTimeout(timer); timer = null; }
    if (target) { target.classList.remove('ff-dwell-armed'); target = null; }
    if (ring) { ring.remove(); ring = null; }
  }

  function findTarget(node) {
    let cur = node;
    while (cur && cur !== root) {
      if (cur.getAttribute && cur.getAttribute('data-ff-dwell') === 'true') return cur;
      cur = cur.parentElement;
    }
    return null;
  }

  root.addEventListener('pointerenter', (e) => {
    const t = findTarget(e.target);
    if (!t || t === target) return;
    cancel();
    target = t;
    t.classList.add('ff-dwell-armed');
    if (!reduced) {
      ring = document.createElement('span');
      ring.className = 'ff-dwell-ring';
      ring.setAttribute('aria-hidden', 'true');
      ring.style.setProperty('--ff-dwell-duration', `${dwellMs}ms`);
      t.appendChild(ring);
    }
    timer = setTimeout(() => {
      const fireTarget = target;
      cancel();
      if (fireTarget) fireTarget.click();
    }, dwellMs);
  }, true);

  root.addEventListener('pointerleave', (e) => {
    const t = findTarget(e.target);
    if (t && t === target) cancel();
  }, true);

  root.addEventListener('click', () => cancel(), true);
}

(async function boot() {
  bindInteractions();
  const tab = await getActiveTab();
  if (!tab?.id) {
    root.dataset.state = 'empty';
    return;
  }
  activeTabId = tab.id;
  await refresh();

  // Wire dwell-click using the user's configured dwell time (0 = off).
  try {
    const data = await browserAPI.storage.sync.get('ff:global');
    const dwellMs = data?.['ff:global']?.dwellMs || 0;
    setupPopupDwellClick(dwellMs);
  } catch (_) { /* ignore — dwell is a non-critical accessibility aid */ }
})();
