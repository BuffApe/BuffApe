# @buffcore/payments

An extension (docs/EXTENSIONS.md): the product's plans and one-off payments through Stripe Checkout, Stripe's customer portal to change plan, update the card or cancel, and failed payments in the console. Test mode by default. BuffApe's own billing is its first user; it moves onto F3's money ledger when that arrives.

- **Install:** `pnpm ape add @buffcore/payments` shows what it asks for (it holds `contact`, the address each customer gives Stripe, and calls `api.stripe.com` only) and writes its grant. **Remove:** `pnpm ape remove payments` (`--drop-tables` drops its tables first).
- **Its key:** `STRIPE_SECRET_KEY` in the server's environment (a restricted `rk_` key works too). Nothing else: Checkout and the portal are Stripe's pages, so no publishable key, and the webhook is never trusted, so no signing secret.

## Set it up

1. **The plans,** in the product's composition (`apps/api/src/app.ts`), with their names in the product's catalog:

   ```ts
   defineApp({
     product,
     modules,
     settings: { payments: { plans: { plus: { name: 'myapp.plans.plus', description: 'myapp.plans.plusAbout' } } } },
     catalogs: [{ en: { 'myapp.plans.plus': 'Plus', … }, es: { … } }],
   });
   ```

   A plan's key is its Stripe price's **lookup key**: give the test price and the live price the same one, and the setting works in both modes. A price that recurs is a subscription; one that doesn't is a one-off payment. Up to 10 plans. Set `quantity: true` to allow more than one of a plan, and `addOn: true` to let it sit beside other plans. Both are optional and default to false.
2. **In Stripe:** an active price with a fixed amount for each plan, its lookup key the plan's key, and the customer emails (receipts, failed payments) on. Nothing else: payments gives the portal its own configuration through the API (below). Make a price in the Dashboard (a product with a price; set the price's lookup key), or through the API; this one is a recurring plan `plus`, 5.00 USD a month, and a one-off plan leaves out `recurring[interval]`:

   ```sh
   curl https://api.stripe.com/v1/prices -u "$STRIPE_SECRET_KEY:" -d lookup_key=plus -d currency=usd \
     -d unit_amount=500 -d "recurring[interval]=month" -d "product_data[name]=Plus"
   ```

   Make the live price the same way with the live key. A lookup key belongs to one price in a Stripe account (test and live apart), so look before you make: if the key is taken (an earlier try, a shared sandbox), `curl -u "$STRIPE_SECRET_KEY:" -G https://api.stripe.com/v1/prices -d "lookup_keys[]=plus"` shows that price. Use it when its amount and interval are the plan's; else make the new one with `-d transfer_lookup_key=true`, which moves the key to it.
3. **The webhook,** on a server Stripe can reach: an endpoint at `<APE_API_URL>/v1/ext/payments/events` for `checkout.session.completed` and `checkout.session.async_payment_succeeded`, `customer.subscription.*`, `invoice.paid`, `invoice.payment_failed` and `invoice.voided`. Without one (`ape dev`, a server with no public address), the worker reads the events each minute anyway.
4. **Live:** a test key (`sk_test_…`) works anywhere; a live key only when `APE_ENV` is `production`. Development, tests and staging refuse it, and the console says so: they never charge a real card.

**The webhook is never trusted:** its body is never read (so it carries no signature to check); it only asks the worker to read Stripe's events now, from Stripe's API with the secret key, and a flood of calls makes one waiting read.

## Paying in test mode

In a browser, pay Checkout with Stripe's test card `4242 4242 4242 4242` (any future date, any CVC). Without one (an agent, a script), make what Checkout would for a subscription, with the test key; a one-off plan is recorded from Checkout's own event, so pay that one in a browser:

1. Start a checkout as the member once (the billing screen's button, or `payments.start_checkout`): it makes the account's Stripe customer, whose ID is `customer_id` in `payments_customers`. Subscribe that customer, not another, or payments can't tell whose it is.
2. Attach Stripe's test payment method and make it the customer's default (`$cus` is the customer's ID; `$pm` the `id` that the attach answers):

   ```sh
   curl https://api.stripe.com/v1/payment_methods/pm_card_visa/attach -u "$STRIPE_SECRET_KEY:" -d customer=$cus
   curl https://api.stripe.com/v1/customers/$cus -u "$STRIPE_SECRET_KEY:" -d "invoice_settings[default_payment_method]=$pm"
   ```
3. Subscribe it to the plan's price (`$price` is the `id` that `curl -u "$STRIPE_SECRET_KEY:" -G https://api.stripe.com/v1/prices -d "lookup_keys[]=plus"` gives):

   ```sh
   curl https://api.stripe.com/v1/subscriptions -u "$STRIPE_SECRET_KEY:" -d customer=$cus -d "items[0][price]=$price"
   ```
4. Ask the worker to read Stripe's events now, rather than within the minute: `curl -X POST <APE_API_URL>/v1/ext/payments/events` (the address is in the product's `.env`). The billing screen then shows the plan active.

## How it works

1. **The billing screen** reads `payments.get_billing` (`GET /v1/ext/payments/accounts/:accountId`): the plans with Stripe's prices (one call to Stripe), the account's subscription, a payment that failed, and the one-off plans it paid for.
2. **Paying** (`payments.start_checkout`, `POST …/accounts/:accountId/checkout`) takes `{ plan, returnTo? }` for one item of quantity 1 or `{ items: [{ plan, quantity }], returnTo? }`. A signed-in member needs the `payments.start_checkout` right on the account in the path. The server resolves the configured plan keys to active provider prices. Price IDs, amounts and currency come from the provider, which charges tax using its own settings. Checkout creates the account's customer once, returns the hosted payment page and audits the member and account IDs. A second recurring checkout while the account has a live subscription is refused.

   `payments.returnPaths` in the app composition defaults to `['/payments']`. To send the member elsewhere after payment or cancellation, list the exact case-sensitive app paths, for example `['/payments', '/account/thanks']`, and pass one as `returnTo`. Entries start with `/` and use letters, digits, `/`, `.`, `_`, `~` or `-`, with no doubled slashes or dot segments. Omit `returnTo` for `/payments`. Checkout refuses unlisted paths and appends `?paid=<plan>` on success. The billing screen uses that marker to ask the worker to check the provider. A custom return page gets `?paid=<plan>`, and fulfilment waits for the minute sync unless the product calls `check_events` from that page. Fulfil a purchase from the provider-confirmed event.

   In an app screen, use the `startCheckout` route from `@buffcore/payments/app` with the SDK. In an installed extension's handler, declare `uses: ['payments.start_checkout']` and call `useAction(ctx, 'payments.start_checkout', { params: { accountId }, body: { plan, returnTo } })`. The usual extension installation grant suffices. Both calls use the member's rights and checkout rules. A rule can hold the call for a person, in which case it returns `waiting` in place of the URL. The offer is available to extensions using a member session. API keys, MCP clients and agents cannot start checkout.

   **Known limit.** `payments.start_checkout` is high-risk and always-human. With Automation enabled, an Owner's `approve` rule for people holds the call. The approved run does not return the hosted URL to the member, and a retry is held again. Leave checkout without an `approve` rule for people in this release.

   **The portal** (`payments.open_portal`, `POST …/accounts/:accountId/portal`) returns the account's portal URL. Its configuration lists the recurring plans the member may switch between, with proration, and allows card updates, cancellation at the period's end and reading invoices. Payments rebuilds the configuration when the recurring price IDs change. The portal returns to `/payments`.
3. **Stripe's events:** the worker's `payments.sync` (each minute, and at once when `POST /v1/ext/payments/events` is called) lists the new events from Stripe's API with the secret key, oldest first, and applies each once: its ID is written in the transaction of its changes (`payments_events`, kept 29 days: Stripe keeps events 30). The webhook's body is never read, so a forged call can only make the worker look sooner. A subscription or an invoice is read again from Stripe, so its state is the newest whatever order the events came in. Each read that worked is noted in Redis, and Operations › Status's line "Stripe events" (`payments.events`) says when the last was: healthy within 5 minutes, then down; unknown before the first; down with a live key refused; off while payments are off.
4. **Receipts:** Stripe's own. It emails them (a dashboard setting), and the portal lists every invoice with its PDF; a one-off payment gets an invoice too. BuffCore records paid lines; receipts stay at Stripe.
5. **Failed payments:** Stripe retries them and emails the customer. A failed try is a row until the invoice is paid or voided; the account sees it with the way to update the card, the Owner in the console.
6. **The console's reads** (the Owner): `payments.get_overview` (the mode, the plans with their prices, the counts), and `payments.list_subscriptions` and `payments.list_failed_payments`, audited sensitive reads.

### Subscription items

Once any plan enables `quantity` or `addOn`, the portal keeps the card, cancellation and receipts while plan switching goes through `change_items`; products using neither setting keep the portal's plan switch.

**For the product's owner:** if someone swaps a subscriber's price in Stripe's dashboard to one Payments has never seen, the subscriber keeps the access they had on that subscription, and Operations › Status flags it until the price is set right in Stripe.

Dashboard edits are stored exactly as Stripe reports them, and `payments.items` on Operations › Status names the first live subscription with unnamed prices or a structural rule violation, without correcting Stripe; retired plans are normal, and checks read at most 1,000 live rows with “at least” counts when more exist (unknown if the unexamined rows may hold a problem).

Checkout accepts either `plan` or `items`, plus the optional `returnTo`. Extra checkout fields, including fields inside an item, are refused. Write quantities stay between 1 and 999; reads accept any non-negative integer reported by Stripe.

Subscribers keep their locked prices when a lookup key moves: Payments stores each item's price ID internally and names a keyless price only from that same stored ID; a legacy row's earlier plan can name one remaining keyless item when every other item is already named, including seats added before the first sync. Product IDs never name a price. Changing a retained item's quantity keeps its existing Stripe price; only removed or newly added plans delete or add items.

Migration `0003-subscription-items` adds one internal list for every reported price: `{ priceId, plan?, quantity }`, with `plan` absent while unnamed. Reads expose only named entries as `{ plan, quantity }`; while an unnamed price leaves no named base plan, the account keeps its earlier `plan` and access follows the subscription's status. A price swap alone then emits no subscription change. An unnamed price degrades Status and refuses `change_items` in English or Spanish, directing the person to Stripe's dashboard, including when a fresh Stripe read finds it before its event was synced. The privacy export's `items` list includes every entry's quantity and its plan when known, without internal price IDs.

A subscription has 1–10 items, each `{ plan, quantity }` (quantity 1–999). It holds at most one base plan (a plan without `addOn: true`); every plan appears once, and a quantity above 1 needs `quantity: true`. All prices must use the same currency and billing interval, including its interval count. A one-off price works alone, including with quantity, and cannot sit among several items. Unknown plans and plans without a Stripe price are refused.

`payments.change_items` (`PUT /v1/ext/payments/accounts/:accountId/items { items }`) replaces a live subscription's items. Its account Owner, or a member whose role has `payments.change_items`, may call it. It is closed to machines and agents and marked high risk, always human. Server code calls `changeItems(ctx, accountId, items)` from `@buffcore/payments`; it goes through the same action and rights checks. Checkout and changes share the same item rules; changes require recurring prices. Stripe prorates the change on the next invoice using its default behavior. Payments reads Stripe's item IDs for the change and never stores them.

The action writes no local subscription state. Stripe's next report rewrites the whole `items` column. `subscriptionOf`, `get_billing` and the console's subscription list return `items: [{ plan, quantity }]` beside `plan`. That compatibility field is the base plan, or the first item when all are add-ons. Rows from before migration `0003-subscription-items` read as one item `{ plan, quantity: 1 }` until Stripe reports them again.

`payments.item_changed` is about `payments_customer`, with props `{ plan, from, to }`: the old and new quantities, 0 when added or removed. Each named difference emits one event; unchanged reports emit none, and removals are not inferred while an unnamed price might be an earlier named item. Its allowed plan keys are declared once at composition from the settings. Provider items whose lookup keys are no longer configured remain in reads, but emit no item event for that undeclared key. `payments.subscription_changed` keeps its existing meaning (a status or base-plan change).

### Metered prices: usage billed by the unit

A plan may name **metered prices** beside its fixed one, each a Stripe price by its lookup key with the unit it counts (a key in the product's catalog) and, optionally, its paid lines' type (`usage` unless set):

```ts
plans: {
  pro: { name: 'myapp.plans.pro', metered: { 'pro-hours': { unit: 'myapp.units.hours' } } },
}
```

- **In Stripe:** an active meter (Billing › Meters, its event name your choice, aggregated by sum), one per metered price, and a recurring price on it with `recurring[usage_type]=metered`, its lookup key the one named here and the plan's currency and interval (`-d "recurring[meter]=$meter" -d "recurring[usage_type]=metered" -d unit_amount_decimal=2.5`). A metered price's key is never also a plan's; up to 10 across the plans.
- **Checkout and `change_items`** add the plan's metered prices to the subscription with no quantity, and keep them through a change. They refuse, in the reader's language (`price_missing`), a named key whose price isn't metered on a meter (`notMetered`); a meter that isn't active or doesn't sum, or a price with `transform_quantity` (`meterSetup`: Payments shows quantity × rate, which only those bill); and two metered prices on one subscription that share a meter (`sharedMeter`, as Stripe would bill each report to both). While any plan has metered prices, the portal offers no plan switch (it would leave metered items behind): plans change through `change_items`.
- **Reporting:** server code only, `reportUsage(ctx, accountId, { price, quantity, at, key })` from `@buffcore/payments`. No route, MCP tool or offer reports usage. `quantity` is whole units (at least 1), `at` when it happened (the last 35 days, at most 5 minutes ahead: Stripe's window), and `key` is unique across the product (up to 200 characters; use the ID of the record you measured, `run-<id>`). It writes one row in `payments_usage` and its send job in one transaction, and answers `{ id, counted: true }`. The same report again changes nothing, answers `counted: false`, and queues the send again while Stripe hasn't taken it; the same key with another account, price or quantity is refused (`usageKeyTaken`), never dropped quietly. It refuses a price the account's live plan doesn't name, and an account with no live subscription. Called in a transaction, the row commits with it.
- **Sending:** the job `payments.send_usage` sends each row to Stripe's Billing Meters (`/v1/billing/meter_events`, never legacy usage records), with the row's ID as the event's `identifier` and the call's idempotency key, so a send retried after Stripe took it counts once. The row's `state` says whether Stripe took it: `pending`, `taken`, or `failed` with Stripe's refusal code; a failed send is tried again by the job (after 1, 5 and 30 minutes, then every 2 hours; 8 tries in all, then it waits in Failed jobs, where `ape jobs` retries it). Each send is counted in the row's `attempts` before Stripe is called. A report reported more than 23 hours ago whose send was ever started is never sent again (Stripe's resend guard lasts a day): it stays `failed` with `too_late`, as billing too little beats billing twice. The caller never needs to retry.
- **Reads:** `get_billing` (`usage`) and the console's `get_overview` (`usage`, across the live subscriptions) give each metered price's `quantity` this period (rows from the subscription's current period, as Stripe last reported it), `pending` (not yet taken), and `amount` so far in minor units at the price's per-unit rate (`null` while payments are off, and for a tiered price, whose amount only Stripe's invoice knows), to the same people who already see them.
- **Limits:** Payments checks `at` against Stripe's 35-day window when it is reported, not again when a retry sends it, so a report near that age can be refused by Stripe on a retry. A report dated in a period whose invoice is already final may not be billed by Stripe though its row says `taken`. The invoice's own sum, Stripe's period edges and proration of a removed metered item are proved only against Stripe's test clock.
- **On the invoice,** usage is a paid line of its type (`usage`), so whatever reads paid lines (affiliates' commission) treats it like a plan. `payments.lineTypes` still wins for a key it maps.

## Its parts

- **Its tables:** `payments_customers` (one per account, from its first Checkout: its Stripe customer, the address it gave Stripe, its subscription's base plan and items, state `active`, `past_due` or `canceled`, period start and end, and whether it ends then), `payments_usage` (usage reports, one per key), `payments_payments` (one-off payments, paid; failed subscription payments, until paid) and `payments_events` (the events applied).
- **Its events:** `payments.subscription_changed` (props: `status`), `payments.paid` and `payments.payment_failed`, about the customer row or the payment. `payments.line_paid` is a system event carrying `accountId`, the local `lineId`, `lineType`, tax-exclusive `amount` and `currency`. `payments.line_refunded` carries `lineId`, signed net `amount` and `currency`; read the original type with `paidLineOf`, including after configuration removes it. No address in them.
- **Paid lines:** `payments_payment_lines` holds each positive line's share of collected net (money collected minus charged tax), separate `tax`, and cumulative `refundedAmount` and `refundedTax`. Discounts, credit lines and customer credit balances reduce what earns; zero shares are skipped. Set `payments.lineTypes` beside `payments.plans` to map Stripe price lookup keys to types (for example `{ seats: 'seat', cloud: 'hosting' }`); unmapped prices use `plan`. Paid-event types are declared at composition. `paidLinesOf(em, accountId)` lists an account's lines, and `paidLineOf(em, lineId)` resolves a line event.
- **For the product's own code,** on the server (`@buffcore/payments`): `subscriptionOf(ctx, accountId)` gives `{ plan, items, status, periodEnd, ending }`, or `null` when the account has no subscription (none yet, or only a one-off payment). **Paid up is `status === 'active'`:** Stripe's `active` and `trialing`, and a subscription cancelled in the portal, which stays `active` (`ending` is true) until `periodEnd`. `past_due` is a payment Stripe is still retrying (its other unpaid states read this way too): the product decides whether that locks, or leaves the member in until it is `canceled`, which has ended. So a paid post opens when `sub?.plan === 'member' && sub.status === 'active'`. `paymentOf(ctx, id)` is for a subscriber to `payments.paid`. In the app (`@buffcore/payments/app`): `getBilling` (the plans with their prices and the account's subscription, read with `useRoute(getBilling, { params: { accountId } })`) and `priceText` (a price in the reader's words), to show a plan's price on the product's own screen.
- **In a product's test,** give an account a plan by writing its `payments_customers` row with SQL (`id`, `account_id`, `customer_id`, `plan` and `status`; the entity isn't exported).
- **Privacy:** an account's export holds `payments/billing.json`; deleting the account deletes its rows and its customer at Stripe (a job), which ends its subscription at once. Stripe keeps its invoices.
- **No vendor lock-in:** `PaymentProvider` (`provider.ts`) is the interface, with the calls payments make and no more; `stripe.ts` is its one implementation, its API version pinned.
- **Its screens** (approved provisionally, BC-D11): the app's `BillingScreen` ("Plan and billing", its views `BillingView` and `FailedPaymentNotice`, which a product may show anywhere) opens Stripe's pages in the same tab and, back from Checkout, waits for the plan to show; the console's Payments section (the Owner, `PaymentsScreen` and its view `PaymentsView`) only reads. The product's route, at `/payments`, is one line: `export { BillingScreen as default } from '@buffcore/payments/app';`.

## License

Apache-2.0. Copyright © 2026 BuffApe. See [LICENSE](LICENSE) and [NOTICE](NOTICE).
