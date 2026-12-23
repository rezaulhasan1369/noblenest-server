// Native Vercel Express entry. Vercel only accepts an entrypoint that imports
// express directly, and it must not be shadowed by a file named app.js.
// Construction stays in src/server.js; this file only re-exposes the app.
import 'express';
import app from './src/server.js';

export default app;
