import type { PaymentsSettings } from '@buffcore/payments';

/**
 * The playground's plans for the payments extension (E3): two plans to subscribe to and change
 * between in the portal, and a one-off purchase. Each key is its Stripe price's lookup key, made
 * in Stripe's sandbox.
 */
export const payments = {
  returnPaths: ['/payments'],
  plans: {
    playground_plus: { name: 'playground.plans.plus', description: 'playground.plans.plusAbout' },
    playground_pro: { name: 'playground.plans.pro', description: 'playground.plans.proAbout' },
    playground_credits: {
      name: 'playground.plans.credits',
      description: 'playground.plans.creditsAbout',
    },
  },
} satisfies Partial<PaymentsSettings>;

/** The plans' names, in the server's catalog: the API answers them in the reader's language. */
export const paymentsCatalog = {
  en: {
    'playground.plans.plus': 'Plus',
    'playground.plans.plusAbout': 'Unlimited notes, and AI titles for each.',
    'playground.plans.pro': 'Pro',
    'playground.plans.proAbout': 'Everything in Plus, for a whole family.',
    'playground.plans.credits': '100 AI credits',
    'playground.plans.creditsAbout': 'For the AI drafts, used as you go.',
  },
  es: {
    'playground.plans.plus': 'Plus',
    'playground.plans.plusAbout': 'Notas sin límite, y títulos con IA para cada una.',
    'playground.plans.pro': 'Pro',
    'playground.plans.proAbout': 'Todo lo de Plus, para toda la familia.',
    'playground.plans.credits': '100 créditos de IA',
    'playground.plans.creditsAbout': 'Para los borradores con IA, a medida que los usas.',
  },
};
