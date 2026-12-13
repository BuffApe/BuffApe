// The report sheet (C9), a view: everything that would go is on it before Send. After Send it
// shows the number and "Also post on GitHub", or that the report waits on this computer.
import type { ReportDetail, ReportKind, ReportResult } from '@buffcore/contracts/workbench';
import { useT } from '@buffcore/i18n/react';
import { Banner } from '../../../components/Banner.tsx';
import { Button } from '../../../components/Button.tsx';
import { Choice } from '../../../components/Choice.tsx';
import { Sheet } from '../../../components/Sheet.tsx';
import { Switch } from '../../../components/Switch.tsx';
import { bodyText, captionText } from '../../../components/styles.ts';
import { TextArea } from '../../../components/TextArea.tsx';
import { TextField } from '../../../components/TextField.tsx';
import { DetailsList, LastTurn, PastePicture, ReportPicture } from './ReportParts.tsx';
import type { HideBox } from './report-picture.ts';

export interface ReportSheetProps {
  kind: ReportKind;
  what: string;
  expected: string;
  email: string;
  picture: { src: string; boxes: readonly HideBox[] } | null;
  pasteRefused: boolean;
  details: readonly ReportDetail[];
  lastTurn: boolean;
  /** The agent's name, for "… answered". */
  agent: string;
  discussions: string | null;
  /** A notice above the footer: a failure, or details that changed since they were shown. */
  notice?: string;
  busy: boolean;
  /** Usage sharing was on when drafted: the install ID goes with the report. */
  install?: boolean;
  onKind: (kind: ReportKind) => void;
  onWhat: (text: string) => void;
  onExpected: (text: string) => void;
  onEmail: (text: string) => void;
  onBox: (box: HideBox) => void;
  onRemovePicture: () => void;
  onFile: (file: File) => void;
  onRemove: (key: string) => void;
  onLastTurn: (on: boolean) => void;
  onSend: () => void;
  onClose: () => void;
}

const KINDS = ['broke', 'confusing', 'idea'] as const;

export function ReportSheet(props: ReportSheetProps) {
  const t = useT();
  const { kind, picture, details, discussions } = props;
  const idea = kind === 'idea';
  const turn = details.find((d) => d.key === 'turn' && !d.removed);
  const ready = !!props.what.trim() && !!props.expected.trim() && !props.busy;
  return (
    <Sheet
      title={t('studio.report.title')}
      onClose={props.onClose}
      footer={
        <>
          <span style={{ ...captionText, fontWeight: 'var(--weight-regular)', flex: 1 }}>
            {t('studio.report.nothing')}
          </span>
          <Button variant="ghost" disabled={props.busy} onClick={props.onClose}>
            {t('studio.report.cancel')}
          </Button>
          {!idea && (
            <Button icon="send" disabled={!ready} onClick={props.onSend}>
              {t('studio.report.send')}
            </Button>
          )}
        </>
      }
    >
      <Choice
        label={t('studio.report.kind')}
        value={kind}
        options={KINDS.map((value) => ({ value, label: t(`studio.report.kind.${value}`) }))}
        onChange={(value) => props.onKind(value as ReportKind)}
      />
      {idea ? (
        <Banner tone="info" icon="circle-help">
          {t('studio.report.idea')}{' '}
          {discussions && (
            <a href={discussions} target="_blank" rel="noreferrer">
              {t('studio.report.idea.go')}
            </a>
          )}
        </Banner>
      ) : (
        <>
          <TextArea label={t('studio.report.what')} value={props.what} onChange={props.onWhat} />
          <TextArea
            label={t('studio.report.expected')}
            value={props.expected}
            onChange={props.onExpected}
          />
          {picture ? (
            <ReportPicture
              src={picture.src}
              boxes={picture.boxes}
              onBox={props.onBox}
              onRemove={props.onRemovePicture}
            />
          ) : (
            <PastePicture refused={props.pasteRefused} onFile={props.onFile} />
          )}
          <p style={{ ...captionText, fontWeight: 'var(--weight-regular)', margin: 0 }}>
            {t('studio.report.checkLines')}
          </p>
          {props.install && (
            <p style={{ ...captionText, fontWeight: 'var(--weight-regular)', margin: 0 }}>
              {t('studio.report.installIncluded')}
            </p>
          )}
          <DetailsList details={details} onRemove={props.onRemove} />
          <Switch on={props.lastTurn} onChange={props.onLastTurn} label={t('studio.report.turn')} />
          {props.lastTurn && turn && <LastTurn value={turn.value} agent={props.agent} />}
          <TextField
            label={t('studio.report.email')}
            type="email"
            value={props.email}
            help={t('studio.report.email.help')}
            onChange={props.onEmail}
          />
          {props.notice && (
            <Banner tone="attention" icon="circle-alert">
              {props.notice}
            </Banner>
          )}
        </>
      )}
    </Sheet>
  );
}

/** After Send: the number and the GitHub link, or the report waiting on this computer. */
export function ReportAfter({ result, onClose }: { result: ReportResult; onClose: () => void }) {
  const t = useT();
  const sent = result.state === 'sent';
  return (
    <Sheet
      title={t(sent ? 'studio.report.thanks.title' : 'studio.report.offline.title')}
      onClose={onClose}
      footer={
        <>
          {sent && result.githubUrl && (
            <Button
              variant="secondary"
              icon="external-link"
              onClick={() => window.open(result.githubUrl ?? '', '_blank', 'noopener')}
            >
              {t('studio.report.github')}
            </Button>
          )}
          <Button onClick={onClose}>{t('studio.report.close')}</Button>
        </>
      }
    >
      {sent ? (
        <>
          <p style={{ ...bodyText, margin: 0, fontSize: 'var(--font-size-body)' }}>
            {result.number
              ? t('studio.report.thanks.number', { number: result.number })
              : t('studio.report.thanks.noNumber')}
          </p>
          <p style={{ ...bodyText, margin: 0 }}>{t('studio.report.thanks.note')}</p>
          <p style={{ ...captionText, fontWeight: 'var(--weight-regular)', margin: 0 }}>
            {t('studio.report.github.note')}
          </p>
        </>
      ) : (
        <Banner tone="info" icon="clock">
          {result.why === 'off'
            ? t('studio.report.off', { file: result.file })
            : result.why === 'refused'
              ? t('studio.report.refused', { file: result.file })
              : result.why === 'failed'
                ? t('studio.report.busy', { file: result.file })
                : t('studio.report.offline')}
        </Banner>
      )}
    </Sheet>
  );
}
