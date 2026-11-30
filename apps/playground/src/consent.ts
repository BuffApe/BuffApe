import type { ConsentConfig } from '@buffcore/modules/consent';

/**
 * The playground's consent: a grown-up's consent before a profile uses it, and optional email
 * offers for intake respondents. Both legal texts are seeded in English and Spanish. Only
 * BuffCore's `test` method, which
 * passes in development and tests and is refused in production. Products add their own method
 * (a tutoring app: a card check).
 */
export const consent = {
  kinds: {
    intake_email: {
      label: 'intake.consent.email',
      about: 'account',
      text: 'consent.intake_email',
      methods: ['test'],
    },
    family: {
      label: 'notes.consent.family',
      about: 'profile',
      required: true,
      text: 'consent.family',
      methods: ['test'],
    },
  },
  methods: {},
} satisfies ConsentConfig;
