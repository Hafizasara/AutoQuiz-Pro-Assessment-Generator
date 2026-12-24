import test from 'node:test';
import assert from 'node:assert/strict';
import { findRemovedIds, mergeById } from './workspacePersistence.js';

test('mergeById combines local and server records without losing unsynced local items', () => {
  const local = [
    { id: 'd1', name: 'Old SE' },
    { id: 'd_local', name: 'Brand New Dept' },
  ];
  const server = [
    { id: 'd1', name: 'Updated SE' },
    { id: 'd_srv', name: 'Server Dept' },
  ];
  const merged = mergeById(local, server, 'id');
  assert.equal(merged.length, 3);
  assert.equal(merged.find((x) => x.id === 'd1')?.name, 'Updated SE');
  assert.equal(merged.find((x) => x.id === 'd_local')?.name, 'Brand New Dept');
  assert.equal(merged.find((x) => x.id === 'd_srv')?.name, 'Server Dept');
});

test('findRemovedIds returns only IDs present in previous snapshot and missing from next snapshot', () => {
  const prev = [{ uid: 'u1' }, { uid: 'u2' }, { uid: 'u3' }];
  const next = [{ uid: 'u1' }, { uid: 'u3' }, { uid: 'u4' }];
  assert.deepEqual(findRemovedIds(prev, next, 'uid'), ['u2']);
});
