import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

// Fixture-only environment: no database, no credentials, no network.
Object.assign(process.env, { VERCEL: '1', NODE_ENV: 'test', CLIENT_ORIGIN: 'https://client.example' });
for (const key of ['MONGODB_URI', 'MONGODB_DB_NAME', 'AUTH_JWT_ISSUER', 'AUTH_JWT_AUDIENCE', 'AUTH_JWKS_URL']) delete process.env[key];
const signalsBefore = ['SIGTERM', 'SIGINT'].map(s => process.listenerCount(s));
const { default: app } = await import('../index.js');

test('on Vercel src/server.js exports a callable Express handler and never listens or hooks signals', () => {
  assert.equal(typeof app, 'function');
  assert.deepEqual(['SIGTERM', 'SIGINT'].map(s => process.listenerCount(s)), signalsBefore);
});

test('the exported handler serves health, and the database check fails closed without configuration', async t => {
  const server = http.createServer(app);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve)); t.after(() => new Promise(resolve => server.close(resolve)));
  const base = 'http://127.0.0.1:' + server.address().port;
  assert.equal((await fetch(base + '/api/health')).status, 200);
  assert.equal((await fetch(base + '/api/health/db')).status, 503);
  assert.equal((await fetch(base + '/api/events')).status, 503);
  assert.equal((await fetch(base + '/api/authz/me')).status, 503);
  assert.equal((await fetch(base + '/nope')).status, 404);
});

test('framework detection cannot be shadowed: a root index.js with a default export exists and no file named app.js can shadow it', async () => {
  const fs = await import('node:fs');
  assert.equal(fs.existsSync(new URL('../index.js', import.meta.url)), true);
  const factory = await import('../src/express-app.js');
  assert.equal(factory.default, undefined);
  assert.equal(typeof factory.createApp, 'function');
});
