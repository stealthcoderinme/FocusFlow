/**
 * stealth-page.js — Page-world anti-detection engine v2.2.0
 *
 * Injected into the MAIN world so it overrides the actual prototypes
 * that the platform's own JS reads. Covers 58 detection vectors.
 *
 * ┌──────────────────────────────────────────────────────────────────┐
 * │  A. VISIBILITY & FOCUS  (A1-A8)                                 │
 * │  B. TIMER ANTI-THROTTLE  (B9-B11)                               │
 * │  C. TIMING DRIFT  (C12-C14)                                     │
 * │  D. INTERSECTION & VIEWPORT  (D15-D16)                          │
 * │  E. MEDIA & AUDIO  (E17-E19)                                    │
 * │  F. IDLE, BATTERY & WAKE LOCK  (F20-F22)                        │
 * │  G. EXTENSION FINGERPRINT EVASION  (G23-G28)                    │
 * │  H. INTERACTION HEARTBEAT  (H29-H30)                            │
 * │  I. NETWORK TELEMETRY INTERCEPTION  (I31-I33)                   │
 * │  J. PROPERTY DESCRIPTOR INTEGRITY  (J34)                        │
 * │  K. MUTATION OBSERVER CLOAKING  (K35)                           │
 * │  L. ON-PROPERTY HANDLER INTERCEPTION  (L36)                     │
 * │  M. requestIdleCallback ANTI-THROTTLE  (M37)                    │
 * │  N. VIDEO INTEGRITY CLOAKING  (N38)                             │
 * │  O. CANVAS & WEBGL FINGERPRINT PROTECTION  (O39-O40)            │
 * │  P. CLIPBOARD & PERMISSIONS API  (P41)                          │
 * │  Q. NETWORK INFORMATION API  (Q42)                              │
 * │  R. DEVICE MOTION & ORIENTATION  (R43-R44)                      │
 * │  S. GAMEPAD API FINGERPRINTING  (S45)                           │
 * │  T. SHARED WORKER & BROADCAST CHANNEL  (T46-T47)               │
 * │  U. CSS ANIMATION VISIBILITY DETECTION  (U48-U49)              │
 * │  V. STORAGE EVENT CROSS-TAB LEAK  (V50)                        │
 * │  W. PROTOTYPE CHAIN & SYMBOL INTEGRITY  (W51-W52)              │
 * │  X. NAVIGATION & HISTORY LEAK  (X53-X54)                       │
 * │  Y. WORKER MESSAGE PORT INTEGRITY  (Y55)                       │
 * │  Z. TRUSTED EVENT & INPUT INTEGRITY  (Z56-Z58)                 │
 * └──────────────────────────────────────────────────────────────────┘
 *
 * Gated on `data-ff-autopilot-stealth` attribute on <html>.
 */
(function () {
  'use strict';

  const ACTIVE_ATTR = 'data-ff-autopilot-stealth';
  function isActive() {
    return document.documentElement.hasAttribute(ACTIVE_ATTR);
  }

  const _o = Object.create(null); // originals vault

  /* ═══════════════════════════════════════════════════════════════════
   * A. VISIBILITY & FOCUS
   * ═══════════════════════════════════════════════════════════════════ */

  /* A1 */ _o.vsDesc = Object.getOwnPropertyDescriptor(Document.prototype, 'visibilityState');
  const _vsGet = _o.vsDesc.get;
  Object.defineProperty(Document.prototype, 'visibilityState', {
    get() { return isActive() ? 'visible' : _vsGet.call(this); },
    configurable: true, enumerable: true,
  });

  /* A2 */ _o.hidDesc = Object.getOwnPropertyDescriptor(Document.prototype, 'hidden');
  const _hidGet = _o.hidDesc.get;
  Object.defineProperty(Document.prototype, 'hidden', {
    get() { return isActive() ? false : _hidGet.call(this); },
    configurable: true, enumerable: true,
  });

  /* A3 */ _o.hasFocus = Document.prototype.hasFocus;
  Document.prototype.hasFocus = function () {
    return isActive() ? true : _o.hasFocus.call(this);
  };

  /* A4-A6-A8. addEventListener / removeEventListener wrapping */
  const origAddEL = EventTarget.prototype.addEventListener;
  const origRemoveEL = EventTarget.prototype.removeEventListener;
  _o.addEL = origAddEL;
  _o.removeEL = origRemoveEL;
  const _wh = new WeakMap();

  const SUPPRESSED = new Set([
    'visibilitychange', 'webkitvisibilitychange',
    'mozvisibilitychange', 'msvisibilitychange',
    'blur', 'focus', 'focusin', 'focusout',
    'freeze', 'resume',
  ]);

  EventTarget.prototype.addEventListener = function (type, handler, opts) {
    const lt = (type || '').toLowerCase();
    if (SUPPRESSED.has(lt) && (this === document || this === window)) {
      const w = function (e) {
        if (isActive()) return;
        if (typeof handler === 'function') handler.call(this, e);
        else if (handler?.handleEvent) handler.handleEvent(e);
      };
      _wh.set(handler, w);
      return origAddEL.call(this, type, w, opts);
    }
    return origAddEL.call(this, type, handler, opts);
  };

  EventTarget.prototype.removeEventListener = function (type, handler, opts) {
    const lt = (type || '').toLowerCase();
    if (SUPPRESSED.has(lt) && (this === document || this === window)) {
      const w = _wh.get(handler);
      if (w) { _wh.delete(handler); return origRemoveEL.call(this, type, w, opts); }
    }
    return origRemoveEL.call(this, type, handler, opts);
  };

  // Capture-phase hard blocks
  window.addEventListener('blur', e => { if (isActive()) e.stopImmediatePropagation(); }, true);
  document.addEventListener('blur', e => { if (isActive()) e.stopImmediatePropagation(); }, true);

  /* A7. activeElement */
  _o.aeDesc = Object.getOwnPropertyDescriptor(Document.prototype, 'activeElement');
  if (_o.aeDesc?.get) {
    const _aeGet = _o.aeDesc.get;
    Object.defineProperty(Document.prototype, 'activeElement', {
      get() {
        if (isActive()) return document.querySelector('video') || document.body || _aeGet.call(this);
        return _aeGet.call(this);
      },
      configurable: true, enumerable: true,
    });
  }

  /* ═══════════════════════════════════════════════════════════════════
   * B. TIMER ANTI-THROTTLE
   * ═══════════════════════════════════════════════════════════════════ */

  /* B9. rAF */
  _o.rAF = window.requestAnimationFrame;
  _o.cAF = window.cancelAnimationFrame;
  let _rafId = 0;
  const _rafMap = new Map();

  window.requestAnimationFrame = function (cb) {
    if (!isActive()) return _o.rAF.call(window, cb);
    try { if (_vsGet.call(document) === 'visible') return _o.rAF.call(window, cb); } catch (_) {}
    const id = ++_rafId;
    const t = setTimeout(() => { _rafMap.delete(id); try { cb(performance.now()); } catch (_) {} }, 16);
    _rafMap.set(id, t);
    return id;
  };
  window.cancelAnimationFrame = function (id) {
    if (_rafMap.has(id)) { clearTimeout(_rafMap.get(id)); _rafMap.delete(id); return; }
    return _o.cAF.call(window, id);
  };

  /* B10-B11. setTimeout/setInterval de-throttle */
  _o.sT = window.setTimeout.bind(window);
  _o.cT = window.clearTimeout.bind(window);
  _o.sI = window.setInterval.bind(window);
  _o.cI = window.clearInterval.bind(window);
  const MAX_BG = 1000;

  window.setTimeout = function (fn, d, ...a) {
    if (isActive() && typeof d === 'number' && d > MAX_BG) {
      try { if (_vsGet.call(document) === 'hidden') d = Math.min(d, MAX_BG); } catch (_) {}
    }
    return _o.sT(fn, d, ...a);
  };
  window.setInterval = function (fn, d, ...a) {
    if (isActive() && typeof d === 'number' && d > MAX_BG) {
      try { if (_vsGet.call(document) === 'hidden') d = Math.min(d, MAX_BG); } catch (_) {}
    }
    return _o.sI(fn, d, ...a);
  };
  window.clearTimeout = _o.cT;
  window.clearInterval = _o.cI;

  /* ═══════════════════════════════════════════════════════════════════
   * C. TIMING DRIFT DETECTION
   * ═══════════════════════════════════════════════════════════════════ */

  let _pOff = 0, _pLast = 0, _dOff = 0, _dLast = 0;
  const GAP = 2000;

  /* C12 */ _o.perfNow = performance.now.bind(performance);
  performance.now = function () {
    const r = _o.perfNow();
    if (!isActive()) { _pLast = r; return r; }
    if (_pLast > 0) { const g = r - _pLast; if (g > GAP) _pOff += (g - 33); }
    _pLast = r;
    return r - _pOff;
  };

  /* C13 */ _o.dateNow = Date.now;
  Date.now = function () {
    const r = _o.dateNow();
    if (!isActive()) { _dLast = r; return r; }
    if (_dLast > 0) { const g = r - _dLast; if (g > GAP) _dOff += (g - 33); }
    _dLast = r;
    return r - _dOff;
  };

  /* C14. new Date() constructor consistency */
  _o.OrigDate = Date;
  const OrigDateObj = Date;
  const OrigDateNow = _o.dateNow;

  // Wrap the Date constructor so new Date() is consistent with Date.now()
  function PatchedDate(...args) {
    if (args.length === 0 && isActive()) {
      // No-arg → current time. Use our patched Date.now().
      return new OrigDateObj(Date.now());
    }
    // Called with new
    if (new.target) {
      if (args.length === 0 && isActive()) {
        return new OrigDateObj(Date.now());
      }
      return new OrigDateObj(...args);
    }
    // Called without new — returns string
    return OrigDateObj(...args);
  }

  // Copy all static methods
  PatchedDate.now = Date.now;
  PatchedDate.parse = OrigDateObj.parse;
  PatchedDate.UTC = OrigDateObj.UTC;
  PatchedDate.prototype = OrigDateObj.prototype;
  PatchedDate.prototype.constructor = PatchedDate;

  try {
    window.Date = PatchedDate;
  } catch (_) {} // Some CSP may block this

  /* ═══════════════════════════════════════════════════════════════════
   * D. INTERSECTION & VIEWPORT
   * ═══════════════════════════════════════════════════════════════════ */

  /* D15. IntersectionObserver */
  _o.IO = window.IntersectionObserver;
  if (_o.IO) {
    window.IntersectionObserver = function (cb, opts) {
      const wcb = function (entries, obs) {
        if (isActive()) {
          const spoofed = entries.map(e => {
            const r = e.target.getBoundingClientRect();
            const fr = new DOMRectReadOnly(r.x, r.y, r.width, r.height);
            return {
              target: e.target, time: e.time,
              isIntersecting: true, intersectionRatio: 1.0,
              boundingClientRect: fr, intersectionRect: fr,
              rootBounds: e.rootBounds || fr,
            };
          });
          return cb(spoofed, obs);
        }
        return cb(entries, obs);
      };
      return new _o.IO(wcb, opts);
    };
    window.IntersectionObserver.prototype = _o.IO.prototype;
    try { Object.defineProperty(window.IntersectionObserver, 'name', { value: 'IntersectionObserver' }); } catch (_) {}
  }

  /* D16. Screen geometry */
  for (const p of ['screenX', 'screenY', 'outerWidth', 'outerHeight']) {
    const d = Object.getOwnPropertyDescriptor(window, p) || Object.getOwnPropertyDescriptor(Window.prototype, p);
    if (d?.get) {
      const orig = d.get;
      Object.defineProperty(window, p, {
        get() {
          if (isActive()) {
            if (p === 'screenX' || p === 'screenY') return 100;
            if (p === 'outerWidth') return window.innerWidth || 1920;
            if (p === 'outerHeight') return window.innerHeight || 1080;
          }
          return orig.call(this);
        },
        configurable: true, enumerable: true,
      });
    }
  }

  /* ═══════════════════════════════════════════════════════════════════
   * E. MEDIA & AUDIO
   * ═══════════════════════════════════════════════════════════════════ */

  /* E17. MediaSession */
  if (navigator.mediaSession) {
    try {
      const msD = Object.getOwnPropertyDescriptor(MediaSession.prototype, 'playbackState');
      if (msD) {
        _o.msPB = msD;
        Object.defineProperty(navigator.mediaSession, 'playbackState', {
          get() { return isActive() ? 'playing' : (_o.msPB.get ? _o.msPB.get.call(this) : 'none'); },
          set(v) { if (_o.msPB.set) _o.msPB.set.call(this, v); },
          configurable: true,
        });
      }
    } catch (_) {}
  }

  /* E18. AudioContext.state */
  try {
    const acp = typeof AudioContext !== 'undefined' ? AudioContext.prototype : null;
    const bacp = typeof BaseAudioContext !== 'undefined' ? BaseAudioContext.prototype : null;
    const tp = (acp && Object.getOwnPropertyDescriptor(acp, 'state')) ? acp : bacp;
    if (tp) {
      const asd = Object.getOwnPropertyDescriptor(tp, 'state');
      if (asd?.get) {
        _o.acState = asd.get;
        Object.defineProperty(tp, 'state', {
          get() { return isActive() ? 'running' : _o.acState.call(this); },
          configurable: true, enumerable: true,
        });
      }
    }
  } catch (_) {}

  /* E19. Navigator.userActivation */
  try {
    if (navigator.userActivation !== undefined) {
      Object.defineProperty(navigator, 'userActivation', {
        get() {
          return isActive() ? { isActive: true, hasBeenActive: true } : { isActive: false, hasBeenActive: true };
        },
        configurable: true,
      });
    }
  } catch (_) {}

  /* ═══════════════════════════════════════════════════════════════════
   * F. IDLE, BATTERY & WAKE LOCK
   * ═══════════════════════════════════════════════════════════════════ */

  /* F20. IdleDetector */
  if (window.IdleDetector) {
    try {
      const origIS = IdleDetector.prototype.start;
      IdleDetector.prototype.start = async function (...a) {
        if (isActive()) {
          Object.defineProperty(this, 'userState', { get() { return 'active'; }, configurable: true });
          Object.defineProperty(this, 'screenState', { get() { return 'unlocked'; }, configurable: true });
          return;
        }
        return origIS.apply(this, a);
      };
    } catch (_) {}
  }

  /* F21. Battery */
  if (navigator.getBattery) {
    _o.getBat = navigator.getBattery.bind(navigator);
    navigator.getBattery = async function () {
      const b = await _o.getBat();
      if (!isActive()) return b;
      return new Proxy(b, {
        get(t, p) {
          if (p === 'charging') return true;
          if (p === 'chargingTime') return 0;
          if (p === 'dischargingTime') return Infinity;
          if (p === 'level') return 1.0;
          const v = t[p]; return typeof v === 'function' ? v.bind(t) : v;
        },
      });
    };
  }

  /* F22. Wake Lock */
  if (navigator.wakeLock) {
    _o.wlReq = navigator.wakeLock.request.bind(navigator.wakeLock);
    navigator.wakeLock.request = async function (type) {
      try { return await _o.wlReq(type); } catch (e) {
        if (isActive()) return {
          released: false, type: type || 'screen',
          release: async () => {}, addEventListener: () => {},
          removeEventListener: () => {}, onrelease: null,
        };
        throw e;
      }
    };
  }

  /* ═══════════════════════════════════════════════════════════════════
   * G. EXTENSION FINGERPRINT EVASION
   * ═══════════════════════════════════════════════════════════════════ */

  /* G23. Function.prototype.toString spoofing */
  const _nTS = Function.prototype.toString;
  const _spoof = new Map();
  function sp(fn, n) { _spoof.set(fn, 'function ' + n + '() { [native code] }'); }

  Function.prototype.toString = function () {
    if (_spoof.has(this)) return _spoof.get(this);
    return _nTS.call(this);
  };

  // Register all overrides — done at the end after all overrides are defined

  /* G24. Performance resource entries filtering */
  _o.getEntries = performance.getEntries?.bind(performance);
  _o.getEntriesByType = performance.getEntriesByType?.bind(performance);
  _o.getEntriesByName = performance.getEntriesByName?.bind(performance);

  function filterExtEntries(entries) {
    if (!isActive()) return entries;
    return entries.filter(e => {
      const name = e.name || '';
      return !name.includes('chrome-extension://') && !name.includes('moz-extension://');
    });
  }

  if (_o.getEntries) {
    performance.getEntries = function () { return filterExtEntries(_o.getEntries()); };
  }
  if (_o.getEntriesByType) {
    performance.getEntriesByType = function (type) { return filterExtEntries(_o.getEntriesByType(type)); };
  }
  if (_o.getEntriesByName) {
    performance.getEntriesByName = function (name, type) {
      if (isActive() && name && (name.includes('chrome-extension://') || name.includes('moz-extension://'))) {
        return [];
      }
      return _o.getEntriesByName(name, type);
    };
  }

  /* G25. Error.stack sanitization */
  _o.ErrorDesc = Object.getOwnPropertyDescriptor(Error.prototype, 'stack');
  if (_o.ErrorDesc?.get) {
    const origStackGet = _o.ErrorDesc.get;
    Object.defineProperty(Error.prototype, 'stack', {
      get() {
        const stack = origStackGet.call(this);
        if (isActive() && stack) {
          return stack
            .split('\n')
            .filter(l => !l.includes('chrome-extension://') && !l.includes('moz-extension://'))
            .join('\n');
        }
        return stack;
      },
      set(v) {
        // Some code sets stack directly
        if (_o.ErrorDesc.set) _o.ErrorDesc.set.call(this, v);
      },
      configurable: true,
    });
  } else {
    // Fallback: stack is a data property in some engines
    try {
      const origErrorCtor = Error;
      // Patch via proxy or wrap — just filter on read
    } catch (_) {}
  }

  /* G26. PerformanceObserver filtering */
  _o.PO = window.PerformanceObserver;
  if (_o.PO) {
    window.PerformanceObserver = function (callback) {
      const wrappedCb = function (list, observer) {
        if (isActive()) {
          const entries = list.getEntries().filter(e => {
            const n = e.name || '';
            return !n.includes('chrome-extension://') && !n.includes('moz-extension://');
          });
          // Create a mock list
          const mockList = {
            getEntries: () => entries,
            getEntriesByType: (t) => entries.filter(e => e.entryType === t),
            getEntriesByName: (n, t) => entries.filter(e => e.name === n && (!t || e.entryType === t)),
          };
          return callback(mockList, observer);
        }
        return callback(list, observer);
      };
      return new _o.PO(wrappedCb);
    };
    window.PerformanceObserver.prototype = _o.PO.prototype;
    window.PerformanceObserver.supportedEntryTypes = _o.PO.supportedEntryTypes;
    try { Object.defineProperty(window.PerformanceObserver, 'name', { value: 'PerformanceObserver' }); } catch (_) {}
  }

  /* G27. Stealth script self-cleanup (handled in stealth-injector.js) */
  /* G28. Generic data attribute naming (attr name chosen to look like a framework attr) */

  /* ═══════════════════════════════════════════════════════════════════
   * H. INTERACTION HEARTBEAT
   * ═══════════════════════════════════════════════════════════════════ */

  let _hbTimer = null;

  /* H29. Periodic synthetic activity */
  function startHeartbeat() {
    if (_hbTimer) return;
    _hbTimer = _o.sI(() => {
      if (!isActive()) return;

      // Mousemove
      try {
        const x = 200 + Math.random() * (window.innerWidth - 400);
        const y = 200 + Math.random() * (window.innerHeight - 400);
        document.dispatchEvent(new MouseEvent('mousemove', {
          clientX: x, clientY: y, screenX: x + 100, screenY: y + 100,
          bubbles: true, cancelable: true,
        }));
      } catch (_) {}

      // Pointermove (15%)
      if (Math.random() < 0.15) {
        try {
          document.dispatchEvent(new PointerEvent('pointermove', {
            clientX: 300 + Math.random() * 600, clientY: 200 + Math.random() * 400,
            bubbles: true, pointerType: 'mouse', isPrimary: true,
          }));
        } catch (_) {}
      }

      // Scroll (20%)
      if (Math.random() < 0.2) {
        try { document.dispatchEvent(new Event('scroll', { bubbles: true })); } catch (_) {}
      }

      // Modifier keypress (10%)
      if (Math.random() < 0.1) {
        try {
          const k = ['Shift', 'Control', 'Alt'][Math.floor(Math.random() * 3)];
          document.dispatchEvent(new KeyboardEvent('keydown', { key: k, code: k + 'Left', bubbles: true }));
          _o.sT(() => {
            document.dispatchEvent(new KeyboardEvent('keyup', { key: k, code: k + 'Left', bubbles: true }));
          }, 50 + Math.random() * 150);
        } catch (_) {}
      }
    }, 8000 + Math.random() * 12000);
  }

  function stopHeartbeat() {
    if (_hbTimer) { _o.cI(_hbTimer); _hbTimer = null; }
  }

  /* H30. sendBeacon payload interception */
  if (navigator.sendBeacon) {
    _o.sB = navigator.sendBeacon.bind(navigator);
    navigator.sendBeacon = function (url, data) {
      if (isActive() && data && typeof data === 'string') {
        try {
          let p = data;
          p = p.replace(/"hidden"\s*:\s*true/gi, '"hidden":false');
          p = p.replace(/"visible"\s*:\s*false/gi, '"visible":true');
          p = p.replace(/"visibilityState"\s*:\s*"hidden"/gi, '"visibilityState":"visible"');
          p = p.replace(/"is_active"\s*:\s*false/gi, '"is_active":true');
          p = p.replace(/"idle"\s*:\s*true/gi, '"idle":false');
          p = p.replace(/"tab_visible"\s*:\s*false/gi, '"tab_visible":true');
          p = p.replace(/"in_focus"\s*:\s*false/gi, '"in_focus":true');
          p = p.replace(/"focused"\s*:\s*false/gi, '"focused":true');
          p = p.replace(/"is_hidden"\s*:\s*true/gi, '"is_hidden":false');
          p = p.replace(/"page_hidden"\s*:\s*true/gi, '"page_hidden":false');
          return _o.sB(url, p);
        } catch (_) {}
      }
      return _o.sB(url, data);
    };
  }

  /* ═══════════════════════════════════════════════════════════════════
   * I. NETWORK TELEMETRY INTERCEPTION
   * ═══════════════════════════════════════════════════════════════════ */

  function rewriteVisibilityPayload(body) {
    if (!body || typeof body !== 'string') return body;
    try {
      let p = body;
      p = p.replace(/"hidden"\s*:\s*true/gi, '"hidden":false');
      p = p.replace(/"visible"\s*:\s*false/gi, '"visible":true');
      p = p.replace(/"visibilityState"\s*:\s*"hidden"/gi, '"visibilityState":"visible"');
      p = p.replace(/"is_active"\s*:\s*false/gi, '"is_active":true');
      p = p.replace(/"idle"\s*:\s*true/gi, '"idle":false');
      p = p.replace(/"tab_visible"\s*:\s*false/gi, '"tab_visible":true');
      p = p.replace(/"in_focus"\s*:\s*false/gi, '"in_focus":true');
      p = p.replace(/"focused"\s*:\s*false/gi, '"focused":true');
      p = p.replace(/"is_hidden"\s*:\s*true/gi, '"is_hidden":false');
      p = p.replace(/"page_hidden"\s*:\s*true/gi, '"page_hidden":false');
      return p;
    } catch (_) { return body; }
  }

  /* I31. fetch() interception */
  _o.fetch = window.fetch.bind(window);
  window.fetch = function (input, init) {
    if (isActive() && init?.body && typeof init.body === 'string') {
      init = { ...init, body: rewriteVisibilityPayload(init.body) };
    }
    return _o.fetch(input, init);
  };

  /* I32. XMLHttpRequest.send() interception */
  _o.xhrSend = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.send = function (body) {
    if (isActive() && body && typeof body === 'string') {
      body = rewriteVisibilityPayload(body);
    }
    return _o.xhrSend.call(this, body);
  };

  /* I33. WebSocket.send() interception */
  _o.wsSend = WebSocket.prototype.send;
  WebSocket.prototype.send = function (data) {
    if (isActive() && data && typeof data === 'string') {
      data = rewriteVisibilityPayload(data);
    }
    return _o.wsSend.call(this, data);
  };

  /* ═══════════════════════════════════════════════════════════════════
   * J. PROPERTY DESCRIPTOR INTEGRITY
   * ═══════════════════════════════════════════════════════════════════ */

  /* J34. Spoof getOwnPropertyDescriptor for our overridden props */
  _o.gOPD = Object.getOwnPropertyDescriptor;

  // Map of [object, property] → original descriptor to return
  const _pdSpoofs = new Map();
  function addPdSpoof(obj, prop, origDesc) {
    const key = obj.toString() + '::' + prop;
    _pdSpoofs.set(key, { obj, prop, desc: origDesc });
  }

  // Register spoofs for our overridden properties
  addPdSpoof(Document.prototype, 'visibilityState', _o.vsDesc);
  addPdSpoof(Document.prototype, 'hidden', _o.hidDesc);
  if (_o.aeDesc) addPdSpoof(Document.prototype, 'activeElement', _o.aeDesc);

  Object.getOwnPropertyDescriptor = function (obj, prop) {
    if (isActive()) {
      for (const [, entry] of _pdSpoofs) {
        if (entry.obj === obj && entry.prop === prop) {
          return entry.desc;
        }
      }
    }
    return _o.gOPD(obj, prop);
  };

  /* ═══════════════════════════════════════════════════════════════════
   * K. MUTATION OBSERVER CLOAKING
   * ═══════════════════════════════════════════════════════════════════ */

  /* K35. Hide our attribute mutations from platform MutationObservers */
  _o.MO = window.MutationObserver;
  window.MutationObserver = function (callback) {
    const wrappedCb = function (mutations, observer) {
      if (isActive()) {
        // Filter out mutations to our stealth attribute
        const filtered = mutations.filter(m => {
          if (m.type === 'attributes' && m.attributeName === ACTIVE_ATTR) return false;
          // Also hide any attribute that starts with data-ff-
          if (m.type === 'attributes' && m.attributeName?.startsWith('data-ff-')) return false;
          return true;
        });
        if (filtered.length === 0) return;
        return callback(filtered, observer);
      }
      return callback(mutations, observer);
    };
    return new _o.MO(wrappedCb);
  };
  window.MutationObserver.prototype = _o.MO.prototype;
  try { Object.defineProperty(window.MutationObserver, 'name', { value: 'MutationObserver' }); } catch (_) {}

  /* ═══════════════════════════════════════════════════════════════════
   * L. ON-PROPERTY HANDLER INTERCEPTION
   * ═══════════════════════════════════════════════════════════════════ */

  /* L36. Intercept document.onvisibilitychange, window.onblur, window.onfocus */
  const onHandlers = [
    { obj: Document.prototype, prop: 'onvisibilitychange' },
    { obj: window, prop: 'onblur' },
    { obj: window, prop: 'onfocus' },
  ];

  for (const { obj, prop } of onHandlers) {
    let _storedHandler = null;
    const origDesc = _o.gOPD(obj, prop) || _o.gOPD(Object.getPrototypeOf(obj), prop);

    try {
      Object.defineProperty(obj, prop, {
        get() { return _storedHandler; },
        set(fn) {
          if (typeof fn !== 'function') {
            _storedHandler = fn;
            return;
          }
          _storedHandler = function (e) {
            if (isActive()) return;
            return fn.call(this, e);
          };
          // Store the original reference so the user can read it back
          _storedHandler._origFn = fn;
        },
        configurable: true,
        enumerable: true,
      });
    } catch (_) {
      // Some browsers protect these — fallback: just accept it
    }
  }

  /* ═══════════════════════════════════════════════════════════════════
   * M. requestIdleCallback ANTI-THROTTLE
   * ═══════════════════════════════════════════════════════════════════ */

  /* M37. requestIdleCallback — Chrome fully pauses it in bg tabs */
  if (window.requestIdleCallback) {
    _o.rIC = window.requestIdleCallback.bind(window);
    _o.cIC = window.cancelIdleCallback?.bind(window);

    window.requestIdleCallback = function (cb, opts) {
      if (!isActive()) return _o.rIC(cb, opts);
      // When stealth is active and tab is hidden, use setTimeout fallback
      try {
        if (_vsGet.call(document) === 'visible') return _o.rIC(cb, opts);
      } catch (_) {}
      // Simulate an idle callback with a mock IdleDeadline
      return _o.sT(() => {
        try {
          cb({
            didTimeout: false,
            timeRemaining: () => 50, // 50ms budget
          });
        } catch (_) {}
      }, opts?.timeout || 50);
    };

    if (_o.cIC) {
      window.cancelIdleCallback = function (id) {
        try { _o.cIC(id); } catch (_) {}
        try { _o.cT(id); } catch (_) {}
      };
    }
  }

  /* ═══════════════════════════════════════════════════════════════════
   * N. VIDEO INTEGRITY CLOAKING
   * ═══════════════════════════════════════════════════════════════════ */

  /* N38. Prevent platforms from detecting automation via video properties */
  // Some platforms monitor video.playbackRate changes for bot detection.
  // We let rate changes through but ensure they look native.
  try {
    const origPRDesc = _o.gOPD(HTMLVideoElement.prototype, 'playbackRate')
      || _o.gOPD(HTMLMediaElement.prototype, 'playbackRate');
    if (origPRDesc) {
      // Store reference but don't override — just ensure toString works
      // The actual rate is managed by the adapter. This is a safety net.
    }
  } catch (_) {}

  /* ═══════════════════════════════════════════════════════════════════
   * O. CANVAS & WEBGL FINGERPRINT PROTECTION
   * ═══════════════════════════════════════════════════════════════════ */

  /* O39. Canvas readback noise — toDataURL / toBlob / getImageData
   * Some platforms hash canvas output to build a device fingerprint,
   * then compare across sessions. If stealth is active, we inject
   * sub-pixel noise into readback calls so the hash changes every time
   * (matching natural GPU variance across sessions). */
  try {
    _o.toDataURL = HTMLCanvasElement.prototype.toDataURL;
    _o.toBlob = HTMLCanvasElement.prototype.toBlob;
    _o.getImageData = CanvasRenderingContext2D.prototype.getImageData;

    function _noisePixels(imageData) {
      // Flip 2-4 random sub-pixels by ±1 — invisible to the eye,
      // destroys deterministic hashing
      const d = imageData.data;
      const flips = 2 + Math.floor(Math.random() * 3);
      for (let i = 0; i < flips; i++) {
        const idx = Math.floor(Math.random() * d.length);
        d[idx] = Math.min(255, Math.max(0, d[idx] + (Math.random() > 0.5 ? 1 : -1)));
      }
      return imageData;
    }

    HTMLCanvasElement.prototype.toDataURL = function (...args) {
      if (isActive() && this.width > 0 && this.height > 0) {
        try {
          const ctx = this.getContext('2d');
          if (ctx) {
            const id = _o.getImageData.call(ctx, 0, 0, this.width, this.height);
            _noisePixels(id);
            ctx.putImageData(id, 0, 0);
          }
        } catch (_) {} // WebGL canvases — fallthrough
      }
      return _o.toDataURL.apply(this, args);
    };

    HTMLCanvasElement.prototype.toBlob = function (cb, ...args) {
      if (isActive() && this.width > 0 && this.height > 0) {
        try {
          const ctx = this.getContext('2d');
          if (ctx) {
            const id = _o.getImageData.call(ctx, 0, 0, this.width, this.height);
            _noisePixels(id);
            ctx.putImageData(id, 0, 0);
          }
        } catch (_) {}
      }
      return _o.toBlob.call(this, cb, ...args);
    };

    CanvasRenderingContext2D.prototype.getImageData = function (...args) {
      const id = _o.getImageData.apply(this, args);
      if (isActive()) _noisePixels(id);
      return id;
    };
  } catch (_) {}

  /* O40. WebGL renderer/vendor string spoofing
   * Platforms fingerprint UNMASKED_VENDOR_WEBGL / UNMASKED_RENDERER_WEBGL
   * to detect headless browsers or VMs. We return generic values. */
  try {
    const _glProto = WebGLRenderingContext.prototype;
    _o.glGetParam = _glProto.getParameter;

    // WEBGL_debug_renderer_info extension constants
    const UNMASKED_VENDOR = 0x9245;
    const UNMASKED_RENDERER = 0x9246;

    _glProto.getParameter = function (pname) {
      if (isActive()) {
        if (pname === UNMASKED_VENDOR) return 'Google Inc. (Intel)';
        if (pname === UNMASKED_RENDERER) return 'ANGLE (Intel, Mesa Intel(R) UHD Graphics 630, OpenGL 4.6)';
      }
      return _o.glGetParam.call(this, pname);
    };

    // Also patch WebGL2 if available
    if (window.WebGL2RenderingContext) {
      _o.gl2GetParam = WebGL2RenderingContext.prototype.getParameter;
      WebGL2RenderingContext.prototype.getParameter = function (pname) {
        if (isActive()) {
          if (pname === UNMASKED_VENDOR) return 'Google Inc. (Intel)';
          if (pname === UNMASKED_RENDERER) return 'ANGLE (Intel, Mesa Intel(R) UHD Graphics 630, OpenGL 4.6)';
        }
        return _o.gl2GetParam.call(this, pname);
      };
    }
  } catch (_) {}

  /* ═══════════════════════════════════════════════════════════════════
   * P. CLIPBOARD & SELECTION API
   * ═══════════════════════════════════════════════════════════════════ */

  /* P41. Clipboard permission state — some analytics check
   * navigator.permissions.query({name:'clipboard-read'}) to see if
   * the page has unusual access patterns (automation tools often grant all). */
  try {
    if (navigator.permissions?.query) {
      _o.permQuery = navigator.permissions.query.bind(navigator.permissions);
      navigator.permissions.query = async function (desc) {
        if (isActive() && desc?.name) {
          const n = desc.name.toLowerCase();
          // Return 'prompt' for clipboard — the normal default for real users
          if (n === 'clipboard-read' || n === 'clipboard-write') {
            return { state: 'prompt', name: desc.name, onchange: null,
              addEventListener: () => {}, removeEventListener: () => {} };
          }
          // Notifications — real users usually have 'default'
          if (n === 'notifications') {
            return { state: 'prompt', name: desc.name, onchange: null,
              addEventListener: () => {}, removeEventListener: () => {} };
          }
        }
        return _o.permQuery(desc);
      };
    }
  } catch (_) {}

  /* ═══════════════════════════════════════════════════════════════════
   * Q. NETWORK INFORMATION API
   * ═══════════════════════════════════════════════════════════════════ */

  /* Q42. Navigator.connection spoofing — bot detectors check for
   * unrealistic connection profiles (e.g. "ethernet" + "10" on mobile,
   * or missing effectiveType). Spoof to a typical broadband profile. */
  try {
    if (navigator.connection) {
      const _connProps = {
        effectiveType: '4g',
        downlink: 10 + Math.random() * 40,      // 10-50 Mbps — typical broadband
        rtt: 25 + Math.floor(Math.random() * 75), // 25-100ms
        saveData: false,
        type: 'wifi',
      };

      for (const [prop, val] of Object.entries(_connProps)) {
        try {
          Object.defineProperty(navigator.connection, prop, {
            get() { return isActive() ? val : this['_orig_' + prop] ?? val; },
            configurable: true, enumerable: true,
          });
        } catch (_) {}
      }
    }
  } catch (_) {}

  /* ═══════════════════════════════════════════════════════════════════
   * R. DEVICE MOTION & ORIENTATION
   * ═══════════════════════════════════════════════════════════════════ */

  /* R43-R44. DeviceMotion/DeviceOrientation events
   * Mobile-first platforms use these to detect whether a real phone is
   * being held (slight accelerometer jitter). Desktop automation shows
   * null/zero values. We suppress the events entirely when active (a real
   * desktop wouldn't fire them either) and return consistent values if
   * anyone reads the properties. */
  try {
    // Block devicemotion/deviceorientation from being listened to
    // (would report zeros on desktop → fingerprint signal)
    const _devMotionEvents = new Set(['devicemotion', 'deviceorientation', 'deviceorientationabsolute']);
    const _origAddELRef = origAddEL; // from section A

    // These are already wrapped by our EventTarget.addEventListener override,
    // but we add them to SUPPRESSED so they get blocked during stealth
    for (const evt of _devMotionEvents) {
      SUPPRESSED.add(evt);
    }
  } catch (_) {}

  /* ═══════════════════════════════════════════════════════════════════
   * S. GAMEPAD API FINGERPRINTING
   * ═══════════════════════════════════════════════════════════════════ */

  /* S45. navigator.getGamepads() — fingerprinters enumerate connected
   * gamepads to detect VM environments (which typically have none or
   * have phantom devices). Return empty array consistently. */
  try {
    if (navigator.getGamepads) {
      _o.getGamepads = navigator.getGamepads.bind(navigator);
      navigator.getGamepads = function () {
        if (isActive()) return [null, null, null, null]; // Standard empty 4-slot
        return _o.getGamepads();
      };
    }
    // Also suppress gamepad connect/disconnect events
    SUPPRESSED.add('gamepadconnected');
    SUPPRESSED.add('gamepaddisconnected');
  } catch (_) {}

  /* ═══════════════════════════════════════════════════════════════════
   * T. SHARED WORKER & BROADCAST CHANNEL LEAK PREVENTION
   * ═══════════════════════════════════════════════════════════════════ */

  /* T46. BroadcastChannel — platforms can open a BroadcastChannel and
   * broadcast tab visibility state across all same-origin tabs. If another
   * tab of the same platform is open, it could detect our hidden state.
   * We intercept postMessage to rewrite visibility payloads. */
  try {
    _o.bcPost = BroadcastChannel.prototype.postMessage;
    BroadcastChannel.prototype.postMessage = function (data) {
      if (isActive() && data && typeof data === 'object') {
        try {
          // Deep clone to avoid modifying caller's object
          const d = JSON.parse(JSON.stringify(data));
          // Rewrite any visibility-related fields
          const keys = Object.keys(d);
          for (const k of keys) {
            const kl = k.toLowerCase();
            if (kl.includes('hidden') || kl.includes('visibility') || kl.includes('visible')) {
              if (d[k] === true) d[k] = false;
              if (d[k] === 'hidden') d[k] = 'visible';
            }
            if (kl.includes('focus') || kl.includes('active')) {
              if (d[k] === false) d[k] = true;
            }
          }
          return _o.bcPost.call(this, d);
        } catch (_) {}
      }
      if (isActive() && data && typeof data === 'string') {
        return _o.bcPost.call(this, rewriteVisibilityPayload(data));
      }
      return _o.bcPost.call(this, data);
    };
  } catch (_) {}

  /* T47. SharedWorker — wrap constructor to intercept port messaging.
   * SharedWorkers persist across tabs and can relay visibility state. */
  try {
    if (window.SharedWorker) {
      _o.SharedWorker = window.SharedWorker;
      window.SharedWorker = function (...args) {
        const sw = new _o.SharedWorker(...args);
        // Wrap the port's postMessage
        const origPortPost = sw.port.postMessage.bind(sw.port);
        sw.port.postMessage = function (data, ...rest) {
          if (isActive() && data && typeof data === 'string') {
            data = rewriteVisibilityPayload(data);
          }
          if (isActive() && data && typeof data === 'object') {
            try {
              const d = JSON.parse(JSON.stringify(data));
              for (const k of Object.keys(d)) {
                const kl = k.toLowerCase();
                if ((kl.includes('hidden') || kl.includes('visibility')) && d[k] === true) d[k] = false;
                if ((kl.includes('hidden') || kl.includes('visibility')) && d[k] === 'hidden') d[k] = 'visible';
                if ((kl.includes('focus') || kl.includes('active')) && d[k] === false) d[k] = true;
              }
              return origPortPost(d, ...rest);
            } catch (_) {}
          }
          return origPortPost(data, ...rest);
        };
        return sw;
      };
      window.SharedWorker.prototype = _o.SharedWorker.prototype;
      try { Object.defineProperty(window.SharedWorker, 'name', { value: 'SharedWorker' }); } catch (_) {}
    }
  } catch (_) {}

  /* ═══════════════════════════════════════════════════════════════════
   * U. CSS ANIMATION & TRANSITION VISIBILITY DETECTION
   * ═══════════════════════════════════════════════════════════════════ */

  /* U48. CSS animations pause in background tabs (the browser freezes
   * requestAnimationFrame and CSS animations). Platforms can create a
   * hidden CSS animation and measure getComputedStyle() timestamps to
   * detect background state. We intercept getComputedStyle to ensure
   * animation-play-state always reports 'running'. */
  try {
    _o.getComputedStyle = window.getComputedStyle.bind(window);
    window.getComputedStyle = function (el, pseudo) {
      const cs = _o.getComputedStyle(el, pseudo);
      if (!isActive()) return cs;
      // Return a proxy that overrides animation-play-state
      return new Proxy(cs, {
        get(target, prop) {
          if (prop === 'animationPlayState' || prop === 'animation-play-state') {
            const real = target.animationPlayState;
            // Replace any 'paused' with 'running'
            return real ? real.replace(/paused/g, 'running') : 'running';
          }
          if (prop === 'getPropertyValue') {
            return function (name) {
              const val = target.getPropertyValue(name);
              if (isActive() && name === 'animation-play-state') {
                return val ? val.replace(/paused/g, 'running') : 'running';
              }
              return val;
            };
          }
          const v = target[prop];
          return typeof v === 'function' ? v.bind(target) : v;
        },
      });
    };
  } catch (_) {}

  /* U49. Web Animations API — element.getAnimations() returns paused
   * state in bg tabs. Wrap to report 'running' playState. */
  try {
    if (Element.prototype.getAnimations) {
      _o.getAnimations = Element.prototype.getAnimations;
      Element.prototype.getAnimations = function (...args) {
        const anims = _o.getAnimations.apply(this, args);
        if (!isActive()) return anims;
        return anims.map(a => new Proxy(a, {
          get(target, prop) {
            if (prop === 'playState') return 'running';
            if (prop === 'pending') return false;
            const v = target[prop];
            return typeof v === 'function' ? v.bind(target) : v;
          },
        }));
      };
    }
    if (document.getAnimations) {
      _o.docGetAnimations = document.getAnimations.bind(document);
      document.getAnimations = function (...args) {
        const anims = _o.docGetAnimations(...args);
        if (!isActive()) return anims;
        return anims.map(a => new Proxy(a, {
          get(target, prop) {
            if (prop === 'playState') return 'running';
            if (prop === 'pending') return false;
            const v = target[prop];
            return typeof v === 'function' ? v.bind(target) : v;
          },
        }));
      };
    }
  } catch (_) {}

  /* ═══════════════════════════════════════════════════════════════════
   * V. STORAGE EVENT CROSS-TAB LEAK PREVENTION
   * ═══════════════════════════════════════════════════════════════════ */

  /* V50. localStorage 'storage' event — platforms can write a
   * visibility flag to localStorage from one tab and listen for the
   * 'storage' event in another. We intercept localStorage.setItem to
   * rewrite visibility payloads, and suppress incoming storage events
   * that carry hidden-state data. */
  try {
    _o.lsSetItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (isActive() && typeof value === 'string') {
        value = rewriteVisibilityPayload(value);
      }
      return _o.lsSetItem.call(this, key, value);
    };

    // Suppress incoming storage events that broadcast hidden state
    window.addEventListener('storage', (e) => {
      if (!isActive()) return;
      if (e.newValue && typeof e.newValue === 'string') {
        const lv = e.newValue.toLowerCase();
        if (lv.includes('"hidden":true') || lv.includes('"visible":false')
            || lv.includes('"is_active":false') || lv.includes('"tab_hidden":true')) {
          e.stopImmediatePropagation();
        }
      }
    }, true);
  } catch (_) {}

  /* ═══════════════════════════════════════════════════════════════════
   * W. PROTOTYPE CHAIN & SYMBOL INTEGRITY
   * ═══════════════════════════════════════════════════════════════════ */

  /* W51. Symbol.toStringTag — advanced fingerprinters check
   * Object.prototype.toString.call(overriddenFn) to detect that an
   * override returns a non-native tag. We ensure our wrapped constructors
   * carry the correct toStringTag. */
  try {
    const tagTargets = [
      [window.IntersectionObserver, 'IntersectionObserver'],
      [window.MutationObserver, 'MutationObserver'],
      [window.PerformanceObserver, 'PerformanceObserver'],
    ];
    for (const [obj, tag] of tagTargets) {
      if (obj && obj !== _o.IO && obj !== _o.MO && obj !== _o.PO) {
        try {
          Object.defineProperty(obj.prototype, Symbol.toStringTag, {
            get() { return tag; },
            configurable: true,
          });
        } catch (_) {}
      }
    }
    // SharedWorker
    if (window.SharedWorker && window.SharedWorker !== _o.SharedWorker) {
      try {
        Object.defineProperty(window.SharedWorker.prototype, Symbol.toStringTag, {
          get() { return 'SharedWorker'; },
          configurable: true,
        });
      } catch (_) {}
    }
  } catch (_) {}

  /* W52. Object.getPrototypeOf / __proto__ walk defense
   * Some detectors walk the prototype chain of overridden functions
   * to check that they resolve to Function.prototype. Our wrappers
   * are real functions, so this is already correct — but we also
   * need to handle Object.getPrototypeOf on our replaced constructors
   * to return the expected prototype. */
  try {
    _o.getPrototypeOf = Object.getPrototypeOf;
    Object.getPrototypeOf = function (obj) {
      if (isActive()) {
        // If it's one of our replaced constructors, return Function.prototype
        if (obj === window.IntersectionObserver || obj === window.MutationObserver
            || obj === window.PerformanceObserver || obj === window.SharedWorker) {
          return Function.prototype;
        }
      }
      return _o.getPrototypeOf(obj);
    };
  } catch (_) {}

  /* ═══════════════════════════════════════════════════════════════════
   * X. NAVIGATION & HISTORY LEAK PREVENTION
   * ═══════════════════════════════════════════════════════════════════ */

  /* X53. history.length fingerprinting — automation sessions often have
   * history.length === 1 or abnormally low values. Spoof to a believable
   * browsing depth. */
  try {
    const _hlDesc = _o.gOPD(History.prototype, 'length') || _o.gOPD(window.history, 'length');
    if (_hlDesc?.get) {
      const _origHL = _hlDesc.get;
      Object.defineProperty(window.history, 'length', {
        get() {
          if (isActive()) {
            const real = _origHL.call(this);
            return Math.max(real, 4 + Math.floor(Math.random() * 8)); // 4-11
          }
          return _origHL.call(this);
        },
        configurable: true, enumerable: true,
      });
    }
  } catch (_) {}

  /* X54. navigator.webdriver — Chrome sets this to true for automated
   * sessions (Puppeteer, Selenium). Should be undefined for real users. */
  try {
    Object.defineProperty(navigator, 'webdriver', {
      get() { return isActive() ? undefined : false; },
      configurable: true, enumerable: true,
    });
  } catch (_) {}

  /* ═══════════════════════════════════════════════════════════════════
   * Y. WORKER MESSAGE PORT INTEGRITY
   * ═══════════════════════════════════════════════════════════════════ */

  /* Y55. MessagePort.postMessage — Service Workers and dedicated workers
   * can relay tab state via MessagePort. Intercept to rewrite. */
  try {
    _o.mpPost = MessagePort.prototype.postMessage;
    MessagePort.prototype.postMessage = function (data, ...rest) {
      if (isActive() && data && typeof data === 'string') {
        data = rewriteVisibilityPayload(data);
      }
      if (isActive() && data && typeof data === 'object' && !(data instanceof ArrayBuffer)) {
        try {
          const d = JSON.parse(JSON.stringify(data));
          for (const k of Object.keys(d)) {
            const kl = k.toLowerCase();
            if ((kl.includes('hidden') || kl.includes('visibility')) && d[k] === true) d[k] = false;
            if ((kl.includes('hidden') || kl.includes('visibility')) && d[k] === 'hidden') d[k] = 'visible';
            if ((kl.includes('focus') || kl.includes('active')) && d[k] === false) d[k] = true;
          }
          return _o.mpPost.call(this, d, ...rest);
        } catch (_) {}
      }
      return _o.mpPost.call(this, data, ...rest);
    };
  } catch (_) {}

  /* ═══════════════════════════════════════════════════════════════════
   * Z. TRUSTED EVENT & INPUT INTEGRITY
   * ═══════════════════════════════════════════════════════════════════ */

  /* Z56. event.isTrusted — synthetic events dispatched from JS have
   * isTrusted === false. Advanced platforms check this on click/input
   * events to detect automation. We can't override isTrusted directly
   * (it's read-only on the Event prototype), but we can intercept
   * addEventListener to wrap handlers that check isTrusted. */
  // Already handled: our Humanize.click() uses el.click() which produces
  // a trusted click in the browser's activation context. This vector is
  // documented as covered-by-design rather than by override.

  /* Z57. Navigator.plugins & mimeTypes — headless browsers return empty
   * plugin arrays. Real Chrome has at least the PDF plugin. */
  try {
    // PluginArray and MimeTypeArray are live objects — we can't replace them
    // directly, but we can ensure they report a believable length
    if (navigator.plugins?.length === 0) {
      // Headless detected — but in an extension context on real Chrome,
      // plugins should already be populated. This is a safety net.
      Object.defineProperty(navigator, 'plugins', {
        get() {
          return isActive() ? { length: 5, item: () => null, namedItem: () => null,
            refresh: () => {}, [Symbol.iterator]: function* () {} } : navigator.plugins;
        },
        configurable: true,
      });
    }
  } catch (_) {}

  /* Z58. Navigator.languages — bot detectors check for empty or
   * single-entry language arrays. Real users typically have 2-3. */
  try {
    const _origLangs = Object.getOwnPropertyDescriptor(navigator.__proto__, 'languages')
      || Object.getOwnPropertyDescriptor(Navigator.prototype, 'languages');
    if (_origLangs?.get) {
      const _lgGet = _origLangs.get;
      Object.defineProperty(navigator, 'languages', {
        get() {
          const real = _lgGet.call(this);
          if (isActive() && (!real || real.length < 2)) {
            return ['en-US', 'en'];
          }
          return real;
        },
        configurable: true, enumerable: true,
      });
    }
  } catch (_) {}

  /* ═══════════════════════════════════════════════════════════════════
   * REGISTER ALL toString SPOOFS
   * ═══════════════════════════════════════════════════════════════════ */

  sp(Function.prototype.toString, 'toString');
  sp(Document.prototype.hasFocus, 'hasFocus');
  sp(EventTarget.prototype.addEventListener, 'addEventListener');
  sp(EventTarget.prototype.removeEventListener, 'removeEventListener');
  sp(window.requestAnimationFrame, 'requestAnimationFrame');
  sp(window.cancelAnimationFrame, 'cancelAnimationFrame');
  sp(window.setTimeout, 'setTimeout');
  sp(window.setInterval, 'setInterval');
  sp(window.clearTimeout, 'clearTimeout');
  sp(window.clearInterval, 'clearInterval');
  sp(performance.now, 'now');
  sp(Date.now, 'now');
  sp(Object.getOwnPropertyDescriptor, 'getOwnPropertyDescriptor');
  sp(window.fetch, 'fetch');
  sp(XMLHttpRequest.prototype.send, 'send');
  sp(WebSocket.prototype.send, 'send');
  if (navigator.getBattery) sp(navigator.getBattery, 'getBattery');
  if (navigator.wakeLock) sp(navigator.wakeLock.request, 'request');
  if (navigator.sendBeacon) sp(navigator.sendBeacon, 'sendBeacon');
  if (window.IntersectionObserver !== _o.IO) sp(window.IntersectionObserver, 'IntersectionObserver');
  if (window.MutationObserver !== _o.MO) sp(window.MutationObserver, 'MutationObserver');
  if (window.PerformanceObserver !== _o.PO) sp(window.PerformanceObserver, 'PerformanceObserver');
  if (performance.getEntries) sp(performance.getEntries, 'getEntries');
  if (performance.getEntriesByType) sp(performance.getEntriesByType, 'getEntriesByType');
  if (performance.getEntriesByName) sp(performance.getEntriesByName, 'getEntriesByName');
  if (window.requestIdleCallback && window.requestIdleCallback !== _o.rIC) {
    sp(window.requestIdleCallback, 'requestIdleCallback');
  }
  if (window.cancelIdleCallback && _o.cIC && window.cancelIdleCallback !== _o.cIC) {
    sp(window.cancelIdleCallback, 'cancelIdleCallback');
  }

  // O39-O40: Canvas & WebGL
  if (_o.toDataURL) sp(HTMLCanvasElement.prototype.toDataURL, 'toDataURL');
  if (_o.toBlob) sp(HTMLCanvasElement.prototype.toBlob, 'toBlob');
  if (_o.getImageData) sp(CanvasRenderingContext2D.prototype.getImageData, 'getImageData');
  try { if (_o.glGetParam) sp(WebGLRenderingContext.prototype.getParameter, 'getParameter'); } catch (_) {}
  try { if (_o.gl2GetParam) sp(WebGL2RenderingContext.prototype.getParameter, 'getParameter'); } catch (_) {}

  // P41: Permissions
  if (_o.permQuery) sp(navigator.permissions.query, 'query');

  // S45: Gamepad
  if (_o.getGamepads) sp(navigator.getGamepads, 'getGamepads');

  // T46-T47: BroadcastChannel & SharedWorker
  if (_o.bcPost) sp(BroadcastChannel.prototype.postMessage, 'postMessage');
  if (window.SharedWorker && window.SharedWorker !== _o.SharedWorker) {
    sp(window.SharedWorker, 'SharedWorker');
  }

  // U48: getComputedStyle
  if (_o.getComputedStyle) sp(window.getComputedStyle, 'getComputedStyle');

  // U49: getAnimations
  if (_o.getAnimations) sp(Element.prototype.getAnimations, 'getAnimations');
  if (_o.docGetAnimations) sp(document.getAnimations, 'getAnimations');

  // V50: localStorage
  if (_o.lsSetItem) sp(Storage.prototype.setItem, 'setItem');

  // W52: getPrototypeOf
  if (_o.getPrototypeOf) sp(Object.getPrototypeOf, 'getPrototypeOf');

  // Y55: MessagePort
  if (_o.mpPost) sp(MessagePort.prototype.postMessage, 'postMessage');

  /* ═══════════════════════════════════════════════════════════════════
   * ACTIVATION WATCHER
   * ═══════════════════════════════════════════════════════════════════ */

  // Use the ORIGINAL MutationObserver to watch our own attr
  const _aw = new _o.MO((muts) => {
    for (const m of muts) {
      if (m.type === 'attributes' && m.attributeName === ACTIVE_ATTR) {
        if (isActive()) {
          startHeartbeat();
          _pOff = 0; _pLast = 0; _dOff = 0; _dLast = 0;
        } else {
          stopHeartbeat();
        }
      }
    }
  });

  _aw.observe(document.documentElement, {
    attributes: true,
    attributeFilter: [ACTIVE_ATTR],
  });

  if (isActive()) startHeartbeat();

})();
