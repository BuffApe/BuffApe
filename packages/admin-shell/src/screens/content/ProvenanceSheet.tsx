// Provenance (the console's ProvSheet): where one version came from, in one sheet. The run that
// wrote it (or the person), the profile versions that generated and checked it, its code checks
// and AI QA, whether a person edited it, and who approved its set. Without the `generation`
// feature it shows what the version itself records. A view.
import { useT } from '@buffcore/i18n/react';
import type { ReactNode } from 'react';
import { Button } from '../../components/Button.tsx';
import { KV } from '../../components/KV.tsx';
import { Sheet } from '../../components/Sheet.tsx';
import { captionText, monoText } from '../../components/styles.ts';
import { useFormat } from '../../hooks.ts';
import type { Names } from '../inbox/labels.ts';
import type { Provenance } from './generation-types.ts';
import { ItemQaBlock } from './RunLabels.tsx';

export interface ProvenanceSheetProps {
  provenance: Provenance;
  names: Names;
  /** Opens the run that wrote the version. */
  onOpenRun: (runId: string) => void;
  onClose: () => void;
}

export function ProvenanceSheet({
  provenance: p,
  names,
  onOpenRun,
  onClose,
}: ProvenanceSheetProps) {
  const t = useT();
  const f = useFormat();
  const who = (id: string) => names[id] ?? id;
  const row = (label: string, value: ReactNode) => (value ? [[label, value] as const] : []);
  const flaggedApproved = p.qa?.result === 'flagged' && p.approvedBy;
  return (
    <Sheet
      title={t('admin.generation.provenance.title', { key: p.key, version: p.versionNo })}
      onClose={onClose}
      footer={
        p.run && (
          <Button
            variant="secondary"
            icon="list-checks"
            onClick={() => p.run && onOpenRun(p.run.id)}
          >
            {t('admin.generation.provenance.openRun')}
          </Button>
        )
      }
    >
      <KV
        items={[
          [
            t('admin.generation.provenance.made'),
            p.run ? (
              <span key="run">
                {t('admin.generation.provenance.byRun', { date: f.dateTime(p.createdAt) })}{' '}
                <span style={monoText}>{p.run.displayId}</span>
              </span>
            ) : (
              t('admin.inbox.set.createdBy', {
                date: f.dateTime(p.createdAt),
                by: who(p.createdBy),
              })
            ),
          ],
          ...(p.profiles.length > 0
            ? [
                [
                  t('admin.generation.provenance.profiles'),
                  <span key="profiles" style={{ display: 'flex', flexDirection: 'column' }}>
                    {p.profiles.map((u) => (
                      <span key={`${u.purpose}:${u.version}:${u.provider}:${u.model}`}>
                        <span translate="no" style={monoText}>
                          {u.purpose}
                        </span>{' '}
                        {t('admin.generation.provenance.profile', {
                          version: u.version,
                          model: `${u.provider} · ${u.model}`,
                        })}
                      </span>
                    ))}
                  </span>,
                ] as const,
              ]
            : []),
          // A version a person wrote says so under "Made"; a generated one says if it was edited.
          ...row(
            t('admin.generation.provenance.byHand'),
            p.run &&
              (p.editedByHand
                ? t('admin.generation.provenance.edited')
                : t('admin.generation.provenance.notEdited')),
          ),
          ...row(
            t('admin.generation.provenance.approved'),
            p.approvedBy &&
              p.publishedAt &&
              t('admin.inbox.set.approvedBy', {
                date: f.dateTime(p.publishedAt),
                by: who(p.approvedBy),
              }),
          ),
          ...row(t('admin.content.field.set'), p.set && `${p.set.title} · ${p.set.displayId}`),
        ]}
      />
      {p.qa ? (
        <section style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
          <span style={captionText}>{t('admin.generation.provenance.qa')}</span>
          <ItemQaBlock qa={p.qa} />
          {flaggedApproved && (
            <span style={{ ...captionText, fontWeight: 'var(--weight-regular)' }}>
              {t('admin.generation.provenance.flaggedApproved', { by: who(p.approvedBy ?? '') })}
            </span>
          )}
        </section>
      ) : (
        <span style={{ ...captionText, fontWeight: 'var(--weight-regular)' }}>
          {t('admin.generation.provenance.noQa')}
        </span>
      )}
    </Sheet>
  );
}
