import { REPORT_TEXT_MAX, REPORTS_PER_HOUR } from '@buffcore/contracts/inbox';
import { useT } from '@buffcore/i18n/react';
import { Banner, Button, OptionList, Sheet, Text, TextField, useTextDir } from '@buffcore/ui';

export interface ReportProblemSheetProps {
  /** The product's categories (`GET /v1/reports/categories`), each named `shell.reports.category.<key>`. */
  categories: readonly string[];
  category: string;
  onCategory: (key: string) => void;
  text: string;
  onText: (value: string) => void;
  /** Send it (`POST /v1/reports`). */
  onSend: () => void;
  onClose: () => void;
  busy?: boolean;
  /** It went: the thanks, with Done. */
  sent?: boolean;
  /** `tooMany`: the hour's reports are used up (429 `too_many_reports`). `failed`: it didn't reach us. */
  error?: 'tooMany' | 'failed';
}

/**
 * "Report a problem", as a sheet over any screen: a category (shown only when the product has more
 * than one), what happened, and Send. Then the thanks. The words never leave the request.
 */
export function ReportProblemSheet(props: ReportProblemSheetProps) {
  const { categories, category, text, busy = false, sent = false, error } = props;
  const t = useT();
  const textDir = useTextDir();
  const ready = text.trim().length > 0 && text.length <= REPORT_TEXT_MAX && Boolean(category);
  if (sent) {
    return (
      <Sheet
        title={t('shell.reports.sentTitle')}
        onClose={props.onClose}
        closeLabel={t('shell.reports.done')}
        closeButton={false}
        footer={<Button onPress={props.onClose}>{t('shell.reports.done')}</Button>}
      >
        <Text {...textDir}>{t('shell.reports.sent')}</Text>
      </Sheet>
    );
  }
  return (
    <Sheet
      title={t('shell.reports.title')}
      onClose={props.onClose}
      closeLabel={t('shell.reports.cancel')}
      closeButton={false}
      footer={
        <>
          <Button variant="ghost" onPress={props.onClose} disabled={busy}>
            {t('shell.reports.cancel')}
          </Button>
          <Button onPress={props.onSend} loading={busy} disabled={!ready}>
            {t('shell.reports.send')}
          </Button>
        </>
      }
    >
      {error ? (
        <Banner tone="attention">{t(`shell.reports.${error}`, { max: REPORTS_PER_HOUR })}</Banner>
      ) : null}
      <Text {...textDir} color="text-muted">
        {t('shell.reports.intro')}
      </Text>
      {categories.length > 1 ? (
        <>
          <Text {...textDir} weight="semibold">
            {t('shell.reports.category')}
          </Text>
          <OptionList
            label={t('shell.reports.category')}
            options={categories.map((id) => ({ id, label: t(`shell.reports.category.${id}`) }))}
            selected={category}
            onSelect={props.onCategory}
          />
        </>
      ) : null}
      <TextField
        label={t('shell.reports.text')}
        help={t('shell.reports.textHelp', { max: REPORT_TEXT_MAX })}
        value={text}
        onChange={props.onText}
        multiline
        rows={5}
        disabled={busy}
        autoFocus
      />
    </Sheet>
  );
}
