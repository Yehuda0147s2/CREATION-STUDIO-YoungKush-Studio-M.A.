import test from 'node:test';
import assert from 'node:assert/strict';
import {
  detectTextDirection,
  formatAssTimestamp,
  formatBidiText,
  formatSrtTimestamp,
  hexToAssColor,
  parseSrtOrVtt,
  serializeToAss,
  serializeToSrt,
  serializeToVtt,
  translateSegmentLocal,
} from './subtitles';

test('subtitle timestamp formatting and SRT/VTT roundtrip', () => {
  assert.equal(formatSrtTimestamp(3661234), '01:01:01,234');
  assert.equal(formatAssTimestamp(62540), '0:01:02.54');

  const segs = [
    { idx: 1, startMs: 500, endMs: 2500, text: 'Welcome to Creation Studio' },
    { idx: 2, startMs: 2700, endMs: 4900, text: 'Scene breakdown ready' },
  ];
  const srt = serializeToSrt(segs);
  const parsed = parseSrtOrVtt(srt);
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].startMs, 500);
  assert.equal(parsed[1].text, 'Scene breakdown ready');

  const vtt = serializeToVtt(segs);
  assert.ok(vtt.startsWith('WEBVTT'));
});

test('Hebrew RTL BiDi directional isolation preserves reading order without reversing strings', () => {
  assert.equal(detectTextDirection('שלום עולם'), 'rtl');
  assert.equal(detectTextDirection('Hello Studio'), 'ltr');

  const mixed = 'ברוכים הבאים אל Creation Studio 1080p';
  const formatted = formatBidiText(mixed, 'auto');
  assert.ok(formatted.startsWith('\u2067'));
  assert.ok(formatted.endsWith('\u2069'));
  assert.ok(formatted.includes('ברוכים הבאים'));
  assert.ok(formatted.includes('\u2066Creation\u2069'));

  assert.equal(hexToAssColor('#E59A2E', 0), '&H002E9AE5');
  const ass = serializeToAss([{ idx: 1, startMs: 0, endMs: 2000, text: mixed }]);
  assert.ok(ass.includes('Dialogue: 0,0:00:00.00,0:00:02.00'));
});

test('local translation adapter returns explicit offline quality warning', () => {
  const res = translateSegmentLocal('Welcome to Creation Studio', 'en', 'he');
  assert.ok(res.translatedText.includes('קריאיישן סטודיו'));
  assert.ok(res.warnings.length > 0);
});
