// `llms.txt` and `llms-full.txt` (CT25): every live doc a reader of one language sees, as the
// sidebar shows them (`liveDocs`: their language's, and the default one's they lack), in the menu's
// order: tab by tab, each tab's loose docs first, then its groups, each doc in its place.
//
// - `llms.txt` is the site's name, a line saying what it is, then a `##` heading per tab and a `###`
//   per group, each doc as `- [title](absolute .md URL): summary`.
// - `llms-full.txt` is the same heading, then each doc's whole Markdown in that order, separated by
//   `---` and led by its `.md` URL, at most `MAX_FULL_BYTES`: past it, the docs left out are named
//   by count and `llms.txt` lists them.
import type { SavedBlock } from '@buffcore/contracts/content';
import type { MenuLink } from '@buffcore/publish';
import { absolute, localePath } from '@buffcore/publish';
import type { Ctx } from '@buffcore/server';
import { liveDocs } from '../nav/source.ts';
import { docsMenu, type NavDoc } from '../nav/tree.ts';
import { plain, plainLine } from './markdown.ts';
import { type LiveRow, liveContent, markdownOf } from './read.ts';

/** The most `llms-full.txt` holds, in bytes of UTF-8. */
export const MAX_FULL_BYTES = 5_000_000;

/** A tab of the docs as `llms.txt` lists it: its loose docs, then its groups. */
interface Section {
  label: string;
  loose: NavDoc[];
  groups: { label: string; docs: NavDoc[] }[];
}

/** The docs of `locale` by tab and group, in the menu's order. */
async function sections(ctx: Ctx, locale: string): Promise<Section[]> {
  const docs = await liveDocs(ctx, locale);
  const href = (doc: NavDoc) => localePath(ctx.app, locale, doc.path);
  const byHref = new Map(docs.map((d) => [href(d), d]));
  const homeLabel = ctx.app.i18n.forLocale(locale)('docs.nav.home');
  // Every link the menu makes for a doc is that doc's path; a tab and a group hold children.
  const docOf = (l: MenuLink) => byHref.get(l.href as string) as NavDoc;
  return docsMenu(docs, { locale, href, homeLabel }).map((tab) => {
    const items = tab.children as MenuLink[];
    return {
      label: tab.label,
      loose: items.filter((l) => !l.children).map(docOf),
      groups: items
        .filter((l) => l.children)
        .map((l) => ({ label: l.label, docs: (l.children as MenuLink[]).map(docOf) })),
    };
  });
}

const inOrder = (all: Section[]) =>
  all.flatMap((s) => [...s.loose, ...s.groups.flatMap((g) => g.docs)]);

/** A doc's `.md` page as an absolute URL: `/docs` is `/docs.md`. */
export const markdownUrl = (ctx: Ctx, locale: string, path: string) =>
  absolute(ctx.app, `${localePath(ctx.app, locale, path)}.md`);

/** The heading both files start with: the site's name and what the file is. */
function heading(ctx: Ctx, locale: string, about: string): string {
  const t = ctx.app.i18n.forLocale(locale);
  return `# ${plain(ctx.app.name)}\n\n> ${plainLine(t(about, { name: ctx.app.name }))}\n`;
}

/** `llms.txt` in `locale`. */
export async function llmsText(ctx: Ctx, locale: string): Promise<string> {
  const all = await sections(ctx, locale);
  const content = await liveContent(
    ctx,
    inOrder(all).map((d) => d.id),
  );
  const line = (doc: NavDoc) => {
    const summary = content.get(doc.id)?.summary?.trim();
    const link = `- [${plain(doc.title)}](${markdownUrl(ctx, locale, doc.path)})`;
    return summary ? `${link}: ${plain(summary)}` : link;
  };
  const out = [heading(ctx, locale, 'docs.llms.about').trimEnd()];
  for (const section of all) {
    const groups = section.groups.flatMap((g) => [
      `### ${plain(g.label)}`,
      g.docs.map(line).join('\n'),
    ]);
    // A tab with only groups has no loose list: the empty part is dropped.
    const loose = section.loose.map(line).join('\n');
    out.push([`## ${plain(section.label)}`, loose, ...groups].filter(Boolean).join('\n\n'));
  }
  return `${out.join('\n\n')}\n`;
}

/** `llms-full.txt` in `locale`: every live doc's Markdown, in order, up to `MAX_FULL_BYTES`. */
export async function llmsFull(ctx: Ctx, locale: string, max = MAX_FULL_BYTES): Promise<string> {
  const listed = inOrder(await sections(ctx, locale));
  const content = await liveContent(
    ctx,
    listed.map((d) => d.id),
    true,
  );
  // A doc taken down between the two reads is left out.
  const docs = listed.filter((d) => content.has(d.id));
  const t = ctx.app.i18n.forLocale(locale);
  let out = heading(ctx, locale, 'docs.llms.aboutFull');
  let size = Buffer.byteLength(out);
  for (const [i, doc] of docs.entries()) {
    const row = content.get(doc.id) as LiveRow;
    const markdown = markdownOf(ctx.app, row.locale, {
      title: doc.title,
      summary: row.summary,
      body: row.body as SavedBlock[],
    });
    const part = `\n---\n\n${markdownUrl(ctx, locale, doc.path)}\n\n${markdown}`;
    const bytes = Buffer.byteLength(part);
    if (size + bytes > max) {
      const left = docs.length - i;
      return `${out}\n---\n\n${plainLine(t('docs.llms.cut', { count: left }))}\n`;
    }
    out += part;
    size += bytes;
  }
  return out;
}
