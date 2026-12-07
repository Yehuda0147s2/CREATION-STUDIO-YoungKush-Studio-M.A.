import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeTimelineDurationMs,
  detectBidiDir,
  formatBitrate,
  formatBytes,
  formatTimecode,
} from './formatters';

test('timecode, byte size, and bitrate formatters', () => {
  assert.equal(formatTimecode(0), '00:00:00.00');
  assert.equal(formatTimecode(65430), '00:01:05.43');
  assert.equal(formatBytes(0), '0 B');
  assert.equal(formatBytes(1536), '1.5 KB');
  assert.equal(formatBitrate(2_500_000), '2.50 Mbps');
});

test('timeline duration and BiDi detection', () => {
  assert.equal(detectBidiDir('שלום'), 'rtl');
  assert.equal(detectBidiDir('Timeline'), 'ltr');
  const dur = computeTimelineDurationMs([
    { clips: [{ startMs: 0, durationMs: 2200 }, { startMs: 2200, durationMs: 3100 }] },
    { clips: [{ startMs: 1000, durationMs: 5000 }] },
  ]);
  assert.equal(dur, 6000);
});
