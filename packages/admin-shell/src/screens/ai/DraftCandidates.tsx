// A draft's candidates: the one to three models it may run, in order, each with its price, what
// a call costs on it and how fast it answers; then the catalog's other models to add. A model this
// purpose can't use shows disabled, with the reason (its provider isn't cleared for the class, it
// has no key, it can't call tools). A view.
import { useT } from '@buffcore/i18n/react';
import { Badge } from '../../components/Badge.tsx';
import { Button } from '../../components/Button.tsx';
import { type DataCell, DataList } from '../../components/DataList.tsx';
import { IconButton } from '../../components/IconButton.tsx';
import { captionText } from '../../components/styles.ts';
import { useFormat } from '../../hooks.ts';
import { Section } from '../people/Section.tsx';
import { ModelName, Stack } from './ProfileBits.tsx';
import type { Candidate, CatalogModel, PurposeClass } from './profile-types.ts';

/** A profile lists at most this many candidates. */
export const MAX_CANDIDATES = 3;

export interface DraftCandidatesProps {
  candidates: readonly Candidate[];
  /** The model catalog for this purpose: prices, times, and why a model can't be used. */
  catalog: readonly CatalogModel[];
  cls: PurposeClass;
  onChange: (candidates: Candidate[]) => void;
}

const same = (a: Candidate) => (b: Candidate) => a.provider === b.provider && a.model === b.model;

/** Price, cost per call and time cells, the same in both lists. */
function useModelCells() {
  const t = useT();
  const f = useFormat();
  const none = t('admin.common.none');
  const usd = (n: number) => f.microUsd(Math.round(n * 1_000_000));
  return (m: CatalogModel | undefined): DataCell[] => [
    {
      v: m ? m.inputUsdPerM : '',
      el: m
        ? t('admin.ai.profiles.price', { input: usd(m.inputUsdPerM), output: usd(m.outputUsdPerM) })
        : none,
    },
    {
      v: m?.perCallMicroUsd ?? '',
      el: m?.perCallMicroUsd != null ? f.microUsd(m.perCallMicroUsd) : none,
    },
    { v: m?.p50Ms ?? '', el: m?.p50Ms != null ? f.ms(m.p50Ms) : none },
  ];
}

export function DraftCandidates({ candidates, catalog, cls, onChange }: DraftCandidatesProps) {
  const t = useT();
  const cells = useModelCells();
  const caption = { ...captionText, fontWeight: 'var(--weight-regular)' };
  const full = candidates.length >= MAX_CANDIDATES;
  const others = catalog.filter((m) => !candidates.some(same(m)));
  const move = (from: number, to: number) => {
    const next = [...candidates];
    const [c] = next.splice(from, 1);
    if (c) next.splice(to, 0, c);
    onChange(next);
  };
  const priceCols = [
    { k: t('admin.ai.profiles.priceCol'), w: 'minmax(0,1.3fr)' },
    { k: t('admin.ai.profiles.perCall'), end: true, w: 'minmax(0,0.8fr)' },
    { k: t('admin.ai.totals.p50'), end: true, w: 'minmax(0,0.7fr)' },
  ];
  const why = (m: CatalogModel) =>
    m.problem
      ? t(`admin.ai.profiles.problem.${m.problem}`, { provider: m.provider, class: cls.key })
      : full
        ? t('admin.ai.profiles.full', { n: MAX_CANDIDATES })
        : null;
  return (
    <>
      <Section
        title={t('admin.ai.profiles.candidateCount', { n: candidates.length, max: MAX_CANDIDATES })}
      >
        <DataList
          label={t('admin.ai.profiles.candidatesLabel')}
          dense
          cols={[
            { k: t('admin.ai.cols.model'), w: 'minmax(0,1.6fr)' },
            ...priceCols,
            { k: t('admin.ai.profiles.order'), end: true, w: 'minmax(0,1fr)' },
          ]}
          rows={candidates.map((c, i) => {
            const m = catalog.find(same(c));
            return {
              id: `${c.provider}/${c.model}`,
              cells: [
                {
                  v: c.model,
                  el: (
                    <Stack>
                      <ModelName candidate={c} order={i + 1} />
                      {m?.developmentOnly && (
                        <span>
                          <Badge tone="attention">{t('admin.ai.profiles.developmentOnly')}</Badge>
                        </span>
                      )}
                    </Stack>
                  ),
                },
                ...cells(m),
                {
                  el: (
                    <span style={{ display: 'inline-flex', gap: 'var(--space-1)' }}>
                      <IconButton
                        icon="chevron-up"
                        size="sm"
                        label={t('admin.ai.profiles.up', { model: c.model })}
                        disabled={i === 0}
                        onClick={() => move(i, i - 1)}
                      />
                      <IconButton
                        icon="chevron-down"
                        size="sm"
                        label={t('admin.ai.profiles.down', { model: c.model })}
                        disabled={i === candidates.length - 1}
                        onClick={() => move(i, i + 1)}
                      />
                      <IconButton
                        icon="x"
                        size="sm"
                        label={t('admin.ai.profiles.remove', { model: c.model })}
                        disabled={candidates.length === 1}
                        onClick={() => onChange(candidates.filter((x) => !same(c)(x)))}
                      />
                    </span>
                  ),
                },
              ],
            };
          })}
        />
      </Section>
      <Section title={t('admin.ai.profiles.add')}>
        {full && <span style={caption}>{t('admin.ai.profiles.full', { n: MAX_CANDIDATES })}</span>}
        <DataList
          label={t('admin.ai.profiles.catalogLabel')}
          dense
          cols={[
            { k: t('admin.ai.cols.model'), w: 'minmax(0,1.6fr)' },
            ...priceCols,
            { k: t('admin.ai.profiles.addCol'), end: true, w: 'minmax(0,1fr)' },
          ]}
          rows={others.map((m) => {
            const reason = why(m);
            return {
              id: `${m.provider}/${m.model}`,
              cells: [
                {
                  v: m.model,
                  el: (
                    <Stack>
                      <ModelName candidate={m} />
                      {m.problem && <span style={caption}>{reason}</span>}
                    </Stack>
                  ),
                },
                ...cells(m),
                {
                  el: (
                    <Button
                      size="sm"
                      variant="secondary"
                      icon="plus"
                      disabled={reason !== null}
                      aria-label={t('admin.ai.profiles.addLabel', { model: m.model })}
                      {...(reason ? { title: reason } : {})}
                      onClick={() =>
                        onChange([...candidates, { provider: m.provider, model: m.model }])
                      }
                    >
                      {t('admin.ai.profiles.addAction')}
                    </Button>
                  ),
                },
              ],
            };
          })}
          empty={t('admin.ai.profiles.catalogEmpty')}
        />
      </Section>
    </>
  );
}
