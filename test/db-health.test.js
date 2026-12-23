import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createApp } from '../src/express-app.js';
import { classifyDatabaseError, createDatabaseHealth } from '../src/db-health.js';
import { listenOnFetchSafePort } from '../test-support/listen.js';

async function serve(ping) {
  const app = createApp({ origins: ['https://app.example'] }, undefined, undefined, undefined, ping);
  const server = await listenOnFetchSafePort(app);
  return { base: 'http://127.0.0.1:' + server.address().port, close: () => new Promise(resolve => server.close(resolve)) };
}

test('/api/health/db reports connected only after a real ping callback succeeds', async t => {
  let calls = 0;
  const s = await serve(async () => { calls += 1; }); t.after(s.close);
  const res = await fetch(s.base + '/api/health/db');
  const body = await res.json();
  assert.equal(res.status, 200); assert.equal(body.status, 'ok'); assert.equal(body.database, 'connected');
  assert.equal(calls, 1); assert.equal(res.headers.get('cache-control'), 'no-store');
});

test('/api/health/db returns 503 with a coarse reason and never leaks driver text, URIs or credentials', async t => {
  const secret = 'mongodb+srv://user:S3cretPass@cluster0.example.mongodb.net/db';
  const failure = Object.assign(new Error('connect failed ' + secret), { name: 'MongoServerSelectionError' });
  const s = await serve(async () => { throw failure; }); t.after(s.close);
  const res = await fetch(s.base + '/api/health/db');
  const text = await res.text();
  assert.equal(res.status, 503);
  assert.equal(JSON.parse(text).database, 'unreachable');
  assert.doesNotMatch(text, /S3cretPass|mongodb|cluster0|user:/i);
});

test('/api/health/db is 503 not-configured when no database is wired', async t => {
  const s = await serve(undefined); t.after(s.close);
  const res = await fetch(s.base + '/api/health/db');
  assert.equal(res.status, 503); assert.equal((await res.json()).database, 'not-configured');
});

test('database failure classification separates credential, DNS, TLS/network and timeout causes', () => {
  assert.equal(classifyDatabaseError(Object.assign(new Error('x'), { name: 'MongoServerError', code: 'AuthenticationFailed' })), 'database-authentication');
  assert.equal(classifyDatabaseError(Object.assign(new Error('x'), { code: 'ENOTFOUND' })), 'dns-resolution');
  assert.equal(classifyDatabaseError(Object.assign(new Error('x'), { cause: { code: 'ERR_SSL_TLSV1_ALERT_INTERNAL_ERROR' } })), 'tls-or-network-access');
  assert.equal(classifyDatabaseError(Object.assign(new Error('x'), { name: 'MongoServerSelectionError' })), 'network-access-or-timeout');
  assert.equal(classifyDatabaseError(new Error('boom')), 'unknown');
});

test('createDatabaseHealth handler never throws when ping rejects with a non-error value', async () => {
  const handler = createDatabaseHealth(async () => { throw undefined; });
  const sent = {}; const res = { set() { return res; }, status(c) { sent.status = c; return res; }, json(b) { sent.body = b; return res; } };
  await handler({}, res);
  assert.equal(sent.status, 503);
});
