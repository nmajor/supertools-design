---
name: 07-email-mailboxes
description: Make support@, contact@ and privacy@ work on the root domain through Cloudflare. Email Routing sends all incoming mail to the shared router Worker, which posts it to Chatwoot; Email Sending lets Chatwoot reply as the domain. No mailboxes and no passwords.
---

# 07 — Support addresses (Cloudflare)

Makes `support@`, `contact@` and `privacy@<domain>` receive and send mail.
There are no mailboxes to create. Skill 08 makes the Chatwoot inboxes this
mail lands in.

## Three kinds of mail, never mixed

| Kind | Addresses | Receives | Sends |
|---|---|---|---|
| Support | `support@`, `contact@`, `privacy@` on the root domain | Cloudflare → router Worker → Chatwoot | Chatwoot → Cloudflare Email Sending |
| App mail: sign-in links, receipts, alerts | `email.<domain>` (skill 06), reply-to `support@` | Replies arrive as support mail | Ahasend, from the app |
| Outreach, only if the project does it | `nick@` on the root domain | Cloudflare → router Worker → one shared Google inbox | Backlink Operator or Parasite Operator, through that Google inbox |

- **Never send outreach, campaigns or cold email through Cloudflare or
  Ahasend.** Both are for mail a customer's own action triggered. A complaint
  there would take down support mail for every project on the account.
- Never put an outreach address in Chatwoot, or a support address in an
  outreach tool.
- These skills don't set up outreach. Every project shares one Google inbox,
  with one address per app. To add a project, follow the
  [outreach guide](https://github.com/nmajor/support-inbox/blob/main/docs/outreach-email.md).
- A project holds no mailbox password, IMAP or SMTP setting.

## Needs, once per Cloudflare account

- The router Worker is deployed. Its name comes from `SUPPORT_MAIL_WORKER`,
  default `support-mail`. It must accept any domain by default: `support@` and
  `contact@` to the `support@` inbox, `privacy@` to the `privacy@` inbox,
  anything else refused.
- Chatwoot's own server-wide SMTP setting points at Cloudflare Email Sending.
- The API token has DNS: Edit, Email Routing Rules: Edit, Zone Settings: Edit
  and Email Sending: Edit for the zone.

## Inputs

- `.supertools-state/00-prereqs.json`, `.supertools-state/05-domain-dns.json` (status: ok)
- `.supertools-state/project.json` → `domain`
- `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`

## What setup.mjs does

1. Stops if the domain is a subdomain of its zone, if the router Worker is
   missing, or if the root already has another mail provider, SPF or
   catch-all rule. It never replaces a working mail setup.
2. Adds a DMARC record that only watches (`p=none`), if there is none.
   Otherwise Cloudflare adds one that rejects.
3. Points the catch-all rule at the router Worker, then turns routing on.
   Cloudflare adds the MX, SPF and DKIM records.
4. Turns on sending for the domain. This adds records under `cf-bounce.<domain>`
   and one DKIM record. Skill 06's `email.<domain>` is untouched.

## Steps

1. ```sh
   node .skills/07-email-mailboxes/setup.mjs
   ```
2. ```sh
   node .skills/07-email-mailboxes/verify.mjs
   ```
   Confirms the rule, routing and sending are on, and that MX, SPF and DMARC
   resolve publicly.
3. Run skill 08 straight after. Until its inboxes exist, Chatwoot ignores mail
   for these addresses.
4. Stage candidate, then **in-line council** + **collab review**
   (`node .skills/_collab-review/run.mjs 07-email-mailboxes`). Both must
   approve before finalizing.

## Output

- Cloudflare: catch-all rule, routing on, sending on, and their DNS records.
- `.supertools-state/07-email-mailboxes.json` — receipt.
- `.supertools-state/07-email-mailboxes/before.json` — mail records and rule
  as they were before the run.

Re-runnable. Steps already done are skipped.

## Common failure modes

| Symptom | Fix |
|---|---|
| `already has mail set up` | The root domain has another provider. Move its mail first, remove its MX, SPF or rule, then re-run. |
| 403 from Cloudflare | The token lacks one of the permissions above for this zone. |
| `550 Address does not exist` or `Email sending is not enabled` right after setup | New settings take about a minute to spread. Try again. |
| Mail is accepted but never shows in Chatwoot | Skill 08 hasn't made the inbox, or its address is spelled differently. |
