import { uuidv7 } from '@buffcore/db';
import type { App } from '@buffcore/server';
import { logCall } from '../../ai/call.ts';
import { aiConfig } from '../../ai/config.ts';
import { AuditLog } from '../../audit/entities.ts';
import { ContentItem, ContentSet, ContentVersion } from '../../content/entities.ts';
import { ErrorEvent, ErrorGroup } from '../../errors/entities.ts';
import { Event } from '../../events/entities.ts';
import { GenerationRun } from '../../generation/entities.ts';
import { InboxItem } from '../../inbox/entities.ts';
import { RtSession, SessionLog } from '../../realtime/entities.ts';
import type { Em, Family, Row } from './family.ts';

/** What the made-up family did, in each module's tables but identity's and profiles'. */
export function seedActivity(em: Em, f: Family, row: Row) {
  for (const seed of [seedEvents, seedAudit, seedErrors, seedSessions, seedInbox, seedContent])
    seed(em, f, row);
}

const LIMITS = { maxOutputTokens: 100, timeoutMs: 4000 };
const SPEC = {
  runtime: 'direct' as const,
  provider: 'anthropic' as const,
  model: 'claude-haiku-5-5',
  instructions: 'v1',
  limits: LIMITS,
};

function seedEvents(em: Em, f: Family, row: Row) {
  const now = new Date();
  const app = {
    surface: 'app',
    appVersion: '1.0.0',
    platform: 'web',
    locale: 'es',
    receivedAt: now,
    at: now,
  };
  const event = (name: string, data: Record<string, unknown>) =>
    em.create(Event, {
      id: row('events', name),
      name: 'lesson_finished',
      ...app,
      props: {},
      ...data,
    } as never);
  event('child', {
    actorKind: 'profile',
    actorId: f.childId,
    accountId: f.accountId,
    subjectType: 'profile',
    subjectId: f.childId,
    sessionId: f.sessionId,
    props: { lesson: f.lessonId, buddy: f.childId, deviceId: f.deviceId },
  });
  event('about child', {
    actorKind: 'member',
    actorId: f.memberId,
    accountId: f.accountId,
    subjectType: 'profile',
    subjectId: f.childId,
  });
  event('member', { actorKind: 'member', actorId: f.memberId, accountId: f.accountId });
  event('sibling', {
    actorKind: 'profile',
    actorId: f.siblingId,
    subjectType: 'profile',
    subjectId: f.siblingId,
  });
  event('staff', { actorKind: 'operator', actorId: f.staffId, accountId: f.accountId });
}

function seedAudit(em: Em, f: Family, row: Row) {
  const operator = uuidv7();
  em.create(AuditLog, {
    id: row('audit_log', 'opened child'),
    actorKind: 'operator',
    actorId: operator,
    action: 'profiles.get_profile',
    objectType: 'profile',
    objectId: f.childId,
    result: 'ok',
    detail: { accountId: f.accountId, profileId: f.childId },
  });
  em.create(AuditLog, {
    id: row('audit_log', 'member'),
    actorKind: 'member',
    actorId: f.memberId,
    action: 'devices.create_device',
    objectType: 'device',
    objectId: f.deviceId,
    result: 'ok',
  });
}

function seedErrors(em: Em, f: Family, row: Row) {
  const now = new Date();
  const group = row('error_groups', 'group');
  em.create(ErrorGroup, {
    id: group,
    fingerprint: `fp-${group}`,
    title: 'TypeError: lookup failed',
    source: 'api',
    count: 2,
    firstSeenAt: now,
    lastSeenAt: now,
  });
  for (const [name, actorId] of [
    ['member', f.memberId],
    ['child', f.childId],
  ] as const) {
    em.create(ErrorEvent, {
      id: row('error_events', name),
      groupId: group,
      at: now,
      source: 'api',
      actorId,
      message: 'lookup failed',
      tags: { accountId: f.accountId, route: 'GET /v1/lessons' },
    });
  }
}

/** A new id that sorts after `after`, even when both are made in the same millisecond. */
function idAfter(after: string): string {
  for (;;) {
    const id = uuidv7();
    if (id > after) return id;
  }
}

function seedSessions(em: Em, f: Family, row: Row) {
  const now = new Date();
  em.create(RtSession, {
    id: row('rt_sessions', 'child', f.sessionId),
    userId: f.memberId,
    profileId: f.childId,
  });
  // The export lists the log by session id (realtime/privacy.ts): the child's session comes first.
  em.create(RtSession, {
    id: row('rt_sessions', 'sibling', idAfter(f.sessionId)),
    userId: f.siblingId,
    profileId: f.siblingId,
  });
  for (const [name, sessionId, seq] of [
    ['child 1', f.sessionId, 1],
    ['child 2', f.sessionId, 2],
    ['sibling 1', f.rows.rt_sessions?.sibling as string, 1],
  ] as const) {
    em.create(SessionLog, {
      id: row('session_log', name),
      sessionId,
      seq,
      sender: 'client',
      at: now,
      payload: { t: 'answer', text: 'seven' },
    });
  }
}

function seedInbox(em: Em, f: Family, row: Row) {
  const item = (name: string, data: Record<string, unknown>) =>
    em.create(InboxItem, {
      id: row('inbox_items', name),
      displayId: `IN-${uuidv7()}`,
      kind: 'set_review',
      subject: `About ${name}`,
      ref: `test:${uuidv7()}`,
      detail: {},
      ...data,
    } as never);
  item('account', { accountId: f.accountId });
  item('child', { accountId: f.accountId, profileId: f.childId });
  item('resolved by member', { status: 'resolved', resolvedBy: f.memberId });
}

function seedContent(em: Em, f: Family, row: Row) {
  const contentItem = uuidv7();
  em.create(ContentItem, { id: contentItem, kind: 'tip', key: `tip-${contentItem}`, locale: 'en' });
  const set = row('content_sets', 'member');
  em.create(ContentSet, {
    id: set,
    displayId: `CS-${set}`,
    kind: 'tips',
    title: 'Tips',
    createdBy: f.memberId,
    approvedBy: f.staffId,
  });
  em.create(ContentVersion, {
    id: row('content_versions', 'member'),
    itemId: contentItem,
    versionNo: 1,
    content: { text: 'Count on.' },
    setId: set,
    createdBy: f.memberId,
    updatedBy: f.memberId,
  });
  // Started by staff, last saved by the member: only `updated_by` names them.
  em.create(ContentVersion, {
    id: row('content_versions', 'saved by member'),
    itemId: contentItem,
    versionNo: 2,
    content: { text: 'Saved on.' },
    createdBy: f.staffId,
    updatedBy: f.memberId,
  });
  em.create(GenerationRun, {
    id: row('generation_runs', 'member'),
    displayId: `GR-${set}`,
    kind: 'tip',
    purpose: 'demo.tip',
    setId: set,
    input: { grade: 4 },
    startedBy: f.memberId,
  });
}

/** AI calls through `logCall`, so a person's reference is the one the ai module writes. */
export async function seedCalls(app: App, f: Family, row: Row) {
  const ctx = app.ctx();
  const call = (personId: string | undefined, refs: Record<string, string>) =>
    logCall(ctx, aiConfig(app), {
      purpose: 'demo.coach',
      version: 1,
      spec: SPEC,
      status: 'error',
      fallbackUsed: false,
      locale: 'es',
      input: { said: 'seven' },
      output: { line: 'Try counting on.' },
      steps: [{ text: 'Try counting on.', toolCalls: [] }],
      usage: { inputTokens: 10, outputTokens: 5 },
      reportedCostMicroUsd: 120,
      started: Date.now(),
      personId,
      refs,
      error: 'a made-up failure',
    });
  row('ai_calls', 'child', await call(f.childId, { session: f.sessionId }));
  row('ai_calls', 'refs child', await call(undefined, { profile: f.childId }));
  row('ai_calls', 'sibling', await call(f.siblingId, {}));
  row('ai_calls', 'member', await call(f.memberId, {}));
}
