import {
  approvalHolds,
  approvalSchema,
  prototypeVersionsSchema,
} from '@buffcore/contracts/approvals';
import { useT } from '@buffcore/i18n/react';
import { useRef, useState } from 'react';

export interface DesignResult {
  busy?: boolean;
  output?: string;
}

/** A refusal is the server's sentence, never a successful signature. */
export function refusal(answer: unknown): string | undefined {
  if (!answer || typeof answer !== 'object') return undefined;
  for (const key of ['error', 'detail'] as const) {
    const value = (answer as Record<string, unknown>)[key];
    if (typeof value === 'string') return value;
  }
  return undefined;
}

export function useDesignApproval(scope: string) {
  const t = useT();
  const [result, setResult] = useState<DesignResult & { scope?: string }>({});
  const locked = useRef(false);
  const approve = async (action: () => unknown) => {
    if (locked.current) return;
    locked.current = true;
    setResult({ scope, busy: true });
    try {
      const answer = await action();
      const signed = approvalSchema.safeParse(answer);
      const version = prototypeVersionsSchema.safeParse(answer);
      // A signature that waits for others (a first round, or a newer version's) is recorded, not
      // yet an approval. Whether it ever counts: a clock behind the signer's must not undercount.
      const ever = new Date(8.64e15);
      const round = version.success
        ? [version.data.pending, version.data.approved].find(
            (entry) => entry && scope.endsWith(`:v${entry.version}`),
          )
        : undefined;
      const waiting = signed.success
        ? !approvalHolds(signed.data, ever)
        : !!round && !approvalHolds(round.approval, ever);
      const success = signed.success || (version.success && !!version.data.approved);
      const changed =
        answer &&
        typeof answer === 'object' &&
        'reason' in answer &&
        answer.reason === 'brand-stale';
      setResult({
        scope,
        output:
          (changed ? t('studio.loop.brand.stale') : refusal(answer)) ??
          t(
            waiting
              ? 'studio.loop.design.signed'
              : success
                ? 'studio.loop.design.approved'
                : 'studio.loop.design.approveFailed',
          ),
      });
    } catch {
      setResult({ scope, output: t('studio.loop.design.approveFailed') });
    } finally {
      locked.current = false;
    }
  };
  return { result: result.scope === scope ? result : {}, approve };
}
