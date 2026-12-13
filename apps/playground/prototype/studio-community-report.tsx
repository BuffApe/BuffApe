// Draft C9: the report sheet, everything visible before Send, and what follows Send: the thank-you
// with the number, or the report queued while offline.
import { Banner } from '../../../packages/admin-shell/src/components/Banner.tsx';
import { Button } from '../../../packages/admin-shell/src/components/Button.tsx';
import { Choice } from '../../../packages/admin-shell/src/components/Choice.tsx';
import { Sheet } from '../../../packages/admin-shell/src/components/Sheet.tsx';
import { Switch } from '../../../packages/admin-shell/src/components/Switch.tsx';
import { bodyText, captionText } from '../../../packages/admin-shell/src/components/styles.ts';
import { TextArea } from '../../../packages/admin-shell/src/components/TextArea.tsx';
import { TextField } from '../../../packages/admin-shell/src/components/TextField.tsx';
import type { StudioCommunityProps } from './studio-community-data.ts';
import {
  CapturedTab,
  DetailsList,
  LastTurn,
  PastePicture,
} from './studio-community-report-parts.tsx';
import { useCommunityT } from './studio-community-words.ts';

const tap = () => {};

export type ReportMoment = 'picture' | 'paste' | 'details' | 'turn' | 'offline' | 'thanks';

export function ReportSheet({
  moment,
  report,
  agent,
  email,
}: {
  moment: ReportMoment;
  report: StudioCommunityProps['report'];
  agent: string;
  email: string;
}) {
  const t = useCommunityT();
  if (moment === 'offline' || moment === 'thanks') {
    return <AfterSend moment={moment} number={report.number} />;
  }
  const kinds = ['broke', 'confusing', 'idea'] as const;
  return (
    <Sheet
      title={t('community.report.title')}
      onClose={tap}
      manageFocus={false}
      footer={
        <>
          <span style={{ ...captionText, fontWeight: 'var(--weight-regular)', flex: 1 }}>
            {t('community.report.nothing')}
          </span>
          <Button variant="ghost" onClick={tap}>
            {t('community.report.cancel')}
          </Button>
          <Button icon="send" onClick={tap}>
            {t('community.report.send')}
          </Button>
        </>
      }
    >
      <Choice
        label={t('community.report.kind')}
        value="broke"
        options={kinds.map((value) => ({ value, label: t(`community.report.kind.${value}`) }))}
        onChange={tap}
      />
      <TextArea label={t('community.report.what')} value={report.what} onChange={tap} />
      <TextArea label={t('community.report.expected')} value={report.expected} onChange={tap} />
      {moment === 'paste' ? <PastePicture /> : <CapturedTab />}
      <DetailsList details={report.details} open={moment === 'details'} />
      <Switch on={moment === 'turn'} onChange={tap} label={t('community.report.turn')} />
      {moment === 'turn' && <LastTurn turn={report.turn} agent={agent} />}
      <TextField
        label={t('community.report.email')}
        type="email"
        value={email}
        help={t('community.report.email.help')}
        onChange={tap}
      />
    </Sheet>
  );
}

function AfterSend({ moment, number }: { moment: 'offline' | 'thanks'; number: string }) {
  const t = useCommunityT();
  const thanks = moment === 'thanks';
  return (
    <Sheet
      title={t(thanks ? 'community.report.thanks.title' : 'community.report.offline.title')}
      onClose={tap}
      manageFocus={false}
      footer={
        <>
          {thanks && (
            <Button variant="secondary" icon="external-link" onClick={tap}>
              {t('community.report.github')}
            </Button>
          )}
          <Button onClick={tap}>{t('community.report.close')}</Button>
        </>
      }
    >
      {thanks ? (
        <>
          <p style={{ ...bodyText, margin: 0, fontSize: 'var(--font-size-body)' }}>
            {t('community.report.thanks.number', { number })}
          </p>
          <p style={{ ...bodyText, margin: 0 }}>{t('community.report.thanks.note')}</p>
          <p style={{ ...captionText, fontWeight: 'var(--weight-regular)', margin: 0 }}>
            {t('community.report.github.note')}
          </p>
        </>
      ) : (
        <Banner tone="info" icon="clock">
          {t('community.report.offline')}
        </Banner>
      )}
    </Sheet>
  );
}
