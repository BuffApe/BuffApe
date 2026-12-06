/** The payments extension's server strings: the English source. Spanish is in `es.json`. */
export default {
  // Its routes as rights in an account (Account › Who can do what)
  'payments.actions.get_billing': 'See the account’s plan and payments',
  'payments.actions.start_checkout': 'Pay for a plan',
  'payments.actions.open_portal': 'Change the plan, the card, or cancel',
  'payments.actions.change_items': 'Change subscription plans and quantities',
  // Its errors
  'payments.errors.off': 'Payments aren’t set up yet.',
  'payments.errors.provider': 'Stripe didn’t answer as expected. Try again in a moment.',
  'payments.errors.noPrice': 'This plan has no price in Stripe yet.',
  'payments.errors.returnPath': 'This checkout return path is unavailable.',
  'payments.errors.subscribed':
    'This account has a subscription already: change its plan in the billing portal.',
  'payments.errors.noCustomer': 'This account hasn’t paid for anything yet.',
  'payments.errors.unknownPlan': 'This plan is not offered.',
  'payments.errors.basePlans': 'A subscription can have only one base plan.',
  'payments.errors.duplicatePlan': 'Each plan can appear only once.',
  'payments.errors.quantity': 'This plan allows a quantity of one only.',
  'payments.errors.oneOffItems': 'A one-off plan must be bought on its own.',
  'payments.errors.currency': 'All items must use the same currency.',
  'payments.errors.interval': 'All items must use the same billing interval.',
  'payments.errors.noSubscription': 'This account has no live subscription to change.',
  'payments.errors.recurringItems': 'Subscription items must have recurring prices.',
  'payments.errors.unnamedItems':
    "Payments can't name a price on this subscription. Change it in Stripe's dashboard.",
  'payments.errors.notMetered':
    'A usage price for this plan isn’t billed by use through a Stripe meter. Set it up in Stripe first.',
  'payments.errors.sharedMeter':
    'Two usage prices on this subscription report to the same Stripe meter, so usage would be billed twice. Give each its own meter.',
  'payments.errors.meterSetup':
    'A usage price for this plan needs an active Stripe meter that sums usage, and no quantity transform.',
  'payments.errors.usageKeyTaken':
    'This usage key belongs to another report with different usage. Use a key of its own.',
  'payments.errors.meteredNotInPlan': 'This account’s plan doesn’t bill this usage.',
  'payments.errors.usageQuantity': 'Usage must be a whole number of units, at least one.',
  'payments.errors.usageTime': 'Usage must be from the last 35 days, and not in the future.',
  'payments.errors.usageKey': 'Each usage report needs its own key, up to 200 characters.',
  // Its line on Operations › Status
  'payments.name': 'Payments',
  'payments.status.events': 'Stripe events',
  'payments.status.items': 'Subscription items',
  'payments.status.items.problem': '{id}: {rule}',
  'payments.status.items.more': '{id}: {rule} ({count} subscriptions need review)',
  'payments.status.items.unnamed': "a price Payments can't name",
  'payments.status.items.atLeast': '{id}: {rule} (at least {count} needing review)',
  'payments.status.items.limited':
    'At least {count} live subscriptions; only the first {limit} were checked.',
  'payments.status.mode.test': 'Test mode',
  'payments.status.mode.live': 'Live',
  'payments.status.mode.refused': 'Live key refused',
} satisfies Record<string, string>;
