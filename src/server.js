import { readConfig } from './config.js';
import { createRuntime } from './runtime.js';

// Vercel runs this module as a serverless Express handler: it must export the
// app and must not bind a port or install process signal handlers. Elsewhere
// (local development, Render) behaviour is unchanged.
const onVercel = Boolean(process.env.VERCEL);
let handler;

try {
  const config = readConfig();
  const runtime = await createRuntime(config);
  handler = runtime.app;
  if (!onVercel) {
    const server = runtime.app.listen(config.port, '0.0.0.0', error => {
      if (!error) console.info('NobleNest API listening');
    });
    server.on('error', () => { console.error('API startup failed'); shutdown(true); });
    let shuttingDown = false;
    function shutdown(failed = false) {
      if (shuttingDown) return;
      shuttingDown = true;
      const deadline = setTimeout(() => process.exit(1), 10000);
      deadline.unref();
      server.close(async error => {
        process.exitCode = error || failed ? 1 : 0;
        try { await runtime.close(); } catch { process.exitCode = 1; }
        clearTimeout(deadline);
      });
      server.closeIdleConnections();
    }
    process.on('SIGTERM', () => shutdown());
    process.on('SIGINT', () => shutdown());
  }
} catch {
  console.error('Invalid server environment; check the documented configuration');
  // A serverless instance must fail loudly instead of serving a half-configured API.
  if (onVercel) throw Error('Invalid server environment');
  process.exitCode = 1;
}

export default handler;
