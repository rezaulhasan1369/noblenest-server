import { once } from 'node:events';
import http from 'node:http';

// WHATWG fetch refuses these ports ("fetch failed: bad port"). Hosts whose
// ephemeral range overlaps them (Windows with a 1024-15000 dynamic range, for
// example) would otherwise fail a test whenever the OS happened to hand out one.
export const FETCH_BLOCKED_PORTS = new Set([
  1, 7, 9, 11, 13, 15, 17, 19, 20, 21, 22, 23, 25, 37, 42, 43, 53, 69, 77, 79, 87, 95, 101, 102, 103, 104,
  109, 110, 111, 113, 115, 117, 119, 123, 135, 137, 139, 143, 161, 179, 389, 427, 465, 512, 513, 514, 515,
  526, 530, 531, 532, 540, 548, 554, 556, 563, 587, 601, 636, 989, 990, 993, 995, 1719, 1720, 1723, 2049,
  3659, 4045, 4190, 5060, 5061, 6000, 6566, 6665, 6666, 6667, 6668, 6669, 6679, 6697, 10080,
]);

// Bind an ephemeral loopback port that fetch is allowed to call. Retries with a
// fresh OS-assigned port instead of skipping or weakening any assertion.
export async function listenOnFetchSafePort(handler, host = '127.0.0.1', attempts = 100) {
  const server = http.createServer(handler);
  for (let attempt = 0; attempt < attempts; attempt++) {
    server.listen(0, host);
    await once(server, 'listening');
    if (!FETCH_BLOCKED_PORTS.has(server.address().port)) return server;
    await new Promise(resolve => server.close(resolve));
  }
  throw new Error('No fetch-safe ephemeral port could be bound.');
}
