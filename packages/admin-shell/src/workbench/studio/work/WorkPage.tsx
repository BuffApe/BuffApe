import { useLocale, useT } from '@buffcore/i18n/react';
import { type ReactNode, type Ref, useId } from 'react';
import { Button } from '../../../components/Button.tsx';
import { bodyText } from '../../../components/styles.ts';
import { useNarrow } from '../../../use-narrow.ts';
import { NARROW_BELOW } from '../frame/layout.ts';
import { Place, WithHostSide } from '../frame/Place.tsx';
import { Board } from './Board.tsx';
import type { WorkCallbacks, WorkPlan, WorkUi } from './types.ts';
import { WorkToolbar } from './WorkToolbar.tsx';

export const initialWorkUi: WorkUi = { mode: 'list', filters: { query: '' }, open: {}, full: {} };

interface Props extends WorkCallbacks {
  plan: WorkPlan;
  ui: WorkUi;
  onUi: (ui: WorkUi) => void;
  selected?: string;
  approval?: (change: string, narrow: boolean, version: number) => ReactNode;
  build?: (change: WorkPlan['changes'][number]) => ReactNode;
  unavailable?: boolean;
  detail?: ReactNode;
  footer?: ReactNode;
  scrollRef?: Ref<HTMLDivElement>;
  onScroll?: (offset: number) => void;
}

/** The current list or roadmap, using the same change rows in every view. */
export function WorkPage({
  plan,
  ui,
  onUi,
  unavailable,
  detail,
  footer,
  scrollRef,
  onScroll,
  ...rows
}: Props) {
  const t = useT();
  const { locale } = useLocale();
  const narrow = useNarrow(NARROW_BELOW);
  const searchId = useId();
  const { filters } = ui;
  const query = filters.query.trim().toLocaleLowerCase(locale);
  const filtering =
    Boolean(query) || filters.milestone !== undefined || filters.journey !== undefined;
  const changes = plan.changes.filter(
    ({ card, milestone, journey }) =>
      (filters.milestone === undefined || filters.milestone === milestone) &&
      (filters.journey === undefined || filters.journey === journey) &&
      (!query ||
        card.name.toLocaleLowerCase(locale).includes(query) ||
        card.id.toLowerCase().includes(query)),
  );
  const titles = new Map(plan.changes.map(({ card }) => [card.id, card.name]));
  return (
    <div
      data-work-scroll
      ref={scrollRef}
      onScroll={(event) => onScroll?.(event.currentTarget.scrollTop)}
      style={{ blockSize: '100%', minBlockSize: 0, overflow: 'auto' }}
    >
      <div
        data-work-page
        style={{
          display: 'grid',
          gap: 'var(--space-4)',
          padding: narrow ? 'var(--space-5) var(--space-4)' : 'var(--space-8)',
        }}
      >
        <header style={{ display: 'grid', gap: 'var(--space-2)' }}>
          <h1
            style={{
              margin: 0,
              fontFamily: 'var(--font-display)',
              fontSize: 'var(--font-size-heading-3)',
              lineHeight: 'var(--line-height-heading-3)',
              fontWeight: 'var(--weight-heading)',
              letterSpacing: 'var(--tracking-tight)',
              color: 'var(--text-strong)',
            }}
          >
            {t('studio.frame.page.work')}
          </h1>
          <p
            style={{
              margin: 0,
              fontSize: 'var(--font-size-body)',
              lineHeight: 'var(--line-height-body)',
              color: 'var(--text-muted)',
              maxWidth: '64ch',
            }}
          >
            {t('studio.work.intro')}
          </p>
        </header>
        <Place id="tabs:work" />
        <WithHostSide id="side:work">
          {detail}
          {(plan.changes.length > 3 || filtering) && (
            <WorkToolbar {...{ plan, ui, onUi, narrow, searchId }} />
          )}
          {changes.length ? (
            <Board {...{ plan, changes, ui, onUi, narrow, titles, ...rows }} />
          ) : (
            <div style={{ display: 'grid', justifyItems: 'start', gap: 'var(--space-2)' }}>
              <p role="status" style={{ ...bodyText, margin: 0, color: 'var(--text-muted)' }}>
                {t(
                  filtering
                    ? 'studio.work.noMatches'
                    : unavailable
                      ? 'admin.status.unknown'
                      : 'studio.work.empty',
                )}
              </p>
              {filtering && (
                <Button
                  variant="secondary"
                  onClick={(event) => {
                    onUi({ ...ui, filters: initialWorkUi.filters });
                    event.currentTarget.ownerDocument.getElementById(searchId)?.focus();
                  }}
                >
                  {t('studio.work.clearFilters')}
                </Button>
              )}
            </div>
          )}
          {footer}
        </WithHostSide>
      </div>
    </div>
  );
}
