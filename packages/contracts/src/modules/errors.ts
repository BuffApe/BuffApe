import { z } from 'zod';
import { cursorQuery, ok, page, zId } from '../common.ts';
import { route } from '../route.ts';

export const ERROR_SOURCES = [
  'api',
  'worker',
  'process',
  'admin',
  'web',
  'ios',
  'android',
] as const;
export const ERROR_STATUSES = ['open', 'resolved', 'ignored'] as const;

/** An uncaught error from the admin console or an app. The server scrubs it again before storing. */
export const reportError = route({
  method: 'POST',
  path: '/v1/errors',
  access: 'public',
  body: z.object({
    source: z.enum(['admin', 'web', 'ios', 'android']),
    type: z.string().max(100),
    message: z.string().max(1000),
    stack: z.string().max(16_000).optional(),
    release: z.string().max(64).optional(),
    where: z.string().max(200).optional(),
    tags: z
      .record(z.string().max(40), z.union([z.string().max(100), z.number(), z.boolean()]))
      .optional(),
  }),
  response: ok,
  name: 'report_error',
  description:
    'Report an uncaught client error with its source, type, message and optional stack or tags. The server scrubs sensitive details before storing it and returns confirmation.',
  closedBecause: 'Client telemetry ingestion',
});

export const ErrorGroupRow = z.object({
  id: zId,
  title: z.string(),
  source: z.enum(ERROR_SOURCES),
  where: z.string().nullable(),
  status: z.enum(ERROR_STATUSES),
  count: z.number(),
  people: z.number(),
  firstSeenAt: z.iso.datetime(),
  lastSeenAt: z.iso.datetime(),
  firstRelease: z.string().nullable(),
  lastRelease: z.string().nullable(),
});
export type ErrorGroupRow = z.infer<typeof ErrorGroupRow>;

export const listErrorGroups = route({
  method: 'GET',
  path: '/v1/admin/errors',
  query: cursorQuery.extend({ status: z.enum(ERROR_STATUSES).default('open') }),
  response: page(ErrorGroupRow),
  roles: ['owner'],
  name: 'list_groups',
  mcp: true,
  description:
    'Error groups, one per kind of error (scrubbed of personal details), the most recently seen first: each with its title, where it happened, how often and for how many people, and its first and last release. Open ones by default; filter by status.',
});

export const ErrorEventRow = z.object({
  id: zId,
  at: z.iso.datetime(),
  release: z.string().nullable(),
  source: z.enum(ERROR_SOURCES),
  where: z.string().nullable(),
  requestId: z.string().nullable(),
  actorId: z.string().nullable(),
  message: z.string(),
  stack: z.string().nullable(),
  tags: z.record(z.string(), z.unknown()),
});

export const getErrorGroup = route({
  method: 'GET',
  path: '/v1/admin/errors/:groupId',
  params: z.object({ groupId: zId }),
  response: z.object({ group: ErrorGroupRow, events: z.array(ErrorEventRow) }),
  roles: ['owner'],
  name: 'get_group',
  description: 'One error group with its latest occurrences (scrubbed stacks and request IDs).',
  closedBecause: "An operator's console action",
});

export const setErrorStatus = route({
  method: 'POST',
  path: '/v1/admin/errors/:groupId/status',
  params: z.object({ groupId: zId }),
  body: z.object({ status: z.enum(ERROR_STATUSES) }),
  response: ok,
  roles: ['owner'],
  name: 'set_status',
  action: { risk: 'low' },
  description: 'Resolve, ignore or reopen an error group.',
  closedBecause: "An operator's console action",
});
