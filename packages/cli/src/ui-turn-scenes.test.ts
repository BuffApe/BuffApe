import type { Chat, PrototypeScenesReply } from '@buffcore/contracts/workbench';
import { expect, it, vi } from 'vitest';
import { recordTurnEnd } from './commands/ui/chat/recorded-turn.ts';
import { turnScenes, writtenFiles } from './commands/ui/chat/turn-scenes.ts';
import type { Active } from './commands/ui/chat/turn-state.ts';

const at = new Date(0).toISOString();
function chat(
  title: string,
  work: Chat['work'],
  tools: NonNullable<Chat['messages'][number]['tool']>[],
) {
  return {
    id: 'chat-1',
    title,
    work,
    state: 'running',
    messages: [
      { from: 'you', text: 'Tidy the list', at },
      ...tools.map((tool) => ({ from: 'agent', text: '', at, tool })),
    ],
  } as unknown as Chat;
}
const edit = (...targets: string[]) => ({ verb: 'edit' as const, targets });
const scenes: PrototypeScenesReply = {
  ok: true,
  scenes: [
    { key: 'notes-list', title: 'Notes list', surface: 'app', view: 'NotesList' },
    { key: 'notes-empty', title: 'No notes yet', surface: 'app', view: 'NotesEmpty' },
    { key: 'console', title: 'Console', surface: 'admin', view: 'NotesList' },
    { key: 'drawn', title: 'Drawn', surface: 'app' },
  ],
};
const views = async () => ({
  app: new Map([
    [
      'NotesList',
      new Map([
        ['app/src/screens/Notes.tsx', ''],
        ['app/src/ui/Card.tsx', ''],
      ]),
    ],
    ['NotesEmpty', new Map([['app/src/screens/Empty.tsx', '']])],
  ]),
  admin: new Map([['NotesList', new Map([['admin/src/Notes.tsx', '']])]]),
});
const readers = (reply: PrototypeScenesReply = scenes) => ({
  scenes: vi.fn(async () => reply),
  views: vi.fn(views),
});

it('links the scenes whose view reaches a file the Prototype turn wrote', async () => {
  const read = readers();
  const turn = chat('prototype', 'design', [
    edit('.\\app\\src\\ui\\Card.tsx'),
    { verb: 'read', targets: ['app/src/screens/Empty.tsx'] },
    { verb: 'write', targets: ['app/src/screens/Empty.tsx'], refused: true },
  ]);
  expect(await turnScenes('/product', turn, 1, read)).toEqual([
    { key: 'notes-list', title: 'Notes list' },
  ]);
  expect(read.scenes).toHaveBeenCalledWith('/product');
});

it('reads nothing for other turns, a turn that wrote nothing, or earlier turns', async () => {
  for (const turn of [
    chat('brand', 'design', [edit('app/src/ui/Card.tsx')]),
    chat('brief', 'loop', [edit('app/src/ui/Card.tsx')]),
    chat('prototype', 'design', [{ verb: 'read', targets: ['app/src/ui/Card.tsx'] }]),
  ]) {
    const read = readers();
    expect(await turnScenes('/product', turn, 1, read)).toEqual([]);
    expect(read.scenes).not.toHaveBeenCalled();
  }
  // Files written before this turn's first message are not this turn's.
  const turn = chat('prototype', 'design', [edit('app/src/ui/Card.tsx')]);
  expect(writtenFiles(turn, 2).size).toBe(0);
});

it('gives no links when the scenes or views cannot be read', async () => {
  const turn = chat('prototype', 'design', [edit('app/src/ui/Card.tsx')]);
  expect(await turnScenes('/p', turn, 1, readers({ ok: false, reason: 'timeout' }))).toEqual([]);
  const broken = { scenes: async () => scenes, views: async () => Promise.reject(new Error('x')) };
  expect(await turnScenes('/p', turn, 1, broken)).toEqual([]);
});

it('keeps at most eight links', async () => {
  const many: PrototypeScenesReply = {
    ok: true,
    scenes: Array.from({ length: 12 }, (_, i) => ({
      key: `s${i}`,
      title: `Scene ${i}`,
      surface: 'app' as const,
      view: 'NotesList',
    })),
  };
  const turn = chat('prototype', 'design', [edit('app/src/screens/Notes.tsx')]);
  expect(await turnScenes('/p', turn, 1, readers(many))).toHaveLength(8);
});

it('puts the scenes on a finished turn’s end, never on a failed or stopped one', () => {
  for (const [failed, stopped, expected] of [
    [false, false, [{ key: 'notes-list', title: 'Notes list' }]],
    [true, false, undefined],
    [false, true, undefined],
  ] as const) {
    const run = {
      chat: chat('prototype', 'design', []),
      launched: true,
      startedAt: Date.now(),
      firstMessage: 1,
      stopped,
      scenes: [{ key: 'notes-list', title: 'Notes list' }],
    } as unknown as Active;
    recordTurnEnd(run, failed);
    expect(run.chat.messages.at(-1)?.end?.scenes).toEqual(expected);
  }
});
