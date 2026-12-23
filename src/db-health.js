// Database readiness: a genuine ping plus a bounded collection read, with a
// SAFE failure classification. Never returns or logs URIs, credentials or raw
// driver messages; only a coarse reason code that tells operators what to fix.
export function classifyDatabaseError(error) {
  const text = [error?.name, error?.code, error?.cause?.code, error?.cause?.name, error?.reason?.type,
    ...[...(error?.reason?.servers?.values?.() || [])].map(s => s?.error?.message)].filter(Boolean).join(' ');
  if (/auth|SCRAM|bad auth|AuthenticationFailed|Unauthorized/i.test(text)) return 'database-authentication';
  if (/ENOTFOUND|EAI_AGAIN|querySrv|ESERVFAIL|ECONNREFUSED.*53/i.test(text)) return 'dns-resolution';
  if (/certificate|CERT_|ssl|tls|handshake|ERR_SSL|alert/i.test(text)) return 'tls-or-network-access';
  if (/ETIMEDOUT|timed out|Timeout|ECONNRESET|ReplicaSetNoPrimary|ServerSelection/i.test(text)) return 'network-access-or-timeout';
  return 'unknown';
}

export function createDatabaseHealth(ping) {
  return async (_req, res) => {
    res.set('Cache-Control', 'no-store');
    if (!ping) return res.status(503).json({ status: 'unavailable', database: 'not-configured' });
    const started = Date.now();
    try {
      await ping();
      res.json({ status: 'ok', database: 'connected', latencyMs: Date.now() - started });
    } catch (error) {
      const reason = classifyDatabaseError(error);
      console.error('database readiness failed:', reason, error?.name || 'Error');
      res.status(503).json({ status: 'unavailable', database: 'unreachable', reason });
    }
  };
}
