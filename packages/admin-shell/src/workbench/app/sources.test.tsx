import type { Chat } from '@buffcore/contracts/workbench';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { StudioApp } from './StudioApp.tsx';
import { droppedFiles } from './sources.ts';
import { LoopLocale, loopFacts } from './test/loop-fixture.tsx';

const chat = (work: Chat['work'] = 'loop'): Chat => ({
  id: 'brief',
  title: 'brief',
  page: 'brief',
  work,
  agent: 'claude',
  state: 'idle',
  messages: [],
});

function fixture(sources: () => Response, current = chat()) {
  const state = loopFacts();
  state.chats = [current];
  const bodies: Record<string, unknown[]> = { sources: [], send: [] };
  const fetch = vi.fn(async (path: string, init?: RequestInit) => {
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    if (path.endsWith('/sources')) {
      bodies.sources?.push(body);
      return sources();
    }
    if (path.endsWith('/send')) {
      bodies.send?.push(body);
      return Response.json({ ok: true });
    }
    return Response.json(path === '/api/studio' ? state : current);
  });
  window.history.replaceState(null, '', '#/brief');
  render(
    <LoopLocale>
      <StudioApp
        token="test"
        fetch={fetch as typeof globalThis.fetch}
        every={25}
        dark={false}
        onDark={() => {}}
      />
    </LoopLocale>,
  );
  return bodies;
}

/** A drop of a folder as the browser hands it over: an entry tree, read in batches. */
function folderDrop(): DataTransfer {
  const file = (name: string, text: string) => ({
    isFile: true,
    isDirectory: false,
    name,
    file: (done: (file: File) => void) => done(new File([text], name)),
  });
  const hidden = { ...file('HEAD', 'ref'), name: '.git' };
  const batches = [[file('brief.md', '# Idea'), hidden, file('notes.txt', 'hi')], []];
  const folder = {
    isFile: false,
    isDirectory: true,
    name: 'my-idea',
    createReader: () => ({
      readEntries: (done: (entries: unknown[]) => void) => done(batches.shift() ?? []),
    }),
  };
  return {
    types: ['Files'],
    files: [],
    items: [{ kind: 'file', webkitGetAsEntry: () => folder }],
  } as unknown as DataTransfer;
}

it('walks a dropped folder with its paths, and takes plain files without entries', async () => {
  expect((await droppedFiles(folderDrop())).map((item) => item.path)).toEqual([
    'my-idea/brief.md',
    'my-idea/notes.txt',
  ]);
  const plain = {
    items: [],
    files: [new File(['a'], 'a.png'), new File(['x'], '.DS_Store')],
  } as unknown as DataTransfer;
  expect((await droppedFiles(plain)).map((item) => item.path)).toEqual(['a.png']);
});

it('brings a dropped folder into plan/sources/ on Send and names the files in the message', async () => {
  const bodies = fixture(() =>
    Response.json({ added: ['my-idea/brief.md', 'my-idea/notes.txt'], kept: [], skipped: [] }),
  );
  const box = await screen.findByRole('textbox', { name: 'About: Brief' });
  fireEvent.drop(box, { dataTransfer: folderDrop() });
  expect(await screen.findByText('File for plan/sources/: my-idea/brief.md')).toBeTruthy();
  fireEvent.change(box, { target: { value: 'Plan from these' } });
  fireEvent.click(screen.getByRole('button', { name: 'Send' }));
  await waitFor(() => expect(bodies.send).toHaveLength(1));
  expect(bodies.sources).toEqual([
    {
      files: [
        { path: 'my-idea/brief.md', data: btoa('# Idea') },
        { path: 'my-idea/notes.txt', data: btoa('hi') },
      ],
    },
  ]);
  expect(bodies.send?.[0]).toEqual({
    text: 'Plan from these',
    attachments: [{ kind: 'sources', paths: ['my-idea/brief.md', 'my-idea/notes.txt'] }],
  });
  await waitFor(() => expect(screen.queryByText(/File for plan\/sources/)).toBeNull());
});

it('keeps the words and the files when the server refuses them, with its sentence', async () => {
  const refusal = 'notes.md, line 2, looks like a secret (AWS access key).';
  const bodies = fixture(() => Response.json({ error: refusal }, { status: 400 }));
  const box = await screen.findByRole('textbox', { name: 'About: Brief' });
  fireEvent.drop(box, { dataTransfer: folderDrop() });
  await screen.findByText('File for plan/sources/: my-idea/brief.md');
  fireEvent.change(box, { target: { value: 'Plan' } });
  fireEvent.click(screen.getByRole('button', { name: 'Send' }));
  expect(await screen.findByText(refusal)).toBeTruthy();
  expect(bodies.send).toHaveLength(0);
  expect(box).toHaveProperty('value', 'Plan');
  expect(screen.getByText('File for plan/sources/: my-idea/brief.md')).toBeTruthy();
});

it('refuses past the caps before reading the files, naming the cap', async () => {
  const bodies = fixture(() => Response.json({ added: [], kept: [], skipped: [] }));
  const box = await screen.findByRole('textbox', { name: 'About: Brief' });
  const files = Array.from({ length: 201 }, (_, i) => new File(['x'], `f${i}.md`));
  fireEvent.drop(box, { dataTransfer: { types: ['Files'], items: [], files } });
  await screen.findByText('File for plan/sources/: f0.md');
  fireEvent.change(box, { target: { value: 'Plan' } });
  fireEvent.click(screen.getByRole('button', { name: 'Send' }));
  expect(
    await screen.findByText(
      'plan/sources/ holds at most 200 files; these are 201. Remove some and send again.',
    ),
  ).toBeTruthy();
  expect(bodies.sources).toHaveLength(0);
  expect(bodies.send).toHaveLength(0);
});
