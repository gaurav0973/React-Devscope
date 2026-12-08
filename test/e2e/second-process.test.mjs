// Two Claude Code sessions each start DevScope: the second cannot open the viewer port, but its
// MCP tools still drive the viewer (through the first process), and still return only constants.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { ROOT } from '../helpers.mjs';

const PORT = 17790;
const BIN = path.join(ROOT, 'bin', 'devscope.mjs');
const env = { ...process.env, DEVSCOPE_PORT: String(PORT) };
let first, client;
const seen = [];

before(async () => {
  first = spawn(process.execPath, [BIN, 'serve'], { env, stdio: ['pipe', 'ignore', 'pipe'] });
  await new Promise((resolve, reject) => {
    first.stderr.on('data', d => /viewer on/.test(String(d)) && resolve());
    first.on('exit', c => reject(new Error('first server exited ' + c)));
  });
  client = new Client({ name: 'test', version: '1' });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [BIN, 'serve'], env, stderr: 'ignore' }));
});

after(async () => {
  await client.close().catch(() => {});
  first.stdin.end();
  first.kill();
});

const call = async (name, args = {}) => (await client.callTool({ name, arguments: args })).content[0].text;

test('second process: viewer closed, then shown through the first process', async () => {
  assert.match(await call('show_failures'), /^Viewer is not open/);
  const res = await fetch(`http://127.0.0.1:${PORT}/events`, { headers: { host: `localhost:${PORT}` } });
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  const pump = (async () => {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return;
      seen.push(dec.decode(value));
    }
  })().catch(() => {});
  await new Promise(r => setTimeout(r, 100));
  assert.equal(await call('filter_viewer', { text: 'orders' }), 'Shown in local viewer.');
  assert.equal(await call('show_api_call', { urlContains: '/menu' }), 'No match. Nothing shown.');
  assert.equal(await call('clear_viewer'), 'Viewer cleared.');
  await new Promise(r => setTimeout(r, 100));
  assert.match(seen.join(''), /"type":"cmd","action":"filter","text":"orders"/);
  await reader.cancel();
  await pump;
});
