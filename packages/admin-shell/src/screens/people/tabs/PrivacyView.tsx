// An account's Privacy tab: export its data, delete it (after a hold that can be cancelled), and
// every export and deletion asked for so far. Exporting, deleting and cancelling ask first and are
// audited; downloading an export is an audited read. A view: props in, UI out.
import { useT } from '@buffcore/i18n/react';
import type { ReactNode } from 'react';
import { Banner } from '../../../components/Banner.tsx';
import { Button } from '../../../components/Button.tsx';
import { Panel } from '../../../components/Panel.tsx';
import { bodyText } from '../../../components/styles.ts';
import { useFormat } from '../../../hooks.ts';
import { Section } from '../Section.tsx';
import { PrivacyRequests } from './PrivacyRequests.tsx';
import { caption, TabBody } from './parts.tsx';
import type { PrivacyRequestRow } from './types.ts';

export interface PrivacyViewProps {
  /** The account's exports and deletions, newest first. */
  requests: readonly PrivacyRequestRow[];
  /** How many days a ready export is kept, and how long a deletion is held (product settings). */
  exportDays: number;
  holdDays: number;
  onExport: () => void;
  onDownload: (row: PrivacyRequestRow) => void;
  onDelete: () => void;
  onCancel: (row: PrivacyRequestRow) => void;
  /** What the last change said. */
  notice?: ReactNode;
  /** Loading or error, shown instead of the page. */
  state?: ReactNode;
  /** The question asked before a change. */
  overlay?: ReactNode;
}

const body = { ...bodyText, margin: 0, color: 'var(--text-body)' } as const;
// Inside the panel's own padding: the button keeps its width.
const panelBody = {
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'flex-start',
  gap: 'var(--space-3)',
} as const;

/** The account's own deletion, while it waits out its hold. */
function HeldBanner({ row, onCancel }: { row: PrivacyRequestRow; onCancel: () => void }) {
  const t = useT();
  const f = useFormat();
  return (
    <Banner
      tone="attention"
      icon="clock"
      title={t('admin.privacy.held.title', { date: row.until ? f.dateTime(row.until) : '' })}
      action={
        <Button variant="secondary" size="sm" icon="undo-2" onClick={onCancel}>
          {t('admin.privacy.cancel')}
        </Button>
      }
    >
      {t('admin.privacy.held.body', { name: row.askedBy })}
    </Banner>
  );
}

export function PrivacyView(props: PrivacyViewProps) {
  const t = useT();
  const { requests, exportDays, holdDays, notice, state, overlay } = props;
  const running = requests.some((r) => r.type === 'export' && r.status === 'running');
  const held = requests.find(
    (r) => r.type === 'delete' && r.about === 'account' && r.status === 'held',
  );
  return (
    <TabBody sub={t('admin.privacy.sub')} notice={notice} overlay={overlay}>
      {state ?? (
        <>
          {held && <HeldBanner row={held} onCancel={() => props.onCancel(held)} />}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 18rem), 1fr))',
              gap: 'var(--space-4)',
            }}
          >
            <Panel title={t('admin.privacy.export.title')}>
              <div style={panelBody}>
                <p style={body}>{t('admin.privacy.export.body', { days: exportDays })}</p>
                <Button
                  variant="secondary"
                  icon="download"
                  disabled={running}
                  onClick={props.onExport}
                >
                  {t('admin.privacy.export.ask')}
                </Button>
                {running && <span style={caption}>{t('admin.privacy.export.running')}</span>}
              </div>
            </Panel>
            <Panel title={t('admin.privacy.delete.title')}>
              <div style={panelBody}>
                <p style={body}>{t('admin.privacy.delete.body', { days: holdDays })}</p>
                <Button variant="danger" icon="trash-2" disabled={!!held} onClick={props.onDelete}>
                  {t('admin.privacy.delete.ask')}
                </Button>
                {held && <span style={caption}>{t('admin.privacy.delete.waiting')}</span>}
              </div>
            </Panel>
          </div>
          <Section title={t('admin.privacy.requests')}>
            <PrivacyRequests
              requests={requests}
              onDownload={props.onDownload}
              onCancel={props.onCancel}
              onExport={props.onExport}
            />
            <span style={caption}>{t('admin.privacy.recorded')}</span>
          </Section>
        </>
      )}
    </TabBody>
  );
}
