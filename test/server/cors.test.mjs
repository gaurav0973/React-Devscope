import assert from 'node:assert/strict';
import { test } from 'node:test';
import { corsHeaders, isAllowedOrigin } from '../../src/server/cors.mjs';

test('pages served from this computer may send events', () => {
  for (const o of ['http://localhost:5173', 'http://localhost', 'https://127.0.0.1:3000', 'http://[::1]:8080']) assert.ok(isAllowedOrigin(o), o);
});

test('websites and odd origins may not', () => {
  for (const o of ['https://evil.com', 'http://localhost.evil.com', 'http://192.168.1.5:3000', 'null', '', undefined, 'file://']) assert.ok(!isAllowedOrigin(o), String(o));
});

test('responses expose X-Capture to the page', () => {
  assert.equal(corsHeaders('http://localhost:3000')['Access-Control-Expose-Headers'], 'X-Capture');
});
