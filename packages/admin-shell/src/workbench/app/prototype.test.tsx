import type { Chat, StudioState } from '@buffcore/contracts/workbench';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { canApprove } from '../studio/loop/protoView.ts';
import type { SaveResult } from './actions.ts';
import { StudioRoot } from './mount.tsx';
import { commentMessage, openPrototype, protoSample, protoView } from './prototype.ts';
import { openPrototypeDetails } from './test/prototype-details.ts';
import { settle } from './test/settle.ts';

const at = '2026-11-03T12:34:00.000Z';
const commit = 'a'.repeat(40);
const version = (version: number) => ({
  version,
  commit,
  report: `report-${version}`,
  data: 'data',
  design: 'design',
  why: `Draft ${version}`,
  at,
});
const state: StudioState = {
  product: { name: 'Local product', branch: 'change/notes' },
  agents: { file: { default: 'claude', work: { design: 'codex' }, level: 'guide' }, found: [] },
  stack: { state: 'stopped', app: '', admin: '', api: '' },
  runs: {},
  seeds: [],
  chats: [],
  plan: {
    brief: null,
    milestones: [],
    journeys: [],
    brand: null,
    changes: [
      {
        id: 'C-012',
        title: 'Notes',
        milestone: 'First',
        type: 'feature',
        dependsOn: [],
        touches: ['notes', 'note-edit'],
        branch: 'change/notes',
        state: 'started',
      },
    ],
  },
  versions: [{ change: 'C-012', versions: [version(1), version(2), version(12)] }],
};
function fixture(initial = structuredClone(state), refused = false, saves: SaveResult[] = []) {
  const chats = new Map<string, Chat>();
  let compareReady = Promise.resolve();
  let loadCompare = () => {};
  const fetch = vi.fn(async (path: string, init?: RequestInit) => {
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    if (path === '/api/studio') return Response.json(initial);
    if (path === '/api/prototype/snapshot') {
      const source = { change: 'C-012', checkout: 'sample', commit, dirty: false };
      return Response.json({ status: 'passed', source, proof: source, recordable: true });
    }
    if (path === '/api/save') return Response.json(saves.shift() ?? { ok: true, files: [] });
    if (path === '/api/approve') {
      if (refused)
        return Response.json(
          { error: 'The snapshot fingerprint changed. Record a fresh version.' },
          { status: 409 },
        );
      const record = initial.versions?.find((record) => record.change === body.change);
      if (record)
        record.approved = {
          version: body.version,
          approval: {
            kind: 'prototype',
            signatures: [
              { by: 'person@example.test', at, commit, fingerprint: 'report:data:design' },
            ],
          },
        };
      return Response.json(record);
    }
    if (path === '/api/run') {
      if (body.id.startsWith('compare:')) {
        await compareReady;
        initial.runs[body.id] = {
          state: 'passed',
          output: JSON.stringify({
            ok: true,
            scenes: { added: ['note-share'], removed: [] },
            changes: [{ change: 'added', record: 'notes', field: 'shared' }],
            design: { before: 'old', after: 'new', changed: true },
          }),
        };
      }
      return Response.json({ ok: true }, { status: 202 });
    }
    if (path === '/api/chats') {
      const chat: Chat = {
        id: 'design-chat',
        ...body,
        title: body.page,
        agent: 'codex',
        state: 'idle',
        messages: [],
      };
      chats.set(chat.id, chat);
      initial.chats?.push(chat);
      return Response.json(chat, { status: 201 });
    }
    const chat = chats.get(path.split('/')[3] ?? '');
    if (chat && path.endsWith('/send')) {
      chat.messages.push({ from: 'you', text: body.text, at });
      return Response.json({ ok: true }, { status: 202 });
    }
    if (chat) return Response.json(chat);
    return Response.json({}, { status: 404 });
  });
  return {
    fetch,
    chats,
    data: initial,
    holdCompare: () => {
      compareReady = new Promise<void>((done) => {
        loadCompare = done;
      });
    },
    loadCompare: () => loadCompare(),
  };
}
async function mount(f = fixture()) {
  const rendered = render(
    <StudioRoot token="person-token" fetch={f.fetch as typeof globalThis.fetch} every={25} />,
  );
  await screen.findByText('Local product');
  fireEvent.click(screen.getByRole('button', { name: /Prototype/ }));
  await waitFor(() => {
    openPrototypeDetails();
    expect(screen.getByRole('button', { name: 'Record version' })).toHaveProperty(
      'disabled',
      false,
    );
  });
  return { ...f, ...rendered };
}

describe('the real prototype mapper', () => {
  it('uses the open branch and arbitrary BR27 version numbers without borrowing sample facts', () => {
    const original = structuredClone(state);
    expect(openPrototype(state)).toBe('C-012');
    expect(protoSample(state, 'C-012').proto.versions.map((v) => v.v)).toEqual(['v1', 'v2', 'v12']);
    expect(protoView(state, 'C-012', {})).toMatchObject({
      version: 'v12',
      approved: false,
      step: 0,
    });
    expect(protoView(state, 'C-012', { version: 1, step: 7, comment: true })).toMatchObject({
      version: 'v1',
      step: 7,
      comment: true,
    });
    expect(protoSample(state, 'C-012').proto.scenes.app).toBe('');
    expect(state).toEqual(original);
  });
  it('marks the newest saved version, the only one that can replace an approved earlier one', () => {
    const record = state.versions?.find((entry) => entry.change === 'C-012');
    const approved = structuredClone(state);
    const target = approved.versions?.find((entry) => entry.change === 'C-012');
    if (!record || !target) throw new Error('fixture');
    target.approved = {
      version: 1,
      approval: {
        kind: 'prototype',
        signatures: [
          {
            by: 'a@example.test',
            at: '2026-11-03T12:00:00.000Z',
            commit: 'a'.repeat(40),
            fingerprint: 'r:d:s',
          },
        ],
      },
    };
    expect(protoView(approved, 'C-012', {})).toMatchObject({
      version: 'v12',
      approved: false,
      approvedVersion: 'v1',
      newest: true,
      latest: 'v12',
    });
    expect(protoView(approved, 'C-012', { version: 2 })).toMatchObject({
      version: 'v2',
      approvedVersion: 'v1',
      newest: false,
      latest: 'v12',
    });
    expect(protoView(approved, 'C-012', { version: 1 })).toMatchObject({
      approved: true,
      newest: false,
    });
    expect(protoView(approved, 'C-012', {}).waiting).toBeUndefined();
    const rule = { kind: 'two' as const, of: ['a@example.test', 'b@example.test'] };
    const signature = { by: 'b@example.test', at, commit, fingerprint: 'report-12:data:design' };
    target.pending = {
      version: 12,
      approval: { kind: 'prototype', rule, signatures: [signature] },
    };
    expect(protoView(approved, 'C-012', {}).waiting).toEqual({ version: 'v12', count: 1 });
    // A round for a version that is no longer the newest is ignored.
    target.pending = { version: 2, approval: { kind: 'prototype', rule, signatures: [signature] } };
    expect(protoView(approved, 'C-012', {}).waiting).toBeUndefined();
    // Once the rule's window has closed the round cannot complete: no Approve for it.
    const window = { kind: 'majority' as const, of: rule.of, by: '2000-01-01' };
    target.pending = {
      version: 12,
      approval: { kind: 'prototype', rule: window, signatures: [signature] },
    };
    const closed = protoView(approved, 'C-012', {});
    expect(closed.waiting).toEqual({ version: 'v12', count: 2, closed: true });
    expect(canApprove(closed)).toBe(false);
    target.pending.approval.rule = { ...window, by: '2999-12-31' };
    expect(canApprove(protoView(approved, 'C-012', {}))).toBe(true);
  });
  it('quotes the screen key, exact canvas step and percentage box in one message', () => {
    const t = vi.fn((_key, values) => JSON.stringify(values));
    commentMessage(
      {
        screen: 'note-edit',
        step: 7,
        area: { x: 10, y: 20, w: 30, h: 40 },
        text: 'Move the save action',
      },
      t,
      'en',
    );
    expect(t).toHaveBeenCalledWith('studio.loop.proto.commentMessage', {
      screen: '"note-edit"',
      step: '7',
      area: 'x=10, y=20, w=30, h=40',
      text: 'Move the save action',
    });
  });
});

describe('versions, approval and comments in the served studio', () => {
  it('withholds pair selection when only two versions exist', async () => {
    const data = structuredClone(state);
    if (data.versions?.[0]) data.versions[0].versions = data.versions[0].versions.slice(0, 2);
    const f = await mount(fixture(data));
    fireEvent.click(screen.getByRole('button', { name: 'Compare' }));
    expect(screen.getByRole('combobox', { name: 'Compare from' })).toHaveProperty('disabled', true);
    expect(screen.getByRole('combobox', { name: 'Compare to' })).toHaveProperty('disabled', true);
    f.unmount();
  });

  it('selects real versions, records a version explicitly, and sends the selected approval', async () => {
    const f = await mount();
    expect(screen.getByRole('button', { name: 'Approve' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Record version' }));
    await waitFor(() =>
      expect(f.fetch).toHaveBeenCalledWith(
        '/api/run',
        expect.objectContaining({ body: '{"id":"version:C-012"}' }),
      ),
    );
    fireEvent.click(screen.getByRole('button', { name: 'v2Draft' }));
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    await screen.findByText('person@example.test');
    expect(f.fetch).toHaveBeenCalledWith(
      '/api/approve',
      expect.objectContaining({ body: '{"kind":"prototype","change":"C-012","version":2}' }),
    );
    expect(screen.getByText(/November 3, 2026/)).toBeTruthy();
    expect(screen.queryByText(/at ;/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull();
    f.unmount();
  });

  it('compares any two versions and draws BR27 screen, data and design differences', async () => {
    const f = await mount();
    fireEvent.click(screen.getByRole('button', { name: 'Compare' }));
    await screen.findByText(/note-share/);
    f.holdCompare();
    fireEvent.change(screen.getByRole('combobox', { name: 'Compare from' }), {
      target: { value: 'v2' },
    });
    await waitFor(() =>
      expect(f.fetch).toHaveBeenCalledWith(
        '/api/run',
        expect.objectContaining({ body: '{"id":"compare:C-012:2:12"}' }),
      ),
    );
    f.loadCompare();
    await waitFor(() => {
      const compared = within(screen.getByRole('region', { name: 'Compare the versions' }));
      expect(compared.getByText(/Added: notes.shared/)).toBeTruthy();
      expect(compared.getByText(/Design changed: old to new/)).toBeTruthy();
    });
    fireEvent.click(screen.getByRole('button', { name: 'Close compare and play v12' }));
    expect(screen.queryByRole('region', { name: 'Compare the versions' })).toBeNull();
    f.unmount();
  });

  it('sends one comment to the page design chat with the canvas screen, step and box', async () => {
    const f = await mount();
    expect(screen.queryByRole('textbox', { name: 'Screen key' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Comment' }));
    expect(screen.getByText('Step 1')).toBeTruthy();
    expect(screen.queryByRole('textbox', { name: 'Screen key' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Change' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Screen key' }), {
      target: { value: 'note-edit' },
    });
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Journey step (from 0)' }), {
      target: { value: '7' },
    });
    expect(
      screen
        .getByRole('group', { name: 'Screen and journey step' })
        .contains(screen.getByRole('textbox', { name: 'Screen key' })),
    ).toBe(true);
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Area width (%)' }), {
      target: { value: '30' },
    });
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Area x (%)' }), {
      target: { value: '10' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(screen.queryByRole('textbox', { name: 'Screen key' })).toBeNull();
    expect(screen.getByText('Step 8')).toBeTruthy();
    expect(screen.getByText('Area: drawn on the canvas')).toBeTruthy();
    expect(screen.queryByRole('spinbutton', { name: 'Area x (%)' })).toBeNull();
    fireEvent.change(screen.getByPlaceholderText('What should change here?'), {
      target: { value: 'Move the save action' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send comment' }));
    await waitFor(() =>
      expect(f.fetch).toHaveBeenCalledWith(
        '/api/chats/design-chat/send',
        expect.objectContaining({
          body: JSON.stringify({
            text: 'Screen "note-edit", journey step 7, area (%): x=10, y=0, w=30, h=100.\nMove the save action',
          }),
        }),
      ),
    );
    expect(f.fetch).toHaveBeenCalledWith(
      '/api/chats',
      expect.objectContaining({ body: '{"page":"prototype","work":"design"}' }),
    );
    expect(f.chats.size).toBe(1);
    await waitFor(() =>
      expect(
        within(screen.getByRole('complementary', { name: 'Your agent' })).getByText(
          /Move the save action/,
        ),
      ).toBeTruthy(),
    );
    expect(f.fetch.mock.calls.filter(([path]) => path.endsWith('/send'))).toHaveLength(1);
    expect(
      f.fetch.mock.calls.some(
        ([path, init]) => path === '/api/run' && String(init?.body).includes('version:'),
      ),
    ).toBe(false);
    f.unmount();
  });

  it('pins a dragged screen area and keeps it when sending the comment', async () => {
    const f = await mount();
    expect(screen.queryByRole('textbox', { name: 'Screen key' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Comment' }));
    expect(screen.getByText('Step 1')).toBeTruthy();
    expect(screen.queryByRole('textbox', { name: 'Screen key' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Change' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Screen key' }), {
      target: { value: 'note-read' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(screen.getByText('Area: the whole screen')).toBeTruthy();
    const picker = screen.getByRole('button', { name: 'Select an area on this screen' });
    const bounds = vi.spyOn(picker, 'getBoundingClientRect').mockReturnValue({
      x: 0,
      y: 0,
      left: 0,
      top: 0,
      right: 200,
      bottom: 400,
      width: 200,
      height: 400,
      toJSON: () => ({}),
    });
    const original = window.PointerEvent;
    window.PointerEvent = MouseEvent as typeof PointerEvent;
    try {
      fireEvent.pointerDown(picker, { clientX: 20, clientY: 80 });
      fireEvent.pointerUp(picker, { clientX: 80, clientY: 240 });
    } finally {
      window.PointerEvent = original;
      bounds.mockRestore();
    }
    expect(screen.getByText('Area: drawn on the canvas')).toBeTruthy();
    expect(screen.queryByRole('spinbutton', { name: 'Area x (%)' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Change' }));
    expect(screen.getByRole('spinbutton', { name: 'Area x (%)' })).toHaveProperty('value', '10');
    expect(screen.getByRole('spinbutton', { name: 'Area y (%)' })).toHaveProperty('value', '20');
    expect(screen.getByRole('spinbutton', { name: 'Area width (%)' })).toHaveProperty(
      'value',
      '30',
    );
    expect(screen.getByRole('spinbutton', { name: 'Area height (%)' })).toHaveProperty(
      'value',
      '40',
    );
    fireEvent.change(screen.getByPlaceholderText('What should change here?'), {
      target: { value: 'Add space here' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send comment' }));
    await waitFor(() =>
      expect(f.fetch).toHaveBeenCalledWith(
        '/api/chats/design-chat/send',
        expect.objectContaining({
          body: JSON.stringify({
            text: 'Screen "note-read", journey step 0, area (%): x=10, y=20, w=30, h=40.\nAdd space here',
          }),
        }),
      ),
    );
    f.unmount();
  });

  it('shows a stale fingerprint refusal and preserves the approval button', async () => {
    const f = await mount(fixture(structuredClone(state), true));
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    await waitFor(() =>
      expect(
        screen
          .getAllByText(/snapshot fingerprint changed/)
          .some((element) => element.closest('[role="status"]')),
      ).toBe(true),
    );
    await settle(async () => {
      await new Promise((done) => setTimeout(done, 60));
    });
    expect(
      screen
        .getAllByText(/snapshot fingerprint changed/)
        .some((element) => element.closest('[role="status"]')),
    ).toBe(true);
    expect(screen.getByRole('button', { name: 'Approve' })).toBeTruthy();
    f.unmount();
  });

  it('keeps the one approval labelled while another draft is selected and allows a new comment', async () => {
    const data = structuredClone(state);
    if (data.versions?.[0])
      data.versions[0].approved = {
        version: 1,
        approval: {
          kind: 'prototype',
          signatures: [
            { by: 'person@example.test', at, commit, fingerprint: 'report:data:design' },
          ],
        },
      };
    const f = await mount(fixture(data));
    // The newest saved version can replace the approval; the approved one cannot be approved twice.
    expect(screen.getByRole('button', { name: 'Approve' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'v1Approved' }));
    expect(screen.queryByRole('button', { name: /^Approve/ })).toBeNull();
    expect(screen.getByText('person@example.test')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Comment' }));
    expect(screen.getByPlaceholderText('What should change here?')).toBeTruthy();
    f.unmount();
  });

  it('shows the newest version waiting for signatures while v1 stays approved, and a recorded signature', async () => {
    const data = structuredClone(state);
    const record = data.versions?.[0];
    if (!record) throw new Error('fixture');
    const signature = (by: string) => ({ by, at, commit, fingerprint: 'report-12:data:design' });
    const people = ['a', 'b', 'c', 'd', 'e'].map((name) => `${name}@example.test`);
    record.approved = {
      version: 1,
      approval: { kind: 'prototype', signatures: [signature('person@example.test')] },
    };
    record.pending = {
      version: 12,
      approval: {
        kind: 'prototype',
        rule: { kind: 'majority', of: people, by: '2999-12-31' },
        signatures: [signature('a@example.test')],
      },
    };
    const f = fixture(data);
    const served = f.fetch.getMockImplementation();
    f.fetch.mockImplementation(async (path, init) => {
      if (path !== '/api/approve' || !served) return served?.(path, init) ?? Response.json({});
      record.pending?.approval.signatures.push(signature('b@example.test'));
      return Response.json(record);
    });
    const shown = await mount(f);
    expect(screen.getByText('v12 waits for 2 more signatures; v1 stays approved.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    await screen.findByText('Signature recorded. The approval waits for more signatures.');
    await screen.findByText('v12 waits for 1 more signature; v1 stays approved.');
    expect(screen.queryByText('Approved.')).toBeNull();
    shown.unmount();
  });

  it('says a first signature that waits for a second is recorded, not approved', async () => {
    const data = structuredClone(state);
    const record = data.versions?.[0];
    if (!record) throw new Error('fixture');
    const f = fixture(data);
    const served = f.fetch.getMockImplementation();
    f.fetch.mockImplementation(async (path, init) => {
      if (path !== '/api/approve' || !served) return served?.(path, init) ?? Response.json({});
      const signature = { by: 'a@example.test', at, commit, fingerprint: 'report-12:data:design' };
      const rule = { kind: 'two' as const, of: ['a@example.test', 'b@example.test'] };
      return Response.json({
        ...record,
        approved: { version: 12, approval: { kind: 'prototype', rule, signatures: [signature] } },
      });
    });
    const shown = await mount(f);
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    await screen.findByText('Signature recorded. The approval waits for more signatures.');
    expect(screen.queryByText('Approved.')).toBeNull();
    shown.unmount();
  });

  it('keeps the real studio open through the save preview and records after confirmation', async () => {
    const f = await mount(
      fixture(structuredClone(state), false, [
        { ok: false, preview: ['prototype/home.tsx'], fingerprint: 'preview-hash' },
        { ok: true, files: ['prototype/home.tsx'], commit },
      ]),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Record version' }));
    await screen.findByRole('button', { name: 'Save' });
    expect(
      f.fetch.mock.calls.some(
        ([path, init]) => path === '/api/run' && String(init?.body).includes('version:'),
      ),
    ).toBe(false);
    // One click: the list shown, with its fingerprint, is what Save commits.
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(f.fetch).toHaveBeenCalledWith(
        '/api/run',
        expect.objectContaining({ body: '{"id":"version:C-012"}' }),
      ),
    );
    expect(f.fetch).toHaveBeenCalledWith(
      '/api/save',
      expect.objectContaining({
        body: '{"step":"prototype","change":"C-012","fingerprint":"preview-hash","files":["prototype/home.tsx"]}',
      }),
    );
    f.unmount();
  });

  it('shows why Record version refused an uncommitted agent result', async () => {
    const data = structuredClone(state);
    data.runs['version:C-012'] = {
      state: 'failed',
      output: 'Commit first, then record the version.',
    };
    const f = await mount(fixture(data));
    expect(screen.getByText('Commit first, then record the version.')).toBeTruthy();
    f.unmount();
  });

  it('replaces an earlier refused record with the next preview', async () => {
    const data = structuredClone(state);
    data.runs['version:C-012'] = {
      state: 'failed',
      output: 'Commit first, then record the version.',
    };
    const f = await mount(
      fixture(data, false, [
        { ok: false, preview: ['prototype/home.tsx'], fingerprint: 'preview-hash' },
      ]),
    );
    expect(screen.getByText(/Commit first, then record the version/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Record version' }));
    await screen.findByRole('button', { name: 'Save' });
    expect(screen.queryByText(/Commit first, then record the version/)).toBeNull();
    f.unmount();
  });

  it('with no recorded version, one press of Approve records one first', async () => {
    const data = structuredClone(state);
    data.versions = [];
    const f = await mount(fixture(data));
    const approve = screen.getByRole('button', { name: 'Approve' });
    expect(approve).toHaveProperty('disabled', false);
    fireEvent.click(approve);
    await waitFor(() =>
      expect(f.fetch).toHaveBeenCalledWith(
        '/api/run',
        expect.objectContaining({ body: '{"id":"version:C-012"}' }),
      ),
    );
    expect(f.fetch).not.toHaveBeenCalledWith('/api/approve', expect.anything());
    f.unmount();
  });
});
