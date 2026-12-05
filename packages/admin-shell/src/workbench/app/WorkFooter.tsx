import { useT } from '@buffcore/i18n/react';
import type { ReactNode } from 'react';
import { ClashWarning, OneAtATime, OtherWorktrees, Worktrees } from '../studio/work/FirstBuild.tsx';
import { Stack } from '../studio/work/parts.tsx';
import type { Wait } from '../studio/work/types.ts';
import { Waiting } from '../studio/work/Waiting.tsx';
import type { workView } from './work.ts';

/** Under the work page: the hold, waits, the one-at-a-time queue, clashes and worktrees. */
export function WorkFooter({
  view,
  waiting,
  hold,
  onRelease,
  onPrototype,
  onChange,
  onClash,
  cards,
}: {
  view: ReturnType<typeof workView>;
  waiting: readonly Wait[];
  hold?: ReactNode;
  onRelease?: () => void;
  onPrototype?: (change: string, version?: number) => void;
  onChange?: (change: string) => void;
  onClash: (id: string) => void;
  cards?: ReactNode[];
}) {
  const t = useT();
  const first = view.first;
  if (
    !hold &&
    !waiting.length &&
    !cards?.length &&
    !first?.queue &&
    !first?.clashes?.length &&
    !first?.worktrees.length &&
    !first?.others?.length
  )
    return null;
  return (
    <Stack>
      {hold}
      <Waiting
        list={waiting}
        onAction={onRelease}
        onPrototype={onPrototype}
        onChange={onChange}
        cards={cards}
      />
      {first?.queue && <OneAtATime q={first.queue} />}
      {first?.clashes?.map((clash) => (
        <ClashWarning onBoth={onClash} key={`${clash.a}/${clash.b}`} clash={clash} />
      ))}
      {!!first?.worktrees.length && (
        <details>
          <summary style={{ minBlockSize: 'var(--target)', cursor: 'pointer' }}>
            {t('studio.later.wt.title')}
          </summary>
          <Worktrees list={first.worktrees} where={t('studio.frame.rail.computerShort')} />
        </details>
      )}
      {!!first?.others?.length && (
        <details>
          <summary style={{ minBlockSize: 'var(--target)', cursor: 'pointer' }}>
            {t('studio.later.wt.others')}
          </summary>
          <OtherWorktrees list={first.others} />
        </details>
      )}
    </Stack>
  );
}
