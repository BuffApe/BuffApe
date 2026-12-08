// The start page taking files: the typed path unchanged but for one quiet button, the menu, drop
// anywhere, a host's prefill from plan/sources/ and the idea file, the refusals, the phone layout.
import type { StartSource } from '@buffcore/contracts/workbench';
import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { adminCatalog } from '../../../i18n/index.ts';
import { useStartFiles } from '../../app/start-files.ts';
import type { StartSourcesApi } from '../../app/start-sources.ts';
import { studioCatalog } from '../i18n/index.ts';
import { StartPage } from './StartPage.tsx';
import type { StartFilesView } from './start-files/types.ts';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const renderIn = (ui: React.ReactElement) => {
  const translator = createI18n({ catalogs: [adminCatalog, studioCatalog], locale: 'en' });
  return render(<I18nProvider translator={translator}>{ui}</I18nProvider>);
};
const source = (path: string, bytes = 2048, read = true): StartSource => ({ path, bytes, read });
const view = (more: Partial<StartFilesView> = {}): StartFilesView => ({
  files: [],
  onPick: vi.fn(),
  onDrop: vi.fn(),
  onRemove: vi.fn(),
  onSecret: vi.fn(),
  ...more,
});
const go = () => screen.getByRole('button', { name: 'Start the brief' }) as HTMLButtonElement;
const phone = (matches: boolean) =>
  vi.stubGlobal('matchMedia', () => ({
    matches,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));

function Served({ api, onStart }: { api: StartSourcesApi; onStart?: (idea: string) => void }) {
  const files = useStartFiles(api);
  return <StartPage name="Fernway" idea={files.idea} files={files.view} onStart={onStart} />;
}
const api = (more: Partial<StartSourcesApi> = {}): StartSourcesApi => ({
  list: vi.fn(async () => ({ files: [] })),
  add: vi.fn(async () => ({ files: [] })),
  remove: vi.fn(async () => ({ files: [] })),
  started: vi.fn(async () => undefined),
  ...more,
});

describe('the start page with files', () => {
  it('keeps the typed path as it was: no meter, no list, the idea required, one quiet button', () => {
    const { container, unmount } = renderIn(<StartPage name="Notes" onStart={vi.fn()} />);
    const before = container.innerHTML;
    expect(screen.queryByRole('meter')).toBeNull();
    expect(screen.queryByRole('list')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Add files you already have' })).toBeNull();
    unmount();
    renderIn(<StartPage name="Notes" onStart={vi.fn()} files={view()} />);
    expect(screen.queryByRole('meter')).toBeNull();
    expect(screen.queryByRole('list')).toBeNull();
    expect(screen.getByText('Your words become the brief.')).toBeTruthy();
    expect(screen.getByText('Write a sentence or add files to start.')).toBeTruthy();
    expect(go().disabled).toBe(true);
    expect(screen.getByRole('button', { name: 'Add files you already have' })).toBeTruthy();
    expect(before).toContain('Your words become the brief.');
  });

  it('opens a small menu of files or a folder', () => {
    const files = view();
    renderIn(<StartPage name="Notes" files={files} />);
    expect(screen.queryByRole('group', { name: 'What to add' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Add files you already have' }));
    fireEvent.click(screen.getByRole('button', { name: 'A folder' }));
    expect(files.onPick).toHaveBeenCalledWith(true);
    fireEvent.click(screen.getByRole('button', { name: 'Add files you already have' }));
    fireEvent.click(screen.getByRole('button', { name: 'Files' }));
    expect(files.onPick).toHaveBeenLastCalledWith(false);
  });

  it('shows the drop target only while files are dragged, and takes a drop anywhere', () => {
    const files = view();
    renderIn(<StartPage name="Notes" files={files} />);
    const data = { types: ['Files'] } as unknown as DataTransfer;
    expect(screen.queryByText('Drop files or a folder to add them')).toBeNull();
    fireEvent(window, Object.assign(new Event('dragenter'), { dataTransfer: data }));
    expect(screen.getByText('Drop files or a folder to add them')).toBeTruthy();
    fireEvent(
      window,
      Object.assign(new Event('drop', { cancelable: true }), { dataTransfer: data }),
    );
    expect(screen.queryByText('Drop files or a folder to add them')).toBeNull();
    expect(files.onDrop).toHaveBeenCalledWith(data);
  });

  it('makes the idea optional once files are in, with a neutral meter, and starts from the files', () => {
    const onStart = vi.fn();
    const files = view({
      files: [
        source('idea.md'),
        source('chat/day-1.md'),
        source('chat/day-2.md'),
        source('shop.fig', 2048, false),
      ],
    });
    renderIn(<StartPage name="Notes" onStart={onStart} files={files} />);
    expect(
      screen.getByText('Optional now that your files are in. A line on what matters most helps.'),
    ).toBeTruthy();
    expect(screen.getByText('Folder · 2 files · 4 KB')).toBeTruthy();
    expect(screen.getByText('Kept, not read')).toBeTruthy();
    const meter = screen.getByRole('meter');
    expect((meter.firstChild as HTMLElement).style.background).toBe('var(--text-subtle)');
    fireEvent.click(screen.getByRole('button', { name: 'Remove chat/' }));
    expect(files.onRemove).toHaveBeenCalledWith('chat/');
    fireEvent.click(go());
    expect(onStart).toHaveBeenCalledWith(
      'Start the brief from my files in plan/sources/.',
      undefined,
    );
  });

  it('opens with what a host put in plan/sources/ and the idea file, without naming the host', async () => {
    const list = vi.fn(async () => ({
      files: [source('notes.md')],
      idea: 'Preorders for a bakery.',
    }));
    renderIn(<Served api={api({ list })} />);
    await screen.findByText(
      'These came with your project. Change or remove any of them before you start.',
    );
    await waitFor(() =>
      expect((screen.getByRole('textbox') as HTMLTextAreaElement).value).toBe(
        'Preorders for a bakery.',
      ),
    );
    expect(screen.getByText('notes.md')).toBeTruthy();
    expect(list).toHaveBeenCalledTimes(1);
  });

  it('refuses an addition past the budget before reading it, with the real totals', async () => {
    const add = vi.fn();
    renderIn(<Served api={api({ add })} />);
    const big = { size: 60 * 1024 * 1024, arrayBuffer: vi.fn() } as unknown as File;
    const data = {
      types: ['Files'],
      items: [],
      files: [Object.assign(big, { name: 'videos.zip', webkitRelativePath: '' })],
    };
    await act(async () => {
      fireEvent(
        window,
        Object.assign(new Event('drop', { cancelable: true }), { dataTransfer: data }),
      );
    });
    await screen.findByText('Not added: videos.zip');
    expect(
      screen.getByText(/Its 1 file take 60 MB, which would bring your files to 60 MB of 50 MB/),
    ).toBeTruthy();
    expect(add).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(screen.queryByText('Not added: videos.zip')).toBeNull();
  });

  it('sets aside a file with a key line (leaving it out by default) and keeps it without that line on request', async () => {
    const secret = { path: 'setup.txt', line: 7, rule: 'AWS key', cut: true };
    const add = vi
      .fn<StartSourcesApi['add']>()
      .mockResolvedValueOnce({ error: 'refused', secret })
      .mockResolvedValueOnce({ files: [source('idea.md')] })
      .mockResolvedValueOnce({ files: [source('idea.md'), source('setup.txt')] });
    renderIn(<Served api={api({ add })} onStart={vi.fn()} />);
    const file = (name: string) => new File(['x'], name);
    const data = { types: ['Files'], items: [], files: [file('idea.md'), file('setup.txt')] };
    await act(async () => {
      fireEvent(
        window,
        Object.assign(new Event('drop', { cancelable: true }), { dataTransfer: data }),
      );
    });
    await screen.findByText('setup.txt, line 7, looks like a key');
    expect(screen.getByText('Line 7: AWS key = hidden')).toBeTruthy();
    expect(add.mock.calls[1]?.[0].map(({ path }) => path)).toEqual(['idea.md']);
    const leave = screen.getByRole('radio', { name: /Leave the file out/ }) as HTMLInputElement;
    expect(leave.checked).toBe(true);
    expect(go().disabled).toBe(false);
    fireEvent.click(screen.getByRole('radio', { name: /Keep without that line/ }));
    await waitFor(() => expect(add).toHaveBeenCalledTimes(3));
    expect(add.mock.calls[2]?.[1]).toEqual(['setup.txt']);
  });

  it('offers only leaving a file out when no safe copy without its key can be made', () => {
    const secrets = [{ path: 'spec.docx', line: 3, rule: 'AWS key', choice: 'leave' as const }];
    renderIn(<StartPage name="Notes" files={view({ files: [source('a.md')], secrets })} />);
    expect(screen.getByText('spec.docx, line 3, looks like a key')).toBeTruthy();
    expect(screen.queryByRole('radio')).toBeNull();
    expect(screen.getByText(/so it can only be left out/)).toBeTruthy();
  });

  it('folds the list on a phone so Start stays in view', () => {
    phone(true);
    renderIn(
      <StartPage
        name="Notes"
        onStart={vi.fn()}
        files={view({ files: [source('a.md'), source('b.md')] })}
      />,
    );
    expect(screen.queryByRole('list')).toBeNull();
    expect(screen.queryByRole('meter')).toBeNull();
    expect(screen.getByText('2 files · 4 KB of 50 MB')).toBeTruthy();
    expect((screen.getByRole('textbox') as HTMLTextAreaElement).rows).toBe(3);
    expect(go().disabled).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Show files' }));
    expect(screen.getByRole('list', { name: 'Files to bring' })).toBeTruthy();
  });
});
