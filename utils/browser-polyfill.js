/**
 * Cross-browser API shim.
 *
 * Firefox MV3 supports `chrome.*` for most APIs but historically used `browser.*`
 * with promise-returning methods. Chrome on MV3 uses `chrome.*` and now also
 * supports promises for most async methods. We expose a single `browserAPI`
 * symbol on the FocusFlow namespace so callers don't have to think about it.
 *
 * NOTE: This is intentionally tiny — we don't ship the full webextension-polyfill
 * to keep the bundle lean. If a method needs the polyfill's callback->promise
 * conversion, wrap it explicitly in storage.js / keyboard-manager.js.
 */
(function () {
  'use strict';

  const root = (typeof globalThis !== 'undefined') ? globalThis : window;
  const api = (typeof browser !== 'undefined') ? browser : chrome;

  // Pin onto a stable global so all subsequent content scripts can see it.
  root.__FF_BROWSER__ = api;
})();
