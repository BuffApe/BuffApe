// AI › Profiles: each purpose with its class, its published profile (candidates, how one is
// chosen, the version and who published it) and whether a draft waits. A row opens the purpose.
// A view: props in, UI out.
import { useT } from '@buffcore/i18n/react';
import type { ReactNode } from 'react';
import { Badge } from '../../components/Badge.tsx';
import { Chip } from '../../components/Chip.tsx';
import { type DataCell, DataList } from '../../components/DataList.tsx';
import { Page } from '../../components/Page.tsx';
import { captionText } from '../../components/styles.ts';
import { useFormat } from '../../hooks.ts';
import { CandidateList, Code, Stack, useProfileWords } from './ProfileBits.tsx';
import type { ProfileVersion, PurposeRow } from './profile-types.ts';

export interface AiProfilesViewProps {
  purposes: readonly PurposeRow[];
  onOpen: (purpose: string) => void;
  /** Loading or error, shown instead of the list. */
  state?: ReactNode;
}

export function AiProfilesView({ purposes, onOpen, state }: AiProfilesViewProps) {
  const t = useT();
  const f = useFormat();
  const words = useProfileWords();
  const caption = { ...captionText, fontWeight: 'var(--weight-regular)' };
  const draftBadge = <Badge icon="pencil">{t('admin.ai.profiles.state.draft')}</Badge>;
  /** The published version's models, choice, number and who published it when. */
  const publishedCells = (v: ProfileVersion, hasDraft: boolean): DataCell[] => [
    { v: words.models(v), el: <CandidateList version={v} /> },
    { v: words.choose(v) },
    {
      v: v.version,
      sort: v.at,
      el: (
        <Stack>
          <span style={{ display: 'flex', gap: 'var(--space-2)', flexWrap: 'wrap' }}>
            {t('admin.ai.call.version', { version: v.version })}
            {hasDraft && draftBadge}
          </span>
          <span style={caption}>
            {t('admin.ai.profiles.when', { date: f.dateTime(v.at), who: words.who(v.by) })}
          </span>
        </Stack>
      ),
    },
  ];
  /** Nothing published and no starting profile in code: its calls fail. */
  const unpublishedCells = (): DataCell[] => [
    { v: '', el: <span style={caption}>{t('admin.common.none')}</span> },
    { v: '' },
    { v: '', el: <Badge tone="attention">{t('admin.ai.profiles.nonePublished')}</Badge> },
  ];
  return (
    <Page audit={false} title={t('admin.rail.aiProfiles')} sub={t('admin.ai.profiles.sub')}>
      {state ?? (
        <DataList
          label={t('admin.ai.profiles.listLabel')}
          cols={[
            { k: t('admin.ai.cols.purpose'), w: 'minmax(0,1.3fr)' },
            { k: t('admin.ai.call.class'), w: 'minmax(0,1fr)' },
            { k: t('admin.ai.profiles.candidates'), w: 'minmax(0,1.6fr)' },
            { k: t('admin.ai.profiles.choice'), w: 'minmax(0,1.2fr)' },
            { k: t('admin.ai.profiles.published'), w: 'minmax(0,1.4fr)' },
          ]}
          rows={purposes.map((p) => ({
            id: p.purpose,
            cells: [
              {
                v: p.purpose,
                el: (
                  <Stack>
                    <Code>{p.purpose}</Code>
                    <span style={caption}>{t(`admin.ai.profiles.kind.${p.kind}`)}</span>
                  </Stack>
                ),
              },
              {
                v: p.class,
                el: (
                  <Stack>
                    <Code>{p.class}</Code>
                    {p.personal && (
                      <span>
                        <Chip size="sm" tone="info" icon="lock">
                          {t('admin.ai.profiles.personal')}
                        </Chip>
                      </span>
                    )}
                  </Stack>
                ),
              },
              ...(p.published ? publishedCells(p.published, p.hasDraft) : unpublishedCells()),
            ],
          }))}
          onRow={(r) => onOpen(r.id)}
          empty={t('admin.ai.profiles.empty')}
        />
      )}
    </Page>
  );
}
