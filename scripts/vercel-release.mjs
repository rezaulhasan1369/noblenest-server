#!/usr/bin/env node
// Staged Vercel release: stage a candidate WITHOUT touching the production alias, verify it,
// and only then promote. Prints no secrets. Requires the Vercel CLI login and:
//   VERCEL_ORG_ID, VERCEL_PROJECT_ID           (identify the existing project; no .vercel link needed)
//   RELEASE_CHECKS=<path to JSON checks file>  (see scripts/vercel-release.checks.example.json)
//   VERCEL_AUTOMATION_BYPASS_SECRET (optional) lets `verify` call a protected candidate URL; only
//                                   use a secret the owner created and revoke it afterwards.
// Usage:
//   node scripts/vercel-release.mjs stage            deploy candidate (--prod --skip-domain), record rollback target
//   node scripts/vercel-release.mjs verify           run the checks against the candidate URL
//   node scripts/vercel-release.mjs promote          promote the verified candidate, then re-run checks on the alias
//   node scripts/vercel-release.mjs rollback         promote the recorded previous production deployment
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';

const STATE = '.vercel-release.json';
const command = process.argv[2];
const need = name => { if (!process.env[name]) { console.error(`Missing ${name}`); process.exit(2); } return process.env[name]; };
// Arguments are fixed flags, URLs, deployment ids and commit metadata. Allow-list them so no shell metacharacter can
// ever reach a shell. Windows needs a shell for the npx .cmd shim; there we pass ONE fully validated command string
// (not an args array with shell:true, which is what Node warns about as DEP0190). Elsewhere no shell is used.
const SAFE_ARG = /^[A-Za-z0-9@._:/=,+-]+$/;
const run = args => {
  for (const a of args) if (!SAFE_ARG.test(a)) { console.error('Refusing unsafe argument for the Vercel CLI.'); process.exit(2); }
  const all = ['--yes', 'vercel', ...args];
  return process.platform === 'win32' ? spawnSync('npx ' + all.join(' '), { encoding: 'utf8', shell: true }) : spawnSync('npx', all, { encoding: 'utf8' });
};
const vercel = (args, both = false) => { const r = run(args); if (r.status !== 0) { console.error((r.stderr || r.stdout || '').split('\n').slice(-6).join('\n')); process.exit(r.status || 1); } return both ? `${r.stdout}\n${r.stderr}` : r.stdout.trim(); };
const git = (...a) => spawnSync('git', a, { encoding: 'utf8' }).stdout.trim();
const load = () => JSON.parse(fs.readFileSync(STATE, 'utf8'));
const save = s => fs.writeFileSync(STATE, JSON.stringify(s, null, 2));
const checks = () => JSON.parse(fs.readFileSync(need('RELEASE_CHECKS'), 'utf8'));

async function runChecks(base, label) {
  const headers = process.env.VERCEL_AUTOMATION_BYPASS_SECRET ? { 'x-vercel-protection-bypass': process.env.VERCEL_AUTOMATION_BYPASS_SECRET } : {};
  let failed = 0;
  for (const c of checks().checks) {
    let status = 0, text = '';
    try { const res = await fetch(base + c.path, { headers: { ...headers, ...(c.headers || {}) }, redirect: 'manual', signal: AbortSignal.timeout(15000) }); status = res.status; text = await res.text(); } catch (e) { text = String(e.message); }
    const ok = c.status.includes(status) && (!c.contains || text.includes(c.contains)) && (!c.notContains || !text.includes(c.notContains));
    console.log(`${ok ? 'PASS' : 'FAIL'} [${label}] ${c.name} -> ${status}`);
    if (!ok) failed++;
  }
  return failed === 0;
}

if (command === 'stage') {
  need('VERCEL_ORG_ID'); need('VERCEL_PROJECT_ID');
  if (git('status', '--porcelain')) { console.error('Refusing to stage: working tree is not clean.'); process.exit(2); }
  const commit = git('rev-parse', '--short', 'HEAD');
  const prod = checks().productionAlias;
  const rollback = vercel(['inspect', prod], true).match(/\bid\s+(dpl_\w+)/)?.[1];
  if (!rollback) { console.error('Could not identify the current production deployment (rollback target).'); process.exit(2); }
  const out = vercel(['deploy', '--prod', '--skip-domain', '--yes', '--meta', `commit=${commit}`, '--meta', 'release=staged'], true);
  const url = [...out.matchAll(/https:\/\/[a-z0-9-]+\.vercel\.app/g)].map(m => m[0]).filter(u => u !== prod).pop();
  if (!url) { console.error('Deployment finished but no candidate URL was found; list deployments in the dashboard.'); process.exit(2); }
  save({ commit, rollback, candidate: url, verified: false });
  console.log(`candidate ${url}\ncommit ${commit}\nrollback target ${rollback}\nproduction alias unchanged: ${prod}`);
} else if (command === 'verify') {
  const s = load();
  s.verified = await runChecks(s.candidate, 'candidate'); save(s);
  process.exit(s.verified ? 0 : 1);
} else if (command === 'promote') {
  const s = load();
  if (!s.verified) { console.error('Refusing to promote: candidate has not passed `verify`.'); process.exit(2); }
  vercel(['promote', s.candidate, '--yes']);
  const ok = await runChecks(checks().productionAlias, 'production');
  console.log(ok ? 'Promotion verified.' : `Production checks FAILED. Roll back: node scripts/vercel-release.mjs rollback (target ${s.rollback})`);
  process.exit(ok ? 0 : 1);
} else if (command === 'rollback') {
  const s = load(); vercel(['promote', s.rollback, '--yes']);
  console.log('Rolled back to', s.rollback, (await runChecks(checks().productionAlias, 'production')) ? 'and verified.' : 'but checks still fail; investigate.');
} else { console.error('Usage: stage | verify | promote | rollback'); process.exit(2); }
