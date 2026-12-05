// The comp on the served Prototype page: shown first while no look is approved, and on request
// after. Approving is a person's click; the route records it and refuses an agent.
import { useT } from '@buffcore/i18n/react';
import { useState } from 'react';
import { Button } from '../../components/Button.tsx';
import { captionText } from '../../components/styles.ts';
import { PrototypeComp } from '../studio/loop/PrototypeComp.tsx';
import type { CompSlot } from '../studio/loop/PrototypePage.tsx';
import { useDesignApproval } from '../studio/loop/useDesignApproval.ts';
import { type CompReads, usePrototypeComp } from './prototype-comp.ts';

export function useServedComp(
  reads: CompReads | undefined,
  needsRight?: 'approve',
): CompSlot | undefined {
  const t = useT();
  const { reply, pictures, reload } = usePrototypeComp(reads);
  const signing = useDesignApproval(`comp:${reply?.fingerprint ?? ''}`);
  const [opened, setOpened] = useState(false);
  if (!reads || !reply?.screens.length) return undefined;
  const open = !reply.approved || opened;
  const view = (
    <PrototypeComp
      surface={reply.surface}
      width={reply.width}
      screens={reply.screens.map((screen) => ({
        key: screen.key,
        title: screen.title,
        light: screen.light && pictures[screen.light],
        dark: screen.dark && pictures[screen.dark],
      }))}
      references={reply.references.map((name) => (name ? pictures[name] : undefined))}
      approved={reply.approved}
      approvedBy={reply.approval?.signatures[0]?.by}
      why={reply.approvalRefusal}
      needsRight={needsRight}
      result={signing.result}
      onApprove={
        reply.fingerprint
          ? () =>
              void signing.approve(async () => {
                const answer = await reads.approve(reply.fingerprint as string);
                reload();
                return answer;
              })
          : undefined
      }
      onClose={reply.approved ? () => setOpened(false) : undefined}
    />
  );
  const summary = reply.approved && !opened && (
    <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 'var(--space-3)' }}>
      <span style={captionText}>{t('studio.comp.approved')}</span>
      <Button variant="secondary" size="lg" onClick={() => setOpened(true)}>
        {t('studio.comp.open')}
      </Button>
    </div>
  );
  return { open, view, summary: summary || undefined };
}
