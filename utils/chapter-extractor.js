/**
 * Chapter extractor.
 *
 * Two strategies, in order of preference:
 *   1. DOM-based: scan the description / chapter list for timestamp links
 *      that YouTube has already parsed. This is the most reliable on YouTube
 *      because it works for all chapters formats.
 *   2. Description-text fallback: regex over plain text lines like
 *      "0:00 Intro" / "1:23:45 Conclusion".
 *
 * Output: Array<{ time: number (seconds), label: string }>, sorted ascending.
 */
(function () {
  'use strict';

  /** Parse a "h:mm:ss" or "m:ss" timestamp into seconds. Returns null on bad input. */
  function parseTimestamp(s) {
    if (typeof s !== 'string') return null;
    const parts = s.trim().split(':').map((p) => parseInt(p, 10));
    if (parts.some((n) => Number.isNaN(n))) return null;
    if (parts.length === 2) return parts[0] * 60 + parts[1];
    if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
    return null;
  }

  // Match "0:00 Intro" / "1:23:45 — Conclusion" / "(0:00) Intro" etc.
  // We require the timestamp at line start and at least one whitespace before the label.
  const LINE_REGEX = /^[\s\-\(\[\)\]\.]*((?:\d+:)?\d{1,2}:\d{2})[\s\-\.\)\]:\u2013\u2014]*(.+?)\s*$/;

  function extractFromText(text) {
    if (!text) return [];
    const out = [];
    for (const rawLine of text.split('\n')) {
      const line = rawLine.trim();
      if (!line) continue;
      const m = line.match(LINE_REGEX);
      if (!m) continue;
      const t = parseTimestamp(m[1]);
      if (t === null) continue;
      const label = m[2].trim().replace(/\s+/g, ' ');
      if (!label) continue;
      out.push({ time: t, label });
    }
    // Need at least 2 timestamps and one starting at 0 to be confident this
    // is actually a chapter list and not random timestamps in the description.
    if (out.length < 2) return [];
    if (out[0].time !== 0) return [];
    // Must be monotonically increasing.
    for (let i = 1; i < out.length; i++) {
      if (out[i].time <= out[i - 1].time) return [];
    }
    return out;
  }

  /**
   * YouTube exposes a chapter list in the DOM when chapters are recognized.
   * Selectors are unstable — we try several known shapes.
   */
  function extractFromYouTubeDom(doc = document) {
    const candidates = [
      // Player-bar chapter items
      'ytd-macro-markers-list-item-renderer',
      // Older / alt variant
      'ytd-chapter-renderer',
    ];
    for (const sel of candidates) {
      const nodes = doc.querySelectorAll(sel);
      if (!nodes.length) continue;
      const chapters = [];
      for (const node of nodes) {
        const timeEl = node.querySelector('#time, .ytd-macro-markers-list-item-renderer');
        const labelEl = node.querySelector('h4, #details, .macro-markers');
        const tText = (timeEl?.textContent || '').trim();
        const lText = (labelEl?.textContent || '').trim();
        const t = parseTimestamp(tText);
        if (t === null || !lText) continue;
        chapters.push({ time: t, label: lText });
      }
      if (chapters.length >= 2) return chapters;
    }
    return [];
  }

  /**
   * Read description text from YouTube's expanded description box.
   */
  function readYouTubeDescription(doc = document) {
    const sel = '#description-inline-expander, #description, ytd-text-inline-expander';
    const node = doc.querySelector(sel);
    return node ? node.innerText : '';
  }

  const ChapterExtractor = {
    parseTimestamp,
    extractFromText,
    extractFromYouTubeDom,
    readYouTubeDescription,

    /** High-level: try the strongest source first, fall back to description text. */
    extractForYouTube(doc = document) {
      const dom = extractFromYouTubeDom(doc);
      if (dom.length) return dom;
      return extractFromText(readYouTubeDescription(doc));
    },
  };

  window.FocusFlow.ChapterExtractor = ChapterExtractor;
})();
