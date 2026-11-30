import { AppError } from '@buffcore/server';

/** The generation module's refusals. Each message key is in `locales/`. */

/** A run was asked for a content kind the product's `generationModule({ kinds })` doesn't name. */
export const kindNotGenerated = new AppError({
  code: 'kind_not_generated',
  status: 400,
  messageKey: 'generation.errors.kindNotGenerated',
});

/** Cancel on a run that has already ended. */
export const runEnded = new AppError({
  code: 'run_ended',
  status: 409,
  messageKey: 'generation.errors.runEnded',
});

/** Sending back a version no generation run wrote: there is no run input to regenerate it from. */
export const notGenerated = new AppError({
  code: 'not_generated',
  status: 409,
  messageKey: 'generation.errors.notGenerated',
});

/** AI translation of a kind only people translate (`humanTranslationOnly`, e.g. `legal`). */
export const humanTranslationOnly = new AppError({
  code: 'human_translation_only',
  status: 409,
  messageKey: 'generation.errors.humanTranslationOnly',
});

/**
 * A translation of a set whose live items aren't all one kind and one language, or into its own
 * language or one the product doesn't offer.
 */
export const setNotTranslatable = new AppError({
  code: 'set_not_translatable',
  status: 409,
  messageKey: 'generation.errors.setNotTranslatable',
});
