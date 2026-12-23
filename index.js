// Native Vercel Express entry. Vercel's framework detection prefers a root
// index.js over src/app.js (which is a factory without a default export).
// Construction stays in src/server.js; this file only re-exposes the app.
import app from './src/server.js';

export default app;
