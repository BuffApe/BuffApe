import type { AddressInfo } from 'node:net';
import { uuidv7 } from '@buffcore/db';
import { AiCall } from '@buffcore/modules/ai';
import { setSwitch, switchRows } from '@buffcore/modules/ops';
import { actAs, createProductTestApp, member, type TestApp } from '@buffcore/modules/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import composition from './app.ts';
import notes from './modules/notes/manifest.ts';
import { realtime } from './realtime.ts';

type Frame = { t: string; seq: number; [key: string]: unknown };

/** "Suggest a title" on the playground as it ships: the start route, the socket, the streamed title. */
describe('suggest a title', () => {
  let t: TestApp;
  let port: number;
  beforeAll(async () => {
    t = await createProductTestApp(composition);
    await t.server.listen({ port: 0, host: '127.0.0.1' });
    port = (t.server.server.address() as AddressInfo).port;
  });
  afterAll(async () => t?.close());

  /** Starts a session, asks for a title with `text`, and resolves with what came back. */
  async function ask(text: string, headers = actAs(member)) {
    const res = await t.server.inject({ method: 'POST', url: '/v1/notes/titles', headers });
    expect(res.statusCode).toBe(200);
    const { sessionId, wsTicket } = res.json();
    const ws = new WebSocket(`ws://127.0.0.1:${port}${realtime.path}?ticket=${wsTicket}`);
    const frames: Frame[] = [];
    const done = new Promise<void>((resolve) =>
      ws.addEventListener('message', (event) => {
        const frame = JSON.parse(String(event.data)) as Frame;
        frames.push(frame);
        if (frame.t === 'title.done') resolve();
      }),
    );
    await new Promise((resolve) => ws.addEventListener('open', resolve));
    const envelope = (seq: number) => ({
      id: uuidv7(),
      seq,
      sid: sessionId,
      at: new Date().toISOString(),
    });
    ws.send(JSON.stringify({ t: 'hello', ...envelope(1), lastServerSeq: 0 }));
    ws.send(JSON.stringify({ t: 'title.ask', ...envelope(1), text }));
    await done;
    ws.close();
    const pieces = frames.filter((f) => f.t === 'title.piece').map((f) => f.text);
    return { sessionId, pieces, done: frames.find((f) => f.t === 'title.done') };
  }

  it('streams the title piece by piece, then the whole; the call shows its tool step and cost', async () => {
    await t.server.inject({
      method: 'POST',
      url: '/v1/notes',
      payload: { body: 'Water the basil.' },
      headers: actAs(member),
    });
    const { sessionId, pieces, done } = await ask('Buy rice and limes for Sunday');
    expect(pieces.length).toBeGreaterThan(1);
    expect(pieces.join('')).toBe('A first note');
    expect(done).toMatchObject({ title: 'A first note', fallback: false });
    const [call] = await t.app.orm.em
      .fork()
      .find(AiCall, { purpose: 'notes.title', status: 'ok' }, { orderBy: { id: 'desc' } });
    expect(call?.refs).toEqual({ session: sessionId });
    expect(call?.steps?.[0]?.toolCalls).toEqual([
      { tool: 'recent_titles', input: {}, output: ['A first note'] },
    ]);
    expect(Number(call?.costMicroUsd)).toBeGreaterThan(0);
  });

  it('registers its kill switch; switched off, the plain title comes back and says so', async () => {
    const keys = (await switchRows(t.app.ctx())).map((s) => s.key);
    expect(keys).toContain('notes.title');
    await setSwitch(t.app.ctx(), 'notes.title', true);
    try {
      const { pieces, done } = await ask('Call the dentist');
      expect(pieces).toEqual(['Note']);
      expect(done).toMatchObject({ title: 'Note', fallback: true });
    } finally {
      await setSwitch(t.app.ctx(), 'notes.title', false);
    }
  });

  it('looks at no titles for a member without an account, and refuses a title over 80 characters', async () => {
    const accountless = actAs({ kind: 'member', id: uuidv7() });
    const { sessionId, done } = await ask('Water the basil', accountless);
    expect(done).toMatchObject({ title: 'A first note', fallback: false });
    const [call] = await t.app.orm.em.fork().find(AiCall, { refs: { session: sessionId } });
    expect(call?.steps?.[0]?.toolCalls[0]?.output).toEqual([]);
    const check = notes.purposes?.find((p) => p.key === 'notes.title')?.check;
    expect(check?.('x'.repeat(80))).toBeUndefined();
    expect(check?.('x'.repeat(81))).toBe('longer than 80 characters');
  });
});
