// Content › Translations: how much of each offered language is translated, in strings (as
// `ape i18n check` counts them) and in content (variants missing or behind their source), and
// one language's gaps. Strings are translated in development (`ape i18n translate`); content in
// Content. Views: props in, UI out.
import { useT } from '@buffcore/i18n/react';
import type { ReactNode } from 'react';
import { Badge } from '../../components/Badge.tsx';
import { Button } from '../../components/Button.tsx';
import { DataList } from '../../components/DataList.tsx';
import { Meter } from '../../components/Meter.tsx';
import { Page } from '../../components/Page.tsx';
import { captionText, monoText } from '../../components/styles.ts';
import { useFormat } from '../../hooks.ts';
import type { LanguageCoverage, LanguageGaps } from './translations-types.ts';

const caption = { ...captionText, fontWeight: 'var(--weight-regular)' } as const;
const stack = {
  display: 'flex',
  flexDirection: 'column',
  gap: 'var(--space-1)',
  minWidth: 0,
} as const;

/** How much is there as a meter, with the count and what is not there yet. */
function Coverage({ done, total, gaps }: { done: number; total: number; gaps: string[] }) {
  const t = useT();
  const f = useFormat();
  const label = gaps.length
    ? t('admin.translations.ofGaps', {
        done: f.number(done),
        total: f.number(total),
        gaps: f.list(gaps),
      })
    : t('admin.translations.all', { total: f.number(total) });
  return (
    <span style={stack}>
      <Meter value={done} max={total} label={label} />
      <span style={caption}>{label}</span>
    </span>
  );
}

function useGapWords() {
  const t = useT();
  return {
    strings: (c: LanguageCoverage) =>
      c.strings.missing ? [t('admin.translations.missing', { count: c.strings.missing })] : [],
    content: (c: LanguageCoverage) => [
      ...(c.content.missing ? [t('admin.translations.missing', { count: c.content.missing })] : []),
      ...(c.content.outdated
        ? [t('admin.translations.outdated', { count: c.content.outdated })]
        : []),
    ],
  };
}

export interface TranslationsViewProps {
  /** The source first, then each language the product offers. */
  languages: readonly LanguageCoverage[];
  onOpen: (locale: string) => void;
  /** Loading or error, shown instead of the list. */
  state?: ReactNode;
}

export function TranslationsView({ languages, onOpen, state }: TranslationsViewProps) {
  const t = useT();
  const f = useFormat();
  const gaps = useGapWords();
  const share = (total: number, missing: number) => (total ? (total - missing) / total : 1);
  return (
    <Page
      audit={false}
      title={t('admin.rail.contentTranslations')}
      sub={t('admin.translations.sub')}
    >
      {state ?? (
        <DataList
          label={t('admin.rail.contentTranslations')}
          cols={[
            { k: t('admin.translations.cols.language'), w: 'minmax(0,1.2fr)' },
            { k: t('admin.translations.cols.strings'), w: 'minmax(0,1.6fr)' },
            { k: t('admin.translations.cols.content'), w: 'minmax(0,1.6fr)' },
          ]}
          rows={languages.map((c) => ({
            id: c.locale,
            cells: [
              {
                v: f.language(c.locale),
                el: (
                  <span style={stack}>
                    <span style={{ color: 'var(--text-strong)' }}>{f.language(c.locale)}</span>
                    {c.source && (
                      <span>
                        <Badge>{t('admin.translations.source')}</Badge>
                      </span>
                    )}
                  </span>
                ),
              },
              {
                v: share(c.strings.total, c.strings.missing),
                el: (
                  <Coverage
                    done={c.strings.total - c.strings.missing}
                    total={c.strings.total}
                    gaps={gaps.strings(c)}
                  />
                ),
              },
              {
                v: share(c.content.total, c.content.missing + c.content.outdated),
                el: (
                  <Coverage
                    done={c.content.total - c.content.missing - c.content.outdated}
                    total={c.content.total}
                    gaps={gaps.content(c)}
                  />
                ),
              },
            ],
          }))}
          empty={t('admin.translations.onlySource')}
          onRow={(row) => {
            const c = languages.find((x) => x.locale === row.id);
            if (c && !c.source) onOpen(c.locale);
          }}
        />
      )}
      <span style={caption}>{t('admin.translations.how')}</span>
    </Page>
  );
}

export interface LanguageGapsViewProps extends LanguageGaps {
  onBack: () => void;
  onOpenItem: (id: string) => void;
}

export function LanguageGapsView({
  coverage,
  strings,
  content,
  onBack,
  onOpenItem,
}: LanguageGapsViewProps) {
  const t = useT();
  const f = useFormat();
  const language = f.language(coverage.locale);
  return (
    <Page
      audit={false}
      title={language}
      sub={t('admin.translations.gapsSub', { language })}
      actions={
        <Button variant="ghost" icon="arrow-left" onClick={onBack}>
          {t('admin.translations.back')}
        </Button>
      }
    >
      <DataList
        label={t('admin.translations.stringsMissing')}
        cols={[
          { k: t('admin.translations.stringsMissing'), w: 'minmax(0,1.4fr)' },
          { k: t('admin.translations.cols.english'), w: 'minmax(0,2fr)' },
        ]}
        rows={strings.map((s) => ({
          id: s.key,
          cells: [
            {
              v: s.key,
              el: (
                <span style={stack}>
                  <span translate="no" style={{ ...monoText, color: 'var(--text-strong)' }}>
                    {s.key}
                  </span>
                </span>
              ),
            },
            { v: s.english ?? '—' },
          ],
        }))}
        empty={t('admin.translations.noStrings', { language })}
      />
      <span style={caption}>
        {t('admin.translations.translateStrings', { locale: coverage.locale })}
      </span>
      <DataList
        label={t('admin.translations.contentGaps')}
        cols={[
          { k: t('admin.translations.contentGaps'), w: 'minmax(0,1.4fr)' },
          { k: t('admin.translations.cols.state'), w: 'minmax(0,2fr)' },
        ]}
        rows={content.map((c) => ({
          id: c.id,
          cells: [
            {
              v: c.key,
              el: (
                <span style={stack}>
                  <span translate="no" style={{ ...monoText, color: 'var(--text-strong)' }}>
                    {c.key}
                  </span>
                  <span style={caption}>{c.kind}</span>
                </span>
              ),
            },
            {
              v: c.state,
              el: (
                <Badge tone="attention" icon={c.state === 'missing' ? 'plus' : 'clock'}>
                  {t(`admin.translations.state.${c.state}`)}
                </Badge>
              ),
            },
          ],
        }))}
        onRow={(row) => onOpenItem(row.id)}
        empty={t('admin.translations.noContent', { language })}
      />
    </Page>
  );
}
