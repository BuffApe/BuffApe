import { type ChangePlaces, canApprovePlaces, type Viewer } from '@buffcore/contracts/workbench';
import { useT } from '@buffcore/i18n/react';
import { Banner } from '../../components/Banner.tsx';
import { Chip } from '../../components/Chip.tsx';
import { DesignApprove } from '../studio/loop/DesignApprove.tsx';
import { useDesignApproval } from '../studio/loop/useDesignApproval.ts';
import { D, Row, Stack, useTx } from '../studio/work/parts.tsx';
import type { StudioActions } from './actions.ts';

export function WorkPlacesApproval({
  id,
  title,
  places,
  viewer,
  approve,
}: {
  id: string;
  title: string;
  places: ChangePlaces;
  viewer?: Viewer;
  approve?: StudioActions['approvePlaces'];
}) {
  const t = useT();
  const tx = useTx();
  const signing = useDesignApproval(`${id}:${places.revision}`);
  const allowed = canApprovePlaces(viewer);
  const why = !allowed
    ? t('studio.work.places.person')
    : places.signerAllowed === false
      ? t('studio.work.places.signer')
      : approve
        ? undefined
        : t('studio.loop.planning.why.unavailable');
  return (
    <Banner
      tone="neutral"
      icon="shield-check"
      title={tx('studio.work.places.title', { id, title })}
    >
      <Stack gap="var(--space-2)" style={{ overflowWrap: 'anywhere', justifyItems: 'start' }}>
        {places.grants
          .filter(({ approved }) => !approved)
          .map(({ extension, package: name, reads, host }) => (
            <Stack key={`${extension}@${host}`} gap="var(--space-1)">
              {tx('places.pair', { extension, host })}
              <D>{name}</D>
              <Row>
                {t(reads.length ? 'studio.work.places.reads' : 'studio.work.places.noReads')}
                {[...new Set(reads)].map((field) => (
                  <Chip key={field} size="sm" style={{ whiteSpace: 'normal' }}>
                    <D>{field}</D>
                  </Chip>
                ))}
              </Row>
            </Stack>
          ))}
        <DesignApprove
          label={t('studio.work.places.approve')}
          why={why}
          result={signing.result}
          onClick={
            !why && approve
              ? () => void signing.approve(() => approve(id, places.revision))
              : undefined
          }
        />
      </Stack>
    </Banner>
  );
}
