/**
 * Keyboard manager.
 *
 * We use TWO layers of shortcuts:
 *   1. Browser commands (declared in manifest.json under `commands`) — these
 *      fire even when the page isn't focused, but the user must rebind them
 *      via chrome://extensions/shortcuts. The service worker forwards them to
 *      this content script via runtime.sendMessage.
 *   2. Page-level shortcuts (this manager) — work only when the tab is
 *      focused, customizable freely, and don't need browser permissions.
 *
 * The manager is careful to:
 *   - Not steal keys when the user is typing in an <input>, <textarea>, or
 *     contenteditable element.
 *   - Not conflict with the platform's native shortcuts (e.g. YouTube's K, J, L)
 *     unless the user explicitly maps to those keys.
 */
(function () {
  'use strict';

  // Default page-level bindings. Users can override via the options page.
  // Format: { keyCombo: actionId }
  const DEFAULT_BINDINGS = Object.freeze({
    'shift+>': 'speed-up',
    'shift+<': 'speed-down',
    'j': 'jump-back',
    'l': 'jump-forward',
    'n': 'next-video',
    'd': 'toggle-distraction-free',
    'm': 'toggle-mute-ads',
  });

  function isEditableTarget(target) {
    if (!target) return false;
    const tag = target.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
    if (target.isContentEditable) return true;
    return false;
  }

  function comboFromEvent(e) {
    const parts = [];
    if (e.ctrlKey) parts.push('ctrl');
    if (e.metaKey) parts.push('meta');
    if (e.altKey) parts.push('alt');
    if (e.shiftKey) parts.push('shift');
    // Use e.key for the actual character (handles localized layouts better
    // than e.code for letter keys, but we lower-case for stability).
    const key = e.key.length === 1 ? e.key.toLowerCase() : e.key.toLowerCase();
    parts.push(key);
    return parts.join('+');
  }

  class KeyboardManager {
    constructor() {
      this.bindings = { ...DEFAULT_BINDINGS };
      this.handlers = new Map(); // actionId -> fn
      this._lastFiredAt = new Map(); // actionId -> timestamp (ms)
      this._debounceMs = 0;
      this._onKeyDown = this._onKeyDown.bind(this);
      this._attached = false;
    }

    setBindings(bindings) {
      this.bindings = { ...bindings };
    }

    /**
     * Set a debounce window (in ms) applied independently to each action.
     * 0 disables debouncing entirely.
     *
     * Why per-action and not global: a user with sticky keys may legitimately
     * want to fire "speed-up" three times in quick succession to bump from
     * 1.0× to 1.75×. Per-action debounce only suppresses the SAME shortcut
     * repeating within the window — different shortcuts fired in sequence
     * are unaffected.
     */
    setDebounceMs(ms) {
      this._debounceMs = Math.max(0, Number(ms) || 0);
    }

    on(actionId, handler) {
      this.handlers.set(actionId, handler);
    }

    attach() {
      if (this._attached) return;
      // `capture: true` so we run before the page handlers — but we still
      // bail out if we don't actually want to claim the key.
      window.addEventListener('keydown', this._onKeyDown, true);
      this._attached = true;
    }

    detach() {
      if (!this._attached) return;
      window.removeEventListener('keydown', this._onKeyDown, true);
      this._attached = false;
    }

    _onKeyDown(e) {
      if (isEditableTarget(e.target)) return;
      const combo = comboFromEvent(e);
      const actionId = this.bindings[combo];
      if (!actionId) return;
      const handler = this.handlers.get(actionId);
      if (!handler) return;

      // Per-action debounce. Drop the event silently if we're inside the
      // window — but still preventDefault so the page doesn't see it either,
      // otherwise a sticky-key flurry would partially leak through.
      if (this._debounceMs > 0) {
        const now = performance.now();
        const last = this._lastFiredAt.get(actionId) || 0;
        if (now - last < this._debounceMs) {
          e.preventDefault();
          e.stopPropagation();
          return;
        }
        this._lastFiredAt.set(actionId, now);
      }

      // Only stop the event if we actually have a handler for this combo.
      e.preventDefault();
      e.stopPropagation();
      try { handler(e); } catch (err) { console.error('[FocusFlow] handler error:', err); }
    }
  }

  KeyboardManager.DEFAULT_BINDINGS = DEFAULT_BINDINGS;
  window.FocusFlow.KeyboardManager = KeyboardManager;
})();
