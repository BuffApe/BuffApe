# Partners and affiliates

`@buffcore/affiliates` is a server extension requiring `@buffcore/payments` (AFF0's paid lines).
It arrives off. Silent mode defaults to `true`: it gathers clicks, attribution and commissions,
provides Owner-only review, sends no messages, exposes no affiliate portal and refuses payouts.
There are no screens in this slice.

Add both extensions to the product's composition and grant affiliates `reads: ['contact']`,
`hosts: []`. Configure it in the composition's `settings`:

```ts
affiliates: {
  silent: true,
  rates: { plan: 1250, seat: 1000 }, // basis points, product-defined line types
  durationMonths: 12,
  landingPath: '/pricing',
}
```

Register the exported `affiliateRedirects` in the **product's** HTTP plugin. An extension cannot
register raw HTTP; this bridge turns the validated click action's answer into HTTP 302, a cookie
and `Cache-Control: no-store`. Other requests are unchanged. For example, the product module can
declare `plugin: affiliateRedirects`, or call `await affiliateRedirects(server, app)` from its
existing plugin. Register it before serving requests. Keep the redirect and sign-up API on the
same first-party host so the host-only cookie reaches sign-up. Without this bridge, the click
route returns its transport envelope as JSON and must not be used as a public navigation link.

The Owner publishes the configured terms before collecting referrals, creates affiliates and
tagged links, and shares the returned URL. All routes are schemas in `@buffcore/affiliates/contract`:

| Door under `/v1/admin/ext/affiliates` | Purpose |
|---|---|
| `POST /affiliates` | Create with `email` and optional `accountId` |
| `POST /affiliates/:affiliateId/close` | Stop new referrals and earnings |
| `POST /affiliates/:affiliateId/links` | Create a code with a `placement` slug |
| `POST /terms/publish` | Publish configuration for future sellers |
| `POST /affiliates/:affiliateId/clients` | Set an existing client's seller once |
| `GET /affiliates/:affiliateId/statement?month=YYYY-MM` | UTC totals by line type and currency |
| `GET /payouts/export?month=YYYY-MM` | CSV totals in integer minor units; pays nothing |
| `POST /affiliates/:affiliateId/payouts` | Approve `{ month, currency }` for manual payment |

Creation, closure, links, terms and client registration are always-human actions: machine/agent
proposals wait for the Owner when Automation is installed, otherwise they are refused. Contact
input additionally requires the product to let `contact` out. Statement/export reads and payout
approval are closed to machines, agents, members and non-Owner operators. Payout approval is
refused in silent mode, and records a positive monthly total once per affiliate/currency/month;
it does not transfer money. The CSV is a review aid, includes no customer names or contact data,
and may include negative balances for a person to carry forward.

`GET /v1/ext/affiliates/links/:code` counts a click and sets a signed, host-only `HttpOnly`,
`SameSite=Lax` cookie for 90 days (`Secure` on HTTPS). One constant, `WINDOW` in `links.ts`,
sets both cookie lifetime and attribution validity; it is not a setting. Optional `to` is a local app path;
outside URLs are refused. Each placement has its own link code. The browser's latest click
replaces its cookie. At sign-up, identity's additive `onSignup` hook receives parsed non-auth
cookies, with every identity cookie removed. Each subscriber has its own savepoint: failure is
logged without cookie values, and the account stands. Affiliates records the seller once. Old, future, invalid and closed links
are ignored. Without published terms there is no attribution. Operator client registration
starts the duration at registration. Duration uses UTC calendar months, clamped to month end;
paid lines on or after expiry earn nothing. Existing sellers retain their published rates.
Refunds retain the original rate, even after closure or expiry. Event IDs are unique and paid
lines accrue once; delivery before the paid subscriber backfills that line's original accrual.
No customer-leaving clawback is invented: this slice consumes actual refund/dispute line events;
a separate clawback policy and event would need an agreed window.

Referred customers' privacy exports include only whether and when they were referred, without
affiliate IDs, rates or commission amounts. Affiliates' own exports keep their records, links,
payouts and ledger entries, omitting other customers' account IDs. Deletion removes contacts and
links, detaches the deleted account/affiliate from retained ledger and payout amounts, and
removes the account's seller. The business keeps its books. Cookies never enter events or logs.
There is no payout provider, announcement, notification, tax form or affiliate-facing screen.

## License

Apache-2.0. Copyright © 2026 BuffApe. See [LICENSE](LICENSE) and [NOTICE](NOTICE).
