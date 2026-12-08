import assert from 'node:assert/strict';
import { test } from 'node:test';
import { normalize } from '../../src/server/normalize.mjs';

test('api events are bounded and typed', () => {
  const ev = normalize({ type: 'api', method: 'post', url: 'https://x/y', status: '201', reqBody: { a: 1 }, ms: 'nope' });
  assert.equal(ev.method, 'POST');
  assert.equal(ev.status, 201);
  assert.equal(ev.reqBody, '{"a":1}');
  assert.equal(ev.ms, 0);
  assert.equal(ev.masked, true);
  assert.equal('error' in ev, false);
});

test('screen, ev and hello events', () => {
  assert.deepEqual(Object.keys(normalize({ type: 'screen', name: '/orders' })), ['type', 'name', 'ts']);
  assert.equal(normalize({ type: 'ev', kind: 'socket', action: 'open', error: 'boom' }).error, 'boom');
  assert.deepEqual(normalize({ type: 'hello', client: 'devscope-web' }), { type: 'hello' });
});

test('unknown events are rejected', () => {
  for (const bad of [null, [], 'x', { type: 'screen' }, { type: 'ev', kind: 'nope' }, { type: 'other' }]) assert.equal(normalize(bad), null);
});
