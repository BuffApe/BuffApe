// The showcase of what the console tells the operator: banners, the audit line, loading, empty and
// error states, and its two overlays (shown open).
import { useT } from '@buffcore/i18n/react';
import { AuditLine } from '../components/AuditLine.tsx';
import { Banner } from '../components/Banner.tsx';
import { Button } from '../components/Button.tsx';
import { ConfirmDialog } from '../components/ConfirmDialog.tsx';
import { Sheet } from '../components/Sheet.tsx';
import { EmptyState, ErrorState, Loading } from '../components/states.tsx';
import { TextField } from '../components/TextField.tsx';
import { Board, State, tap } from './board.tsx';

const TONES = ['info', 'success', 'attention', 'error', 'neutral'] as const;

export function BannerShowcase() {
  const t = useT();
  return (
    <Board name="Banner">
      {TONES.map((tone) => (
        <State key={tone} label={t(`admin.showcase.tone.${tone}`)} wide>
          <Banner tone={tone} title={t('admin.showcase.sample.bannerTitle')}>
            {t('admin.showcase.sample.bannerText')}
          </Banner>
        </State>
      ))}
      <State label={t('admin.showcase.state.actionDismiss')} wide>
        <Banner
          tone="attention"
          action={<Button size="sm">{t('admin.showcase.sample.fix')}</Button>}
          onDismiss={tap}
        >
          {t('admin.showcase.sample.bannerText')}
        </Banner>
      </State>
    </Board>
  );
}

export function AuditLineShowcase() {
  const t = useT();
  return (
    <Board name="AuditLine">
      <State label={t('admin.showcase.state.default')} wide>
        <AuditLine />
      </State>
      <State label={t('admin.showcase.state.ownWords')} wide>
        <AuditLine>{t('admin.showcase.sample.auditText')}</AuditLine>
      </State>
    </Board>
  );
}

export function StatesShowcase() {
  const t = useT();
  return (
    <Board name="Loading · EmptyState · ErrorState">
      <State label={t('admin.showcase.state.loading')} wide>
        <Loading />
      </State>
      <State label={t('admin.showcase.state.empty')} wide>
        <EmptyState icon="inbox" title={t('admin.showcase.sample.emptyTitle')}>
          {t('admin.showcase.sample.emptyText')}
        </EmptyState>
      </State>
      <State label={t('admin.showcase.state.error')} wide>
        <ErrorState error={new TypeError('offline')} onRetry={tap} />
      </State>
    </Board>
  );
}

export function SheetShowcase() {
  const t = useT();
  return (
    <Board name="Sheet">
      <Sheet
        title={t('admin.showcase.sample.sheetTitle')}
        onClose={tap}
        footer={
          <>
            <Button variant="secondary">{t('admin.showcase.sample.cancel')}</Button>
            <Button>{t('admin.showcase.sample.save')}</Button>
          </>
        }
      >
        <TextField label={t('admin.showcase.sample.name')} value="Ada" onChange={tap} />
      </Sheet>
    </Board>
  );
}

export function ConfirmDialogShowcase() {
  const t = useT();
  return (
    <Board name="ConfirmDialog">
      <ConfirmDialog
        title={t('admin.showcase.sample.confirmTitle')}
        changes={[t('admin.showcase.sample.change1'), t('admin.showcase.sample.change2')]}
        undo={t('admin.showcase.sample.undo')}
        ok={t('admin.showcase.sample.delete')}
        danger
        error={t('admin.showcase.sample.confirmError')}
        onOk={tap}
        onCancel={tap}
      />
    </Board>
  );
}
