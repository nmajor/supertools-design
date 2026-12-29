#!/usr/bin/env node
// 07-email-mailboxes verifier. Read-only.
// Rule → router Worker, routing on, sending on, and the records resolve publicly.

import fs from 'node:fs/promises';
import path from 'node:path';
import dnsp from 'node:dns/promises';
import { loadEnv, requireEnv, PROJECT_ROOT } from '../_shared/env.mjs';
import { resolveZone } from '../_shared/cf.mjs';
import { catchAllIsRouter, isCloudflareMx, isSpf, readMailState, routerWorker, spfAllowsCloudflare } from '../_shared/mail-routing.mjs';

const checks = [];
const check = (name, ok, detail = '') => checks.push({ name, ok: Boolean(ok), detail });

async function resolveWithRetry(fn, ms = 60_000) {
  const start = Date.now();
  while (Date.now() - start < ms) {
    try { const v = await fn(); if (v) return v; } catch {}
    await new Promise((r) => setTimeout(r, 5000));
  }
  return null;
}
const txt = async (name) => (await dnsp.resolveTxt(name)).map((t) => t.join(''));

async function main() {
  loadEnv();
  requireEnv(['CLOUDFLARE_API_TOKEN', 'CLOUDFLARE_ACCOUNT_ID']);
  const { domain } = JSON.parse(await fs.readFile(path.join(PROJECT_ROOT, '.supertools-state', 'project.json'), 'utf-8'));
  dnsp.setServers(['1.1.1.1', '8.8.8.8']);
  const zone = await resolveZone(domain);

  const [state, mx, spf, dmarc] = await Promise.all([
    readMailState(zone.id, domain),
    resolveWithRetry(async () => { const r = await dnsp.resolveMx(domain); return r.length ? r : null; }),
    resolveWithRetry(async () => (await txt(domain)).find((t) => isSpf(t) && spfAllowsCloudflare(t))),
    resolveWithRetry(async () => (await txt(`_dmarc.${domain}`)).find((t) => /^v=DMARC1/i.test(t))),
  ]);

  check('routing enabled', state.routingEnabled);
  check(`all mail goes to ${routerWorker()}`, catchAllIsRouter(state.catchAll));
  check('sending enabled', state.sender?.enabled, state.sender ? '' : 'not set up');
  // A stale MX beside Cloudflare's would split incoming mail.
  check('MX is Cloudflare only', mx?.every((m) => isCloudflareMx(m.exchange)), (mx || []).map((m) => m.exchange).join(', ') || 'not resolving within 60s');
  check('SPF allows Cloudflare', spf, spf || 'not resolving within 60s');
  check('DMARC present', dmarc, dmarc || 'not resolving within 60s');

  for (const c of checks) console.log(`[${c.ok ? 'OK ' : 'FAIL'}] ${c.name}${c.detail ? ' — ' + c.detail : ''}`);
  console.log(`\n${checks.filter((c) => c.ok).length}/${checks.length} checks passed`);
  process.exit(checks.every((c) => c.ok) ? 0 : 1);
}

main().catch((e) => { console.error(e.stack || e.message); process.exit(2); });
