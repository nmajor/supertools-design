// Support mail through Cloudflare: Email Routing in, Email Sending out.
//
// Every project shares one router Worker. It takes all mail for a domain,
// sorts it by address, and posts support mail to Chatwoot. Projects hold no
// mailbox logins.

import { cf } from './cf.mjs';

export const routerWorker = () => process.env.SUPPORT_MAIL_WORKER || 'support-mail';

const bare = (s) => String(s).trim().replace(/^"+|"+$/g, '').replace(/\.$/, '');
export const isCloudflareMx = (host) => /\.mx\.cloudflare\.net$/i.test(bare(host));
export const isSpf = (text) => /^v=spf1\b/i.test(bare(text));
export const spfAllowsCloudflare = (text) => /include:_spf\.mx\.cloudflare\.net/i.test(text);

export async function api(path, method = 'GET', body) {
  const r = await cf(path, { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  if (!r.ok) throw new Error(`Cloudflare ${method} ${path} failed (${r.status}): ${JSON.stringify(r.body.errors || r.body)}`);
  return r.body.result;
}

/** Everything setup and verify need to know about a domain's mail, read-only. */
export async function readMailState(zoneId, domain) {
  const [records, routing, catchAll, senders] = await Promise.all([
    api(`/zones/${zoneId}/dns_records?per_page=500`),
    api(`/zones/${zoneId}/email/routing`),
    api(`/zones/${zoneId}/email/routing/rules/catch_all`),
    api(`/zones/${zoneId}/email/sending/subdomains`),
  ]);
  return {
    mx: records.filter((r) => r.type === 'MX' && r.name === domain),
    spf: records.filter((r) => r.type === 'TXT' && r.name === domain && isSpf(r.content)),
    dmarc: records.filter((r) => r.type === 'TXT' && r.name === `_dmarc.${domain}`),
    routingEnabled: routing.enabled === true,
    catchAll,
    sender: (senders || []).find((s) => s.name === domain) || null,
  };
}

/** True when the catch-all rule hands every message to the router Worker. */
export function catchAllIsRouter(rule, worker = routerWorker()) {
  return rule?.enabled === true
    && (rule.actions || []).some((a) => a.type === 'worker' && (a.value || []).includes(worker));
}

/**
 * Reasons to stop before changing anything. Existing mail setups are never
 * replaced silently: someone may be reading that mailbox.
 */
export function mailConflicts(state, worker = routerWorker()) {
  const out = [];
  const foreign = state.mx.filter((r) => !isCloudflareMx(r.content));
  if (foreign.length) out.push(`other mail servers at the root: ${foreign.map((r) => r.content).join(', ')}`);
  if (state.spf.length > 1) out.push('more than one root SPF record');
  if (state.spf.length === 1 && !spfAllowsCloudflare(state.spf[0].content)) out.push(`root SPF is for another sender: ${state.spf[0].content}`);
  const action = state.catchAll?.actions?.[0]?.type;
  if (state.catchAll?.enabled && action && action !== 'drop' && !catchAllIsRouter(state.catchAll, worker)) out.push('the catch-all rule already sends mail somewhere else');
  return out;
}
