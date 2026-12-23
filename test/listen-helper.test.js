import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { FETCH_BLOCKED_PORTS, listenOnFetchSafePort } from '../test-support/listen.js';

test('fetch really refuses the ports the helper avoids (root cause of the intermittent "bad port" failures)', async () => {
  const server = http.createServer((_req, res) => res.end('ok'));
  await new Promise(resolve => server.listen(6000, '127.0.0.1', resolve)).catch(() => null);
  if (!server.listening) return; // port 6000 unavailable on this host; the helper test below still applies.
  try {
    await assert.rejects(fetch('http://127.0.0.1:6000/'), error => error.cause?.message === 'bad port');
  } finally { await new Promise(resolve => server.close(resolve)); }
});

test('listenOnFetchSafePort never hands back a fetch-blocked port and the server is reachable', async () => {
  const servers = [];
  try {
    for (let i = 0; i < 60; i++) {
      const server = await listenOnFetchSafePort((_req, res) => res.end('ok'));
      servers.push(server);
      assert.equal(FETCH_BLOCKED_PORTS.has(server.address().port), false);
    }
    const response = await fetch(`http://127.0.0.1:${servers[0].address().port}/`);
    assert.equal(await response.text(), 'ok');
  } finally { await Promise.all(servers.map(server => new Promise(resolve => server.close(resolve)))); }
});
