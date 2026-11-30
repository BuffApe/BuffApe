// A purpose's profile history: every version, newest first (the draft, the published one, the
// earlier ones), with its candidates, how it chooses, its instructions and limits, and who
// published it when. Beside it, the purpose's class and the providers it clears. The one action:
// open the draft, or start one; rolling back to the previous version asks first. A view.
import { useT } from '@buffcore/i18n/react';
import type { ReactNode } from 'react';
import { ActionBar } from '../../components/ActionBar.tsx';
import { Button } from '../../components/Button.tsx';
import { DataList } from '../../components/DataList.tsx';
import { KV } from '../../components/KV.tsx';
import { Page } from '../../components/Page.tsx';
import { captionText } from '../../components/styles.ts';
import { useFormat } from '../../hooks.ts';
import { BackButton } from '../content/labels.tsx';
import { Section } from '../people/Section.tsx';
import {
  CandidateList,
  Code,
  ProfileStateBadge,
  Stack,
  TitleCode,
  useProfileWords,
} from './ProfileBits.tsx';
import type { ProfileVersion, PurposeClass, PurposeKind } from './profile-types.ts';

export interface ProfileHistoryViewProps {
  purpose: string;
  class: PurposeClass;
  kind: PurposeKind;
  /** Newest first: the draft (if any), the published version, then the earlier ones. */
  versions: readonly ProfileVersion[];
  onBack: () => void;
  /** Opens the draft, starting one from the published version when there is none. */
  onDraft: () => void;
  /** Publishes the version before the published one again; the container asks first. */
  onRollBack: () => void;
  /** What the last write said (published, rolled back, or why it failed). */
  notice?: ReactNode;
  overlay?: ReactNode;
}

/** The class beside the history: its key, whether it carries a person's data, what it clears. */
export function ClassFacts({ cls, kind }: { cls: PurposeClass; kind?: PurposeKind }) {
  const t = useT();
  const f = useFormat();
  return (
    <Section title={t('admin.ai.profiles.about')}>
      <KV
        items={[
          [t('admin.ai.call.class'), <Code key="c">{cls.key}</Code>],
          ...(kind
            ? [[t('admin.ai.profiles.kindLabel'), t(`admin.ai.profiles.kind.${kind}`)] as const]
            : []),
          [
            t('admin.ai.profiles.cleared'),
            <span key="p" translate="no">
              {f.list(cls.providers)}
            </span>,
          ],
          [
            t('admin.ai.profiles.personalLabel'),
            cls.personal ? t('admin.ai.profiles.personalYes') : t('admin.ai.profiles.personalNo'),
          ],
        ]}
      />
    </Section>
  );
}

export function ProfileHistoryView({
  purpose,
  class: cls,
  kind,
  versions,
  onBack,
  onDraft,
  onRollBack,
  notice,
  overlay,
}: ProfileHistoryViewProps) {
  const t = useT();
  const f = useFormat();
  const words = useProfileWords();
  const caption = { ...captionText, fontWeight: 'var(--weight-regular)' };
  const draft = versions.find((v) => v.state === 'draft');
  const published = versions.find((v) => v.state === 'published');
  // Roll back publishes the version published before this one again.
  const previous = published && versions.find((v) => v.state === 'previous');
  return (
    <Page
      audit={false}
      title={<TitleCode>{purpose}</TitleCode>}
      sub={t('admin.ai.profiles.historySub')}
      actions={<BackButton label={t('admin.ai.profiles.back')} onBack={onBack} />}
      margin={<ClassFacts cls={cls} kind={kind} />}
      actionBar={
        <ActionBar
          secondary={
            previous && (
              <Button variant="secondary" icon="rotate-ccw" onClick={onRollBack}>
                {t('admin.ai.profiles.rollBack.action', { version: previous.version })}
              </Button>
            )
          }
          status={
            published &&
            t('admin.ai.profiles.liveSince', {
              version: published.version,
              date: f.dateTime(published.at),
            })
          }
          primary={
            <Button icon={draft ? 'pencil' : 'plus'} onClick={onDraft}>
              {draft
                ? t('admin.ai.profiles.openDraft', { version: draft.version })
                : t('admin.ai.profiles.newDraft')}
            </Button>
          }
        />
      }
    >
      {notice}
      <Section title={t('admin.ai.profiles.versions')}>
        <DataList
          label={t('admin.ai.profiles.versionsLabel')}
          cols={[
            { k: t('admin.ai.profiles.version'), w: 'minmax(0,1fr)' },
            { k: t('admin.ai.profiles.candidates'), w: 'minmax(0,1.5fr)' },
            { k: t('admin.ai.profiles.choice'), w: 'minmax(0,1.2fr)' },
            { k: t('admin.ai.profiles.instructionsAndLimits'), w: 'minmax(0,1.5fr)' },
            { k: t('admin.ai.profiles.published'), w: 'minmax(0,1.4fr)' },
          ]}
          rows={versions.map((v) => ({
            id: String(v.version),
            cells: [
              {
                v: v.version,
                el: (
                  <Stack>
                    <span>{t('admin.ai.call.version', { version: v.version })}</span>
                    <span>
                      <ProfileStateBadge state={v.state} />
                    </span>
                  </Stack>
                ),
              },
              { v: words.models(v), el: <CandidateList version={v} /> },
              { v: words.choose(v) },
              {
                v: v.instructions,
                el: (
                  <Stack>
                    {t('admin.ai.profiles.instructionsVersion', { version: v.instructions })}
                    <span style={caption}>{words.limits(v.limits)}</span>
                  </Stack>
                ),
              },
              {
                v: v.at,
                el: (
                  <span style={caption}>
                    {t(
                      v.state === 'draft' ? 'admin.ai.profiles.started' : 'admin.ai.profiles.when',
                      {
                        date: f.dateTime(v.at),
                        who: words.who(v.by),
                      },
                    )}
                  </span>
                ),
              },
            ],
          }))}
        />
      </Section>
      {overlay}
    </Page>
  );
}
