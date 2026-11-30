// Made-up reports for replying by hand (v0.6 S18b): why no draft waits, and a reply written in the
// report's language. Every person and word here is invented.
import { childReport, owner, report } from './pilot-inbox.ts';

/** A member's report in Spanish, where the product keeps reports from AI (a tutoring app's case). */
export const keptReport = report(21, {
  receivedAt: '2026-10-12T16:40:00.000Z',
  reply: { state: 'none', why: 'kept' },
});

/** The reply, written in the language the member wrote in. */
export const spanishReply =
  'Hola, Lucía. Gracias por avisarnos. Ya vimos el problema con el título sugerido y lo estamos arreglando. Mientras tanto, la nota se guarda bien aunque el título desaparezca.';

/** Replied by hand: closed as replied. */
export const repliedReport = report(21, {
  ...keptReport,
  status: 'resolved',
  reply: { state: 'sent', at: '2026-10-12T17:02:00.000Z', by: owner },
});

/** A child's profile's report whose draft was rejected: the members get the reply. */
export const rejectedChildReport = report(19, {
  ...childReport,
  reply: { state: 'none', why: 'rejected' },
});

export const englishReply =
  'Thank you for telling us. Ama’s note was saved: it is in the notes list under 12 October. We are fixing the blank page.';

/** The model left this one to a person. */
export const declinedReport = report(22, {
  from: 'Kofi Mensah',
  locale: 'en',
  category: 'A question',
  receivedAt: '2026-10-12T18:05:00.000Z',
  text: 'Can I move my account to my other email address?',
  about: null,
  reply: { state: 'none', why: 'declined' },
});
