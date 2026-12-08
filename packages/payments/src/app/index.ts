// `@buffcore/payments/app`: the "Plan and billing" screen, wired and as views (for the product's
// prototype), the billing route a product reads its plans from, and their strings for the app
// shell. The product's route is one line, at `/payments` (where Checkout and the portal come back):
// `export { BillingScreen as default } from '@buffcore/payments/app';`.
import { defineAppExtension } from '@buffcore/app-shell';
import en from './i18n/en.ts';
import es from './i18n/es.json' with { type: 'json' };
import { appLanguages } from './i18n/lang/index.ts';

// What a product reads to show its plans and prices outside this screen: the route, its shapes
// and the price in the reader's words (`useRoute(getBilling, { params: { accountId } })`).
export { type Billing, getBilling, Plan, Price, Subscription, startCheckout } from '../contract.ts';
export { priceText } from '../price.ts';
export { BillingScreen } from './BillingScreen.tsx';
export { BillingView, type BillingViewProps } from './BillingView.tsx';
export { FailedPaymentNotice, type FailedPaymentNoticeProps } from './FailedPaymentNotice.tsx';

export const catalog = { en, es };

export default defineAppExtension({ key: 'payments', catalog, languages: appLanguages });
