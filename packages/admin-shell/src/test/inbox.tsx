// Test data for the Inbox screens: review items, a set with two versions, and what each holds.
import type { ContentSetDetail } from '@buffcore/contracts/content';
import type { InboxItem, InboxRow } from '@buffcore/contracts/inbox';
import type { Handlers } from './helpers.tsx';
import { owner } from './helpers.tsx';

const uuid = (n: number) => `01928c6e-0000-7000-8000-${String(n).padStart(12, '0')}`;

export const ME = owner.user.id;
export const MAX = uuid(2);

export const SET_ID = uuid(100);
const WELCOME_ITEM = uuid(201);
const DAILY_ITEM = uuid(202);
/** The live version of "welcome" today, then the draft that replaces it, then a first draft. */
export const LIVE = uuid(300);
export const DRAFT = uuid(301);
export const FIRST = uuid(302);

export const reviewItem: InboxItem = {
  id: uuid(10),
  displayId: 'IN-REV01',
  kind: 'set_review',
  subject: 'Flow tips',
  priority: 'normal',
  status: 'open',
  assigneeId: null,
  ref: `content_set:${SET_ID}`,
  accountId: null,
  profileId: null,
  createdAt: '2026-10-05T09:00:00.000Z',
  resolvedAt: null,
  resolvedBy: null,
  resolution: null,
  detail: { setId: SET_ID, displayId: 'CS-0001', versions: 2 },
};

/** An item of a kind the shell has no special screen for. */
export const alertItem: InboxItem = {
  ...reviewItem,
  id: uuid(11),
  displayId: 'IN-ALR01',
  kind: 'alert',
  subject: 'Mail queue is slow',
  priority: 'high',
  assigneeId: MAX,
  ref: 'alert:mail',
  createdAt: '2026-10-06T10:30:00.000Z',
  detail: { queue: 'mail', waiting: 42 },
};

export const resolvedItem: InboxItem = {
  ...reviewItem,
  id: uuid(12),
  displayId: 'IN-REV00',
  subject: 'Older tips',
  status: 'resolved',
  resolvedAt: '2026-10-04T12:00:00.000Z',
  resolvedBy: ME,
  resolution: 'published',
  createdAt: '2026-10-03T08:00:00.000Z',
};

export const row = ({ detail: _detail, ...rest }: InboxItem): InboxRow => rest;

const versionBase = {
  setId: SET_ID,
  sourceVersionId: null,
  createdBy: ME,
  createdAt: '2026-10-05T08:00:00.000Z',
  publishedAt: null,
  checks: {},
  runId: null,
  qa: null,
} as const;

export const set: ContentSetDetail = {
  id: SET_ID,
  displayId: 'CS-0001',
  kind: 'tip',
  title: 'Flow tips',
  locale: null,
  state: 'in_review',
  note: null,
  approvedBy: null,
  approvedAt: null,
  publishedAt: null,
  createdBy: ME,
  createdAt: '2026-10-05T08:00:00.000Z',
  versions: [
    {
      ...versionBase,
      id: DRAFT,
      itemId: WELCOME_ITEM,
      versionNo: 3,
      state: 'draft',
      editedByHand: true,
      kind: 'tip',
      key: 'welcome',
      locale: 'en',
      liveVersionId: LIVE,
    },
    {
      ...versionBase,
      id: FIRST,
      itemId: DAILY_ITEM,
      versionNo: 1,
      state: 'draft',
      editedByHand: false,
      kind: 'tip',
      key: 'daily',
      locale: 'es',
      liveVersionId: null,
    },
  ],
};

/** The set once published: its versions are the live ones. */
export const publishedSet: ContentSetDetail = {
  ...set,
  state: 'published',
  approvedBy: ME,
  approvedAt: '2026-10-07T09:00:00.000Z',
  publishedAt: '2026-10-07T09:00:00.000Z',
  versions: set.versions.map((v) => ({ ...v, state: 'published', liveVersionId: v.id })),
};

/** What each version holds, and its number. */
export const contents: Record<string, { itemId: string; versionNo: number; content: unknown }> = {
  [LIVE]: { itemId: WELCOME_ITEM, versionNo: 2, content: { text: 'Welcome to your flow' } },
  [DRAFT]: { itemId: WELCOME_ITEM, versionNo: 3, content: { text: 'Welcome back to your flow' } },
  [FIRST]: { itemId: DAILY_ITEM, versionNo: 1, content: { text: 'Un consejo para hoy' } },
};

/** The routes that read a set's versions and the one live for each item. */
export function versionHandlers(): Handlers {
  return Object.fromEntries(
    Object.entries(contents).map(([versionId, v]) => [
      `GET /v1/admin/content/items/${v.itemId}/versions/${versionId}`,
      () => ({
        body: {
          id: versionId,
          itemId: v.itemId,
          versionNo: v.versionNo,
          state: 'draft',
          setId: SET_ID,
          sourceVersionId: null,
          editedByHand: false,
          createdBy: ME,
          createdAt: '2026-10-05T08:00:00.000Z',
          publishedAt: null,
          content: v.content,
        },
      }),
    ]),
  );
}

export const operators = {
  'GET /v1/admin/operators': () => ({
    body: {
      availableRoles: ['owner'],
      items: [
        {
          userId: ME,
          name: owner.user.name,
          email: owner.user.email,
          roles: ['owner'],
          status: 'active',
          twoFactorEnabled: true,
          lastActiveAt: null,
        },
        {
          userId: MAX,
          name: 'Max Member',
          email: 'max@example.test',
          roles: ['owner'],
          status: 'active',
          twoFactorEnabled: true,
          lastActiveAt: null,
        },
      ],
    },
  }),
};

export const itemRoute = (item: InboxItem) => `GET /v1/admin/inbox/${item.id}`;
export const setRoute = `GET /v1/admin/content/sets/${SET_ID}`;
