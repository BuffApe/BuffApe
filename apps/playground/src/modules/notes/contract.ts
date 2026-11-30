import { cursorQuery, ok, page, route, wsMessage, zId } from '@buffcore/contracts';
import { LiveSessionStart } from '@buffcore/contracts/realtime';
import { z } from 'zod';

/** The playground's one product module: members keep short notes; AI suggests a title. */
export const Note = z.object({
  id: zId,
  title: z.string(),
  body: z.string(),
  /** An uploaded image (the `note_image` kind), read at `/v1/uploads/:uploadId/file`. */
  imageId: zId.nullable(),
  createdAt: z.iso.datetime(),
});
export type Note = z.infer<typeof Note>;

export const listNotes = route({
  method: 'GET',
  path: '/v1/notes',
  query: cursorQuery,
  response: page(Note),
  // A shared device acting as one of the account's profiles reads the account's notes too.
  actors: ['device', 'profile'],
  name: 'list_notes',
  description:
    "The account's notes, newest first: for its member, or a device acting as one of its profiles.",
  closedBecause: "A person's app session",
});

/**
 * How many notes the account has, never what they say: offered to machines, so a member's own AI
 * client or key (the user door) reads it in the account it acts in.
 */
export const countNotes = route({
  method: 'GET',
  path: '/v1/notes/count',
  response: z.object({ count: z.number().int() }),
  name: 'count_notes',
  mcp: true,
  description:
    "How many notes the caller's account has (a member's, or their own AI client's or key's), never their text.",
});

export const createNote = route({
  method: 'POST',
  path: '/v1/notes',
  body: z.object({ body: z.string().trim().min(1).max(2000), imageId: zId.optional() }),
  response: Note,
  actors: ['device', 'profile'],
  name: 'create_note',
  description:
    "Write a note, with an image uploaded first if wanted. A member's gets AI's title; one written as a profile is titled from its first words (no model sees a profile's words).",
  closedBecause: "A person's app session",
});

/**
 * Delete one of the account's notes. It acts on that note, a part of the account (W9), so it needs
 * the right there: the account's Owner holds it, or a person they give it to on that note.
 */
export const deleteNote = route({
  method: 'DELETE',
  path: '/v1/notes/:noteId',
  params: z.object({ noteId: zId }),
  response: ok,
  part: { type: 'note', param: 'noteId' },
  name: 'delete_note',
  action: { risk: 'low' },
  description: "Delete one of the account's notes, for whoever holds that right on it.",
  closedBecause: "A person's app session",
});

export const listAllNotes = route({
  method: 'GET',
  path: '/v1/admin/notes',
  query: cursorQuery.extend({ accountId: zId.optional() }),
  response: page(Note.extend({ accountId: zId })),
  roles: ['support'],
  name: 'list_all_notes',
  audit: 'sensitive-read',
  description:
    'Every account’s notes, or one account’s with accountId. Opening this list is an audited sensitive read.',
  closedBecause: "An operator's console action",
});

/**
 * The words that raise a safety flag (high) when a note holds them: the playground's way to try
 * Inbox › Safety and paging. Code matches them; no model reads a note for this.
 */
export const SAFETY_TEST_PHRASE = 'safety test phrase';

/** One note, for the operator who opens the flag it raised: an audited sensitive read. */
export const getNoteForOperator = route({
  method: 'GET',
  path: '/v1/admin/notes/:noteId',
  params: z.object({ noteId: zId }),
  response: Note.extend({ accountId: zId }),
  roles: ['support'],
  name: 'get_note',
  audit: 'sensitive-read',
  carries: ['content'],
  description: 'One note with its text, e.g. the one a safety flag points at. An audited read.',
  closedBecause: "An operator's console action",
});

/** Remove a note: offered to machines, so an MCP client's call waits in AI drafts. */
export const removeNote = route({
  method: 'DELETE',
  path: '/v1/admin/notes/:noteId',
  params: z.object({ noteId: zId }),
  response: ok,
  roles: ['support'],
  name: 'remove_note',
  action: { risk: 'high' },
  mcp: true,
  description:
    "Remove a note from its account, by its ID. It can't be undone. A machine's call waits in AI drafts for a person.",
});

/**
 * "Suggest a title" (REALTIME.md): a live session in which the member types a note and AI
 * suggests its title, streamed back over the socket.
 */
export const startTitles = route({
  method: 'POST',
  path: '/v1/notes/titles',
  response: LiveSessionStart,
  name: 'start_titles',
  description: 'Start a live session for suggesting titles; answers its id and socket ticket.',
  closedBecause: "The app's interactive live session",
});

/** Where the live session's socket opens (the playground's `defineRealtime`). */
export const TITLES_PATH = '/v1/live/ws';

/** The member's note: suggest a title for it. The one type a client sends. */
export const titleAsk = wsMessage('title.ask', { text: z.string().trim().min(1).max(2000) });

/** A piece of the suggested title as it streams. */
export const titlePiece = wsMessage('title.piece', { text: z.string() });

/** The whole title, and whether it is the plain fallback (AI switched off or failing). */
export const titleDone = wsMessage('title.done', { title: z.string(), fallback: z.boolean() });
