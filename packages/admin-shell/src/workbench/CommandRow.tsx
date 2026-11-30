// One command on the workbench: what it does, the command it runs, a button, and its last result
// (running, passed or failed, in words, how long it took, what it made and the end of its output).
import { formatNumber } from '@buffcore/i18n';
import { useLocale, useT } from '@buffcore/i18n/react';
import type { CSSProperties, ReactNode } from 'react';
import { Badge } from '../components/Badge.tsx';
import { Button, type ButtonProps } from '../components/Button.tsx';
import { bodyText, captionText, monoText } from '../components/styles.ts';
import type { CommandRun } from './types.ts';

const caption: CSSProperties = { ...captionText, fontWeight: 'var(--weight-regular)' };

/** A duration in the reader's language, in whole seconds (`Intl`'s unit, as the snapshot knows it). */
export function useDuration(): (ms: number) => string {
  const { locale } = useLocale();
  return (ms) =>
    formatNumber(locale, Math.max(1, Math.round(ms / 1000)), {
      style: 'unit',
      unit: 'second',
      unitDisplay: 'short',
    });
}

/** A command, a path or an address: data, set in the mono face and never translated. */
export function Code({ children }: { children: ReactNode }) {
  return (
    <code
      translate="no"
      style={{ ...monoText, color: 'var(--text-body)', overflowWrap: 'anywhere' }}
    >
      {children}
    </code>
  );
}

/** The state of a command, as a badge with an icon and a word. */
export function RunBadge({ run, notRun }: { run: CommandRun | undefined; notRun?: string }) {
  const t = useT();
  if (!run) return <Badge>{notRun ?? t('workbench.run.notRun')}</Badge>;
  if (run.state === 'running')
    return (
      <Badge tone="info" icon="loader-circle">
        {t('workbench.run.running')}
      </Badge>
    );
  return run.state === 'passed' ? (
    <Badge tone="success" icon="circle-check">
      {t('workbench.run.passed')}
    </Badge>
  ) : (
    <Badge tone="error" icon="circle-alert">
      {t('workbench.run.failed')}
    </Badge>
  );
}

/** A command's last result: its summary, how long it took, what it made, the end of its output. */
export function RunResult({ run }: { run: CommandRun }) {
  const t = useT();
  const duration = useDuration();
  const facts = [
    run.summary && t(run.summary.key, run.summary.values),
    run.durationMs !== undefined &&
      run.state !== 'running' &&
      t('workbench.run.took', { duration: duration(run.durationMs) }),
  ].filter(Boolean);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)', minWidth: 0 }}>
      {facts.length > 0 && <span style={{ ...bodyText }}>{facts.join(' ')}</span>}
      {run.files && run.files.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-1)' }}>
          <span style={captionText}>{t('workbench.run.files')}</span>
          {run.files.map((f) => (
            <Code key={f}>{f}</Code>
          ))}
        </div>
      )}
      {run.output && (
        <details open={run.state !== 'passed'}>
          <summary style={{ ...captionText, cursor: 'pointer' }}>
            {t('workbench.run.output')}
          </summary>
          <Output text={run.output} />
        </details>
      )}
    </div>
  );
}

/** Printed output: as it was printed, showing its end. */
export function Output({ text }: { text: string }) {
  return (
    <pre
      translate="no"
      style={{
        ...monoText,
        margin: 0,
        marginBlockStart: 'var(--space-2)',
        padding: 'var(--space-3)',
        background: 'var(--surface-sunken)',
        color: 'var(--text-body)',
        borderRadius: 'var(--radius-control)',
        maxBlockSize: 'calc(var(--line-height-caption) * 14)',
        overflow: 'auto',
        whiteSpace: 'pre-wrap',
        overflowWrap: 'anywhere',
        // Scrolled to its end: the last lines say how it went.
        display: 'flex',
        flexDirection: 'column-reverse',
      }}
    >
      <span>{text}</span>
    </pre>
  );
}

export interface CommandRowProps {
  /** An honest label for a command with no result recorded in this session. */
  notRun?: string;
  label: ReactNode;
  help?: ReactNode;
  /** The command it runs, as typed in a terminal. */
  command: string;
  run: CommandRun | undefined;
  /** The button's verb. */
  action: string;
  onRun: () => void;
  /** Why it can't run now; the button is off and this says why. */
  blocked?: string;
  variant?: ButtonProps['variant'];
  /** A line above it: it follows another row. */
  divider?: boolean;
}

/** One command: a line saying what it does, its command, a button and its last result. */
export function CommandRow({
  label,
  help,
  command,
  run,
  action,
  onRun,
  blocked,
  variant = 'secondary',
  divider = false,
  notRun,
}: CommandRowProps) {
  const running = run?.state === 'running';
  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 'var(--space-2)',
        ...(divider
          ? {
              paddingBlockStart: 'var(--space-3)',
              borderBlockStart: 'var(--border-width-hairline) solid var(--border-hairline)',
            }
          : {}),
        minWidth: 0,
      }}
    >
      <div
        style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 'var(--space-3)' }}
      >
        <div
          style={{
            flex: '1 1 var(--width-margin)',
            minWidth: 0,
            display: 'flex',
            flexDirection: 'column',
            gap: 'var(--space-1)',
          }}
        >
          <span
            style={{
              ...bodyText,
              color: 'var(--text-strong)',
              fontWeight: 'var(--weight-semibold)',
            }}
          >
            {label}
          </span>
          {help && <span style={caption}>{help}</span>}
          <Code>{command}</Code>
        </div>
        <RunBadge run={run} notRun={notRun} />
        <Button
          variant={variant}
          size="sm"
          icon="play"
          loading={running}
          disabled={Boolean(blocked)}
          title={blocked}
          onClick={onRun}
        >
          {action}
        </Button>
      </div>
      {blocked && <span style={caption}>{blocked}</span>}
      {run && <RunResult run={run} />}
    </div>
  );
}
