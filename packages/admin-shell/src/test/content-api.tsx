// A fake content API for the Content screens, over the data in `content.tsx`: what each version
// holds, the lists (filtered by the query the screen sent), and the writes, which change what
// later reads return. Also the options that name the `tip` kind.
import type {
  ContentItemDetail,
  ContentSetDetail,
  ContentVersion,
} from '@buffcore/contracts/content';
import {
  drafting,
  drafts,
  EN,
  ES,
  ES1,
  item,
  ME,
  OLD_SET,
  rows,
  SET_ID,
  setRows,
  V1,
  V2,
  V3,
  variant,
} from './content.tsx';
import type { Handlers } from './helpers.tsx';
import { operators } from './inbox.tsx';
import { page, query } from './people.tsx';

export const BASE = '/v1/admin/content';
export const REVIEW_ID = '01928c6e-0000-7000-8000-000000000990';

/** What each version holds. */
export const contents: Record<string, Record<string, unknown>> = {
  [V3]: { text: 'Welcome back! Write a note.' },
  [V2]: { text: 'Welcome to your notes.' },
  [V1]: { text: 'Hello.' },
  [ES1]: { text: 'Hola.' },
};

/** The console's options for these tests: the `tip` kind, named in English and Spanish. */
export const tipOptions = {
  contentKinds: { tip: { label: 'tips.kind' } },
  catalogs: [{ en: { 'tips.kind': 'Tip' }, es: { 'tips.kind': 'Consejo' } }],
};

/** The server's state: the two items, one set and what each version holds, as writes leave them. */
export function contentApi() {
  const state: {
    item: ContentItemDetail;
    set: ContentSetDetail;
    contents: Record<string, Record<string, unknown>>;
  } = { item, set: drafting, contents: { ...contents } };
  const detail = (id: string) => (id === EN ? state.item : variant);
  const versionOf = (itemId: string, id: string): ContentVersion => {
    const row = detail(itemId).versions.find((v) => v.id === id);
    if (!row) throw new Error(`no version ${id}`);
    return { ...row, content: state.contents[id] ?? {} };
  };
  const handlers: Handlers = {
    ...operators,
    [`GET ${BASE}/items`]: () => {
      const key = query('key');
      const kind = query('kind');
      return page(rows.filter((r) => (!key || r.key === key) && (!kind || r.kind === kind)));
    },
    [`GET ${BASE}/items/${EN}`]: () => ({ body: state.item }),
    [`GET ${BASE}/items/${ES}`]: () => ({ body: variant }),
    ...Object.fromEntries(
      [EN, ES].flatMap((itemId) =>
        detail(itemId).versions.map((v) => [
          `GET ${BASE}/items/${itemId}/versions/${v.id}`,
          () => ({ body: versionOf(itemId, v.id) }),
        ]),
      ),
    ),
    [`GET ${BASE}/sets`]: () =>
      page(
        query('itemId')
          ? [
              { ...setRows[0], versionCount: 2 },
              { ...setRows[0], id: OLD_SET, title: 'Tips · September', state: 'published' },
            ]
          : setRows.filter((s) => !query('state') || s.state === query('state')),
      ),
    [`GET ${BASE}/sets/${SET_ID}`]: () => ({ body: state.set }),
    [`GET ${BASE}/drafts`]: () =>
      page(drafts.filter((d) => !query('locale') || d.locale === query('locale'))),
    'GET /v1/admin/inbox': () =>
      page(
        query('ref') === `content_set:${SET_ID}`
          ? [{ id: REVIEW_ID, kind: 'set_review', ref: query('ref') }]
          : [],
      ),
  };
  return { state, handlers };
}

/** The draft as the server returns it after a save. */
export const savedVersion = (content: unknown) => ({
  ...item.versions.find((v) => v.id === V3),
  content,
  createdBy: ME,
});
