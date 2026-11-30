/** The payments extension's app strings: the English source. Spanish is in `es.json`. */
export default {
  // A price, by how often it is paid
  'payments.price.day': '{every, plural, one {{amount} a day} other {{amount} every # days}}',
  'payments.price.week': '{every, plural, one {{amount} a week} other {{amount} every # weeks}}',
  'payments.price.month': '{every, plural, one {{amount} a month} other {{amount} every # months}}',
  'payments.price.year': '{every, plural, one {{amount} a year} other {{amount} every # years}}',
  // The billing screen
  'payments.app.title': 'Plan and billing',
  'payments.app.back': 'Back',
  'payments.app.testMode': 'Test mode',
  'payments.app.testModeHelp':
    'No real money moves. To try it, pay with Stripe’s test card 4242 4242 4242 4242.',
  'payments.app.off': 'Payments aren’t set up yet. Check back soon.',
  'payments.app.confirming':
    'Thanks! Stripe is confirming your payment. This page updates in a moment.',
  'payments.app.waiting': 'Checkout is waiting for approval.',
  'payments.app.choose.title': 'Choose a plan',
  'payments.app.choose.continue': 'Continue to payment',
  'payments.app.choose.secure':
    'You pay on Stripe’s secure page. Your card details go to Stripe only.',
  'payments.app.current.title': 'Your plan',
  'payments.app.status.active': 'Active',
  'payments.app.status.past_due': 'Payment due',
  'payments.app.status.ending': 'Ending',
  'payments.app.renews': 'Renews on {date}',
  'payments.app.ends': 'Ends on {date}',
  'payments.app.manage': 'Manage subscription',
  'payments.app.manageHelp':
    'Change your plan or card, cancel, and find every receipt in Stripe’s billing portal.',
  'payments.app.oneOff.title': 'One-off purchases',
  'payments.app.oneOff.buy': 'Buy',
  'payments.app.oneOff.paid': 'Paid',
  // A payment that failed
  'payments.app.failed.title': 'Your last payment didn’t go through',
  'payments.app.failed.body':
    'The payment of {amount} on {date} failed. Stripe tries again in a few days; update your card to pay now.',
  'payments.app.failed.update': 'Update card',
} satisfies Record<string, string>;
