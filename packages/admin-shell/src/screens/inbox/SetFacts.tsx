// What a content set is: its kind, language, state, size and dates. A view.
import type { ContentSetDetail, ContentSetState } from '@buffcore/contracts/content';
import { useT } from '@buffcore/i18n/react';
import type { ContentKindView } from '../../admin-context.ts';
import { Badge } from '../../components/Badge.tsx';
import { KV } from '../../components/KV.tsx';
import { Panel } from '../../components/Panel.tsx';
import { monoText } from '../../components/styles.ts';
import type { Tone } from '../../components/tone.ts';
import { useFormat } from '../../hooks.ts';
import type { Names } from './labels.ts';

const STATE_TONE: Record<ContentSetState, Tone> = {
  drafting: 'neutral',
  qa: 'attention',
  in_review: 'attention',
  published: 'success',
  rolled_back: 'neutral',
};

export function SetStateBadge({ state }: { state: ContentSetState }) {
  const t = useT();
  return <Badge tone={STATE_TONE[state]}>{t(`admin.inbox.set.state.${state}`)}</Badge>;
}

export interface SetFactsProps {
  set: ContentSetDetail;
  kinds: Readonly<Record<string, ContentKindView>>;
  names: Names;
}

export function SetFacts({ set, kinds, names }: SetFactsProps) {
  const t = useT();
  const f = useFormat();
  const kind = kinds[set.kind];
  const who = (id: string) => names[id] ?? id;
  const row = (label: string, value: string | null | undefined) =>
    value ? [[label, value] as const] : [];
  return (
    <Panel>
      <KV
        items={[
          [
            t('admin.inbox.field.displayId'),
            <span key="id" style={monoText}>
              {set.displayId}
            </span>,
          ],
          [t('admin.inbox.field.kind'), kind ? t(kind.label) : set.kind],
          ...row(t('admin.inbox.field.language'), set.locale && f.language(set.locale)),
          [t('admin.inbox.field.status'), <SetStateBadge key="state" state={set.state} />],
          [t('admin.inbox.set.items'), f.number(set.versions.length)],
          [
            t('admin.inbox.field.created'),
            t('admin.inbox.set.createdBy', {
              date: f.dateTime(set.createdAt),
              by: who(set.createdBy),
            }),
          ],
          ...row(
            t('admin.inbox.set.published'),
            set.publishedAt &&
              (set.approvedBy
                ? t('admin.inbox.set.approvedBy', {
                    date: f.dateTime(set.publishedAt),
                    by: who(set.approvedBy),
                  })
                : f.dateTime(set.publishedAt)),
          ),
          ...row(t('admin.inbox.set.note'), set.note),
        ]}
      />
    </Panel>
  );
}
