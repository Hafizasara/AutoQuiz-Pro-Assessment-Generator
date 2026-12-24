import assert from 'node:assert/strict';
import test from 'node:test';
import { formatUtcToLocal, parseUtcTimestamp } from './localTime.ts';

test('parseUtcTimestamp treats bare server YYYY-MM-DD HH:mm strings explicitly as UTC', () => {
  const bare = parseUtcTimestamp('2026-12-20 02:48');
  assert.ok(bare);
  assert.equal(bare.toISOString(), '2026-12-20T02:48:00.000Z');

  const withUtcSuffix = parseUtcTimestamp('2026-12-20 02:48:15 UTC');
  assert.ok(withUtcSuffix);
  assert.equal(withUtcSuffix.toISOString(), '2026-12-20T02:48:15.000Z');

  const iso = parseUtcTimestamp('2026-12-20T02:48:00.000Z');
  assert.ok(iso);
  assert.equal(iso.toISOString(), '2026-12-20T02:48:00.000Z');
});

test('formatUtcToLocal converts UTC 02:48 accurately to Asia/Karachi (07:48) and America/Los_Angeles (prev day 18:48)', () => {
  const pkt = formatUtcToLocal('2026-12-20 02:48', { timeZone: 'Asia/Karachi' });
  assert.match(pkt, /7:48\s*AM/i);
  assert.match(pkt, /Dec\s*20,\s*2026/i);

  const pst = formatUtcToLocal('2026-12-20 02:48', { timeZone: 'America/Los_Angeles' });
  assert.match(pst, /6:48\s*PM/i);
  assert.match(pst, /Dec\s*19,\s*2026/i);
});

test('formatUtcToLocal preserves date-only strings and returns dash for empty input', () => {
  assert.equal(formatUtcToLocal('2026-12-19'), '2026-12-19');
  assert.equal(formatUtcToLocal(''), '—');
  assert.equal(formatUtcToLocal(null), '—');
  assert.equal(formatUtcToLocal(undefined), '—');
});
