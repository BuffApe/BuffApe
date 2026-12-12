import { z } from 'zod';
import { cursorQuery, ok, page, zId, zLocale } from '../common.ts';
import { route } from '../route.ts';
import {
  CONTENT_SET_STATES,
  Content,
  ContentDraftRow,
  ContentItemDetail,
  ContentItemRow,
  ContentRead,
  ContentSet,
  ContentSetDetail,
  ContentSetRow,
  ContentVersion,
  PREVIEW_HEADER,
  PreviewToken,
  zKey,
  zKind,
} from './content-schemas.ts';

export {
  CONTENT_SET_STATES,
  CONTENT_VERSION_STATES,
  ContentCheckResults,
  ContentDraftRow,
  ContentItem,
  ContentItemDetail,
  ContentItemRow,
  ContentQa,
  ContentQaReason,
  ContentRead,
  ContentSet,
  ContentSetDetail,
  ContentSetRow,
  type ContentSetState,
  ContentVersion,
  ContentVersionRow,
  type ContentVersionState,
  PREVIEW_FRAME_PREFIX,
  PREVIEW_HEADER,
  PreviewToken,
  zKey,
} from './content-schemas.ts';

const itemParams = z.object({ itemId: zId });
const setParams = z.object({ setId: zId });
const roles = ['owner'] as const;

export const listContentItems = route({
  method: 'GET',
  path: '/v1/admin/content/items',
  query: cursorQuery.extend({
    cursor: zId.optional(),
    kind: zKind.optional(),
    locale: zLocale.optional(),
    key: zKey.optional(),
    q: z.string().trim().min(1).max(100).optional(),
  }),
  response: page(ContentItemRow),
  roles,
  name: 'list_items',
  description:
    'Content items, newest first. Filter by kind, language and key (kind and key give an item in every language); q finds keys. `outdated` marks a language variant whose source has published a newer version.',
  closedBecause: "An operator's console action",
});

export const listContentDrafts = route({
  method: 'GET',
  path: '/v1/admin/content/drafts',
  query: cursorQuery.extend({
    cursor: zId.optional(),
    kind: zKind.optional(),
    locale: zLocale.optional(),
  }),
  response: page(ContentDraftRow),
  roles,
  name: 'list_drafts',
  description:
    'Drafts that are in no set yet, newest first: the ones a set can take. Filter by kind and language.',
  closedBecause: "An operator's console action",
});

export const getContentItem = route({
  method: 'GET',
  path: '/v1/admin/content/items/:itemId',
  params: itemParams,
  response: ContentItemDetail,
  roles,
  name: 'get_item',
  description: 'One content item with its versions, newest first (without their content).',
  closedBecause: "An operator's console action",
});

export const getContentVersion = route({
  method: 'GET',
  path: '/v1/admin/content/items/:itemId/versions/:versionId',
  params: z.object({ itemId: zId, versionId: zId }),
  response: ContentVersion,
  roles,
  name: 'get_version',
  description: 'One version of a content item, with its content.',
  closedBecause: "An operator's console action",
});

export const createContentItem = route({
  method: 'POST',
  path: '/v1/admin/content/items',
  body: z.object({ kind: zKind, key: zKey, locale: zLocale, content: Content }),
  response: ContentItemDetail,
  roles,
  name: 'create_item',
  action: { risk: 'low' },
  description:
    "Create a content item with its first draft. The kind must be one a module declares, and the content must fit the kind's schema. Nothing is published until its set is.",
  closedBecause: "An operator's console action",
});

export const saveContentDraft = route({
  method: 'PUT',
  path: '/v1/admin/content/items/:itemId/draft',
  params: itemParams,
  body: z.object({ content: Content }),
  response: ContentVersion,
  roles,
  name: 'save_draft',
  action: { risk: 'low' },
  description:
    "Write the item's one draft: replace it, or start a new one when the item has none. The content must fit the kind's schema. Refused while the draft's set is in review.",
  closedBecause: "An operator's console action",
});

export const addContentVariant = route({
  method: 'POST',
  path: '/v1/admin/content/items/:itemId/variants',
  params: itemParams,
  body: z.object({ locale: zLocale }),
  response: ContentItemDetail,
  roles,
  name: 'add_variant',
  action: { risk: 'low' },
  description:
    "Start a language variant of a published item: an item for the same kind and key in this language, whose first draft copies the item's live content. Translate the draft, then publish it in a set.",
  closedBecause: "An operator's console action",
});

export const listContentSets = route({
  method: 'GET',
  path: '/v1/admin/content/sets',
  query: cursorQuery.extend({
    cursor: zId.optional(),
    kind: zKind.optional(),
    state: z.enum(CONTENT_SET_STATES).optional(),
    itemId: zId.optional(),
  }),
  response: page(ContentSetRow),
  roles,
  name: 'list_sets',
  mcp: true,
  description:
    "Content sets, newest first, each with how many versions it holds. Filter by kind and state (`in_review` for the sets waiting for a person's approval); itemId gives the sets that hold one of that item's versions.",
});

export const createContentSet = route({
  method: 'POST',
  path: '/v1/admin/content/sets',
  body: z.object({
    kind: zKind,
    title: z.string().trim().min(1).max(120),
    locale: zLocale.optional(),
  }),
  response: ContentSet,
  roles,
  name: 'create_set',
  action: { risk: 'low' },
  description:
    'Start a set: a group of drafts reviewed and published together. Give a locale for a translation set.',
  closedBecause: "An operator's console action",
});

export const getContentSet = route({
  method: 'GET',
  path: '/v1/admin/content/sets/:setId',
  params: setParams,
  response: ContentSetDetail,
  roles,
  name: 'get_set',
  description: 'One content set with its versions and the items they belong to.',
  closedBecause: "An operator's console action",
});

export const addToContentSet = route({
  method: 'POST',
  path: '/v1/admin/content/sets/:setId/versions',
  params: setParams,
  body: z.object({ versionId: zId }),
  response: ok,
  roles,
  name: 'add_to_set',
  action: { risk: 'low' },
  description: 'Add a draft to a set that is being drafted. A draft belongs to one set at a time.',
  closedBecause: "An operator's console action",
});

export const removeFromContentSet = route({
  method: 'DELETE',
  path: '/v1/admin/content/sets/:setId/versions/:versionId',
  params: z.object({ setId: zId, versionId: zId }),
  response: ok,
  roles,
  name: 'remove_from_set',
  action: { risk: 'low' },
  description:
    'Take a draft out of a set that is being drafted or reviewed. The draft stays on its item.',
  closedBecause: "An operator's console action",
});

export const submitContentSet = route({
  method: 'POST',
  path: '/v1/admin/content/sets/:setId/submit',
  params: setParams,
  response: ContentSet,
  roles,
  name: 'submit_set',
  action: { risk: 'low' },
  description:
    'Send a set for review: its drafts stop changing and a review item opens in the inbox.',
  closedBecause: "An operator's console action",
});

export const sendBackContentSet = route({
  method: 'POST',
  path: '/v1/admin/content/sets/:setId/send-back',
  params: setParams,
  body: z.object({ note: z.string().trim().min(1).max(2000) }),
  response: ContentSet,
  roles,
  name: 'send_back_set',
  action: { risk: 'low' },
  description:
    'Return a set in review to drafting, with a note saying what to change. Its review item closes.',
  closedBecause: "An operator's console action",
});

export const publishContentSet = route({
  method: 'POST',
  path: '/v1/admin/content/sets/:setId/publish',
  params: setParams,
  response: ContentSet,
  roles,
  name: 'publish_set',
  action: { risk: 'high', alwaysHuman: true },
  description:
    "Approve a set in review and publish it: every draft in it goes live together and each item's live version becomes previous. Rolling the set back undoes it.",
  closedBecause: "An operator's console action",
});

export const rollBackContentSet = route({
  method: 'POST',
  path: '/v1/admin/content/sets/:setId/roll-back',
  params: setParams,
  response: ContentSet,
  roles,
  name: 'roll_back_set',
  action: { risk: 'high', alwaysHuman: true },
  description:
    'Put back the versions that were live before this set was published. Only while its versions are still the live ones.',
  closedBecause: "An operator's console action",
});

export const readContent = route({
  method: 'GET',
  path: '/v1/content/:kind/:key',
  person: true,
  params: z.object({ kind: zKind, key: zKey }),
  response: ContentRead,
  actors: ['device', 'profile'],
  name: 'get_published_item',
  description:
    "Published content in the reader's language, or the nearest one (es-US, then es, then en); `locale` says which and `versionNo` which version. A preview of a set reads that set's drafts. For anyone signed in, and for a device in profile mode (a profile reads in its own language), which never reads drafts.",
  closedBecause: "A person's app session",
});

export const createPreviewToken = route({
  method: 'POST',
  path: '/v1/admin/preview-tokens',
  body: z.object({ setId: zId.optional(), profileId: zId.optional() }),
  response: PreviewToken,
  roles,
  name: 'create_preview_token',
  action: { risk: 'low' },
  noReplay: true,
  description: `A token for the embedded app, valid for 15 minutes. Sent in the ${PREVIEW_HEADER} header (never in a URL), it acts as you without your accounts, and only reads, but for the writes a route allows a preview (such as starting a live session for the test profile). With setId, content shows that set's drafts; profileId names a test profile.`,
  closedBecause: "An operator's console action",
});

export * from './content-base.ts';
export * from './translations.ts';
