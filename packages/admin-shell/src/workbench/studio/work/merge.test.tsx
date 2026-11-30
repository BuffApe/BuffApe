import type { StudioState } from '@buffcore/contracts/workbench';
import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { adminCatalog } from '../../../i18n/index.ts';
import { studioActions } from '../../app/actions.ts';
import { workCallbacks, workView } from '../../app/work.ts';
import { studioCatalog } from '../i18n/index.ts';
import { WorkPage } from './DrawnWorkPage.tsx';
import type { WorkView } from './types.ts';

const view: WorkView = {
  milestone: 'Example',
  stage: 'building',
  coder: 'codex',
  validator: 'claude',
  lanes: [{ id: 'work', label: 'M1' }],
  waiting: [],
  cards: [{ id: 'C-777', name: 'A change', lane: 'work', col: 'checks', canMerge: true }],
};

describe('the existing merge control', () => {
  it('passes one change id through callbacks to the shared API without changing the drawing', () => {
    const post = vi.fn(async () => ({ ok: true }));
    const actions = studioActions(post);
    const translator = createI18n({ catalogs: [adminCatalog, studioCatalog], locale: 'en' });
    const tree = (wired: boolean) => (
      <I18nProvider translator={translator}>
        <WorkPage view={view} where="Computer" {...(wired ? workCallbacks(actions) : {})} />
      </I18nProvider>
    );
    const drawn = render(tree(false));
    const html = drawn.container.innerHTML;
    drawn.rerender(tree(true));
    expect(drawn.container.innerHTML).toBe(html);
    fireEvent.click(screen.getByRole('button', { name: 'Merge' }));
    expect(post).toHaveBeenCalledExactlyOnceWith('/api/merge', { change: 'C-777' });
  });

  it('keeps worktree removal an explicit action with its supported request shape', async () => {
    const post = vi.fn(async () => ({ ok: true }));
    await studioActions(post).removeWorktree('C-777');
    expect(post).toHaveBeenCalledExactlyOnceWith('/api/worktree', {
      change: 'C-777',
      action: 'remove',
    });
  });

  it('offers a merge only for clean known branches while no merge is running, without claiming checks passed', () => {
    const actions = studioActions(vi.fn());
    const state: StudioState = {
      product: { name: 'Example', branch: 'main' },
      agents: { file: null, found: [] },
      stack: { state: 'stopped', app: '', admin: '', api: '' },
      runs: {},
      seeds: [],
      work: {
        worktrees: [
          {
            change: 'C-777',
            branch: 'change/C-777-first',
            path: '/first',
            ahead: 1,
            behind: 0,
            dirty: 0,
            merge: 'clean',
          },
        ],
        clashes: [],
        merging: null,
      },
    };
    expect(workView(state).cards[0]?.canMerge).toBe(false);
    expect(workView(state, actions).cards[0]).toMatchObject({ canMerge: true });
    expect(workView(state).cards[0]?.checks).toBeUndefined();
    if (!state.work?.worktrees[0]) throw new Error('fixture');
    for (const merge of ['unknown', 'conflict', 'merged'] as const) {
      state.work.worktrees[0].merge = merge;
      expect(workView(state, actions).cards[0]?.canMerge).toBe(false);
    }
    state.work.worktrees[0].merge = 'clean';
    state.work.merging = 'C-002';
    expect(workView(state, actions).cards[0]?.canMerge).toBe(false);
    state.work.merging = null;
    state.work.worktrees[0].dirty = 1;
    expect(workView(state, actions).cards[0]?.canMerge).toBe(false);
  });
});
