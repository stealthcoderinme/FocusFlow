/**
 * stealth-worker.js — Dedicated Web Worker for timer bypass.
 *
 * Chrome throttles setTimeout/setInterval to 1 call per minute in
 * background tabs (after 5 minutes). Web Workers are exempt from
 * this throttling. This worker acts as a reliable tick source that
 * the content script can use to keep its poll loops running.
 *
 * Protocol:
 *   Main → Worker:
 *     { type: 'start', intervalMs: 1500 }   Start ticking
 *     { type: 'stop' }                       Stop ticking
 *     { type: 'ping' }                       Keepalive check
 *
 *   Worker → Main:
 *     { type: 'tick', timestamp: number }    Periodic tick
 *     { type: 'pong', timestamp: number }    Keepalive response
 */

let _timer = null;
let _intervalMs = 1500;

self.onmessage = function (e) {
  const msg = e.data;
  if (!msg || !msg.type) return;

  switch (msg.type) {
    case 'start':
      _intervalMs = msg.intervalMs || 1500;
      if (_timer) clearInterval(_timer);
      _timer = setInterval(() => {
        self.postMessage({ type: 'tick', timestamp: Date.now() });
      }, _intervalMs);
      break;

    case 'stop':
      if (_timer) {
        clearInterval(_timer);
        _timer = null;
      }
      break;

    case 'ping':
      self.postMessage({ type: 'pong', timestamp: Date.now() });
      break;
  }
};
