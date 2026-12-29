#!/usr/bin/env node
// 07-email-mailboxes setup.
// Sends all root-domain mail to the shared router Worker (Cloudflare Email
// Routing) and lets Chatwoot send as the domain (Cloudflare Email Sending).

import fs from 'node:fs/promises';
import path from 'node:path';
import { loadEnv, requireEnv, PROJECT_ROOT } from '../_shared/env.mjs';
import { resolveZone } from '../_shared/cf.mjs';
import { api, catchAllIsRouter, isCloudflareMx, mailConflicts, readMailState, routerWorker } from '../_shared/mail-routing.mjs';

const STATE_SUB = path.join(PROJECT_ROOT, '.supertools-state', '07-email-mailboxes');
const log = (...a) => console.log(...a);
const die = (m) => { console.error(m); process.exit(1); };

async function main() {
  loadEnv();
  requireEnv(['CLOUDFLARE_API_TOKEN', 'CLOUDFLARE_ACCOUNT_ID']);
  await fs.mkdir(STATE_SUB, { recursive: true });

  const { domain } = JSON.parse(await fs.readFile(path.join(PROJECT_ROOT, '.supertools-state', 'project.json'), 'utf-8'));
  if (!domain) die('project.json has no "domain" — run skill 00.');
  const zone = await resolveZone(domain);
  // The rule covers the whole zone, so a subdomain project would take over its parent's mail.
  if (!zone.exact) die(`${domain} is a subdomain of ${zone.name}. Support mail needs the project's own domain. Buy it, or skip 07 and 08 until then.`);

  const worker = routerWorker();
  await api(`/accounts/${process.env.CLOUDFLARE_ACCOUNT_ID}/workers/scripts/${worker}/settings`)
    .catch((e) => die(`The router Worker "${worker}" isn't in this Cloudflare account. Deploy it first. ${e.message}`));

  const before = await readMailState(zone.id, domain);
  await fs.writeFile(path.join(STATE_SUB, 'before.json'), JSON.stringify(before, null, 2) + '\n');
  const conflicts = mailConflicts(before, worker);
  if (conflicts.length) die(`${domain} already has mail set up, so nothing was changed:\n- ${conflicts.join('\n- ')}\nMove or remove it by hand, then re-run.`);

  const done = [];
  // Without a DMARC record, Cloudflare adds one that rejects. Start with one that only watches.
  if (!before.dmarc.length) {
    await api(`/zones/${zone.id}/dns_records`, 'POST', {
      type: 'TXT', name: `_dmarc.${domain}`, content: 'v=DMARC1; p=none; adkim=r; aspf=r;', ttl: 1, comment: 'supertools 07-email-mailboxes',
    });
    done.push('dmarc');
  }
  // The rule goes in before routing is on, so no mail arrives without somewhere to go.
  if (!catchAllIsRouter(before.catchAll, worker)) {
    await api(`/zones/${zone.id}/email/routing/rules/catch_all`, 'PUT', {
      name: `All mail to ${worker}`, enabled: true, matchers: [{ type: 'all' }], actions: [{ type: 'worker', value: [worker] }],
    });
    done.push('catch-all');
  }
  if (!before.routingEnabled || !before.mx.some((r) => isCloudflareMx(r.content))) {
    await api(`/zones/${zone.id}/email/routing/enable`, 'POST', {});
    done.push('routing');
  }
  if (!before.sender) {
    await api(`/zones/${zone.id}/email/sending/subdomains`, 'POST', { name: domain });
    done.push('sending');
  }
  log(done.length ? `[mail] set up: ${done.join(', ')}` : '[mail] already set up');

  console.log('---SETUP_DONE---');
  console.log(JSON.stringify({ domain, zoneId: zone.id, worker, changed: done, completedAt: new Date().toISOString() }, null, 2));
}

main().catch((e) => { console.error(e.stack || e.message); process.exit(1); });
