import { LegalContent, type LegalText } from '@buffcore/contracts/consent';
import { fallbackChain } from '@buffcore/i18n';
import { type Ctx, notFound } from '@buffcore/server';
import { findItem, findItems, findVersion } from '../content/index.ts';
import { must } from '../shared/must.ts';

/**
 * Legal texts (consent wording, privacy notices, terms) are `content` items of the `legal` kind,
 * one item per language, published through sets like any content. Only people translate them.
 */
export const LEGAL_KIND = 'legal';

export const legalKind = {
  schema: LegalContent,
  description:
    'A legal text (consent wording, a privacy notice, terms): a title and plain-text body, one item per language. Translated by qualified people only; consent records point at the exact version read.',
  humanTranslationOnly: true,
} as const;

/**
 * A legal text's live version in `locale`, or the nearest language that has one (`es-US`, `es`,
 * then the product's first language), else any; with every language that has one.
 */
export async function readLegal(ctx: Ctx, key: string, locale: string): Promise<LegalText> {
  const items = await findItems(
    ctx.em,
    { kind: LEGAL_KIND, key, liveVersionId: { $ne: null } },
    { orderBy: { locale: 'asc' } },
  );
  const chain = fallbackChain(locale, ctx.app.product.locales[0] ?? 'en');
  const item = chain.map((l) => items.find((i) => i.locale === l)).find(Boolean) ?? items[0];
  if (!item?.liveVersionId) throw notFound();
  const version = await must(findVersion(ctx.em, { id: item.liveVersionId }), 'A live version');
  const { title, body } = version.content as LegalContent;
  const locales = items.map((i) => i.locale);
  return { key, locale: item.locale, versionNo: version.versionNo, title, body, locales };
}

/** The live version of a legal text in exactly this language, or null when it has none. */
export async function liveVersion(ctx: Ctx, key: string, locale: string) {
  const item = await findItem(ctx.em, { kind: LEGAL_KIND, key, locale });
  if (!item?.liveVersionId) return null;
  return must(findVersion(ctx.em, { id: item.liveVersionId }), 'A live version');
}
