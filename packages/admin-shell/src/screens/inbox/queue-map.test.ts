// The inbox answers as the views show them: callers by name, a draft's input as fields (record IDs
// left out, text editable), the body sent after edits, replies and alerts.
import { describe, expect, it } from 'vitest';
import { AT, reportRow as answerRow, drafts, report, reportItem } from '../../test/queue.tsx';
import {
  alertRow,
  callerOf,
  draftFields,
  editedBody,
  flagDetail,
  type Lookup,
  replyOf,
  reportDetail,
  reportRow,
} from './queue-map.ts';

const l: Lookup = {
  operator: (id) => (id === 'op' ? 'Olivia Owner' : 'Someone else'),
  profile: () => null,
  account: () => null,
  member: () => null,
  word: (_kind, key) => key,
  someone: (kind) => `A ${kind}`,
};
const words = { keyGone: 'no longer listed', mcpClient: 'An MCP client' };

describe('callers', () => {
  it('names an agent by its purpose, a key by its name or as gone, an MCP client by its person', () => {
    expect(callerOf({ kind: 'agent', id: 'support.draft_reply' }, l, {}, words)).toEqual({
      via: 'agent',
      name: 'support.draft_reply',
    });
    const key = { kind: 'client' as const, id: 'op', via: 'api-key' as const, credentialId: 'k' };
    expect(callerOf(key, l, { k: 'Nightly' }, words).name).toBe('Nightly');
    expect(callerOf(key, l, {}, words).name).toBe('no longer listed');
    expect(callerOf({ ...key, via: 'mcp' }, l, {}, words)).toEqual({
      via: 'mcp',
      name: 'An MCP client',
      for: 'Olivia Owner',
    });
  });
});

describe('a draft’s input', () => {
  it('leaves record IDs out and makes text editable, long text in a text area', () => {
    const long = 'x'.repeat(81);
    const fields = draftFields(
      {
        ...drafts.reply,
        input: {
          params: drafts.reply.input.params,
          query: { page: 2 },
          body: { text: long, n: 1 },
        },
      },
      l,
    );
    expect(fields).toEqual([
      { key: 'query.page', label: 'page', value: '2' },
      { key: 'body.text', label: 'text', value: long, editable: true, long: true },
      { key: 'body.n', label: 'n', value: '1' },
    ]);
  });

  it('shows a body that isn’t an object as it is, and the edited body once it ran', () => {
    expect(
      draftFields({ ...drafts.reply, input: { params: {}, query: {}, body: [1] } }, l),
    ).toEqual([{ key: 'body', label: 'body', value: '[1]' }]);
    const ran = draftFields({ ...drafts.reply, edited: { text: 'Sent' } }, l);
    expect(ran.find((f) => f.key === 'body.text')?.value).toBe('Sent');
  });

  it('sends a body only when a text field changed', () => {
    expect(editedBody(drafts.reply, {})).toBeUndefined();
    expect(editedBody(drafts.reply, { 'body.text': drafts.reply.input.body.text })).toBeUndefined();
    expect(editedBody(drafts.reply, { 'body.text': 'New' })).toEqual({
      text: 'New',
      urgent: false,
    });
    expect(editedBody({ ...drafts.reply, input: { params: {}, query: {} } }, { body: 'x' })).toBe(
      undefined,
    );
  });
});

describe('reports and alerts', () => {
  it('says who replied, and who sent a report when no name may show', () => {
    const sent = {
      status: 'resolved' as const,
      resolution: 'replied',
      resolvedAt: AT,
      resolvedBy: 'op',
      drafting: false,
      noDraft: null,
    };
    expect(replyOf(sent, undefined, l)).toEqual({ state: 'sent', at: AT, by: 'Olivia Owner' });
    expect(reportRow(answerRow, undefined, l).from).toBe('A member');
    expect(reportRow({ ...answerRow, profileId: 'p', userId: null }, undefined, l).from).toBe(
      'A profile',
    );
  });

  it('says a reply is being drafted until its draft waits, and none when nothing drafts one', () => {
    const open = { ...answerRow, drafting: true };
    expect(replyOf(open, undefined, l)).toEqual({ state: 'drafting' });
    const waiting = { id: 'd', displayId: 'IN-DRF001' };
    expect(replyOf(open, waiting, l)).toEqual({
      state: 'drafted',
      draftId: 'd',
      displayId: 'IN-DRF001',
    });
    expect(replyOf(answerRow, undefined, l)).toEqual({ state: 'none', why: 'off' });
    expect(reportRow(open, undefined, l).reply).toEqual({ state: 'drafting' });
    const opened = { ...reportItem, detail: { category: 'problem', drafting: true }, report };
    expect(reportDetail(opened, undefined, l, null).reply).toEqual({ state: 'drafting' });
    expect(reportDetail({ ...opened, detail: {} }, undefined, l, null).reply).toEqual({
      state: 'none',
      why: 'off',
    });
    expect(reportDetail(opened, undefined, l, null).byProfile).toBe(false);
    // Why no draft waits, as the server says it; a word it doesn't know reads as off.
    expect(replyOf({ ...answerRow, noDraft: 'kept' }, undefined, l)).toEqual({
      state: 'none',
      why: 'kept',
    });
    const rejected = { ...opened, detail: { noDraft: 'rejected' } };
    expect(reportDetail(rejected, undefined, l, null).reply).toEqual({
      state: 'none',
      why: 'rejected',
    });
    const odd = { ...opened, detail: { noDraft: 'later' } };
    expect(reportDetail(odd, undefined, l, null).reply).toEqual({ state: 'none', why: 'off' });
    const fromProfile = { ...opened, report: { ...report, userId: null, profileId: 'p' } };
    expect(reportDetail(fromProfile, undefined, l, null).byProfile).toBe(true);
  });

  it('shows another kind of alert by its subject, and who closed it', () => {
    const row = {
      id: 'a',
      displayId: 'IN-ALR009',
      kind: 'alert',
      subject: 'Mail is slow',
      priority: 'normal' as const,
      status: 'resolved' as const,
      assigneeId: null,
      ref: 'mail:queue',
      accountId: null,
      profileId: null,
      createdAt: AT,
      resolvedAt: AT,
      resolvedBy: 'op',
      resolution: 'done',
    };
    const said = alertRow(row, l, () => ({ title: 'cap', detail: 'cap' }));
    expect(said).toMatchObject({ title: 'Mail is slow', detail: '', closedBy: 'Olivia Owner' });
  });
});

describe('a flag’s page', () => {
  const flag = (detail: Record<string, unknown>) =>
    flagDetail(
      {
        id: 'f',
        displayId: 'IN-FLG001',
        kind: 'flag',
        subject: 'Safety flag',
        priority: 'urgent',
        severity: 'high',
        status: 'open',
        assigneeId: null,
        ref: 'note:n1',
        accountId: null,
        profileId: null,
        createdAt: AT,
        resolvedAt: null,
        resolvedBy: null,
        resolution: null,
        detail,
      } as unknown as Parameters<typeof flagDetail>[0],
      l,
    );

  it('names who was paged and when, from what paging wrote', () => {
    expect(flag({ type: 'words', paged: { at: AT, to: ['op', 'other'] } }).paged).toEqual({
      at: AT,
      to: ['Olivia Owner', 'Someone else'],
    });
  });

  it('says nothing about pages when none went', () => {
    expect(flag({ type: 'words' }).paged).toBeNull();
    expect(flag({ type: 'words', paged: { at: 3 } }).paged).toBeNull();
  });
});
