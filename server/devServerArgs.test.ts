import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveServerBindConfig } from './devServerArgs';

test('resolveServerBindConfig defaults to 0.0.0.0:3000 when env and args are empty', () => {
  assert.deepEqual(resolveServerBindConfig({ argv: [] }), {
    port: 3000,
    host: '0.0.0.0',
  });
});

test('resolveServerBindConfig respects --port and --host CLI flags from control plane', () => {
  assert.deepEqual(
    resolveServerBindConfig({
      argv: ['node', 'server.ts', '--port', '3000', '--host', '0.0.0.0'],
      envPort: '8080',
    }),
    { port: 3000, host: '0.0.0.0' }
  );

  assert.deepEqual(
    resolveServerBindConfig({
      argv: ['node', 'server.ts', '--port=4123', '--host=127.0.0.1'],
    }),
    { port: 4123, host: '127.0.0.1' }
  );
});

test('resolveServerBindConfig ignores invalid ports and falls back to env or 3000', () => {
  assert.deepEqual(
    resolveServerBindConfig({
      argv: ['--port', 'not-a-port'],
      envPort: '3050',
    }),
    { port: 3050, host: '0.0.0.0' }
  );
});
