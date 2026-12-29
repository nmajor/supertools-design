import test from 'node:test';
import assert from 'node:assert/strict';
import { catchAllIsRouter, isCloudflareMx, mailConflicts } from './mail-routing.mjs';

const router = { enabled: true, actions: [{ type: 'worker', value: ['support-mail'] }] };
const cfMx = { content: 'route1.mx.cloudflare.net' };
const cfSpf = { content: '"v=spf1 include:_spf.mx.cloudflare.net ~all"' };
const state = (over = {}) => ({ mx: [], spf: [], catchAll: { enabled: false, actions: [{ type: 'drop' }] }, ...over });

test('a new domain and a finished domain have no conflicts', () => {
  assert.deepEqual(mailConflicts(state(), 'support-mail'), []);
  assert.deepEqual(mailConflicts(state({ mx: [cfMx], spf: [cfSpf], catchAll: router }), 'support-mail'), []);
});
test('an existing mail setup stops the run', () => {
  assert.match(mailConflicts(state({ mx: [{ content: 'aspmx.l.google.com' }] }), 'support-mail')[0], /aspmx/);
  assert.match(mailConflicts(state({ spf: [{ content: 'v=spf1 include:_spf.google.com -all' }] }), 'support-mail')[0], /SPF/);
  assert.equal(mailConflicts(state({ spf: [cfSpf, cfSpf] }), 'support-mail').length, 1);
  assert.match(mailConflicts(state({ catchAll: { enabled: true, actions: [{ type: 'forward', value: ['a@b.c'] }] } }), 'support-mail')[0], /catch-all/);
});
test('the rule must be on and name the right Worker', () => {
  assert.equal(catchAllIsRouter(router, 'support-mail'), true);
  assert.equal(catchAllIsRouter({ ...router, enabled: false }, 'support-mail'), false);
  assert.equal(catchAllIsRouter(router, 'other'), false);
  assert.equal(isCloudflareMx('route2.mx.cloudflare.net.'), true);
  assert.equal(isCloudflareMx('mx.cloudflare.net.evil.example'), false);
});
