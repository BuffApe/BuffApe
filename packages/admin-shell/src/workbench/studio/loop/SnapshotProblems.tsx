import { useT } from '@buffcore/i18n/react';
import type { SnapshotReply } from '../../app/prototype-snapshot.ts';

export const snapshotProblemsId = 'studio-snapshot-problems';

/** An older server's output is never a fallback for structured findings. */
export function SnapshotProblems({ reply }: { reply: SnapshotReply }) {
  const t = useT();
  const problems = reply.problems?.slice(0, 20) ?? [];
  const count = Math.max(problems.length, reply.problemCount ?? 0);
  return (
    <section id={snapshotProblemsId} tabIndex={-1} aria-label={t('studio.loop.snapshot.failed')}>
      {problems.length ? (
        <>
          <p role="alert">{t('studio.loop.snapshot.count', { count })}</p>
          <ul style={{ overflowWrap: 'anywhere', whiteSpace: 'pre-wrap' }}>
            {problems.map((problem, index) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: Findings can repeat and have no row state.
              <li key={`${problem.path}:${problem.line}:${index}`}>
                {`${problem.path}:${new Intl.NumberFormat(undefined, { useGrouping: false }).format(problem.line)}  ${problem.message}`}
              </li>
            ))}
          </ul>
          {count > problems.length && (
            <p>{t('studio.loop.snapshot.more', { count: count - problems.length })}</p>
          )}
        </>
      ) : (
        <p role="alert">{t('studio.loop.snapshot.noProblems')}</p>
      )}
    </section>
  );
}
