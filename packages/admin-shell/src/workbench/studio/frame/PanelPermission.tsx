import { useT } from '@buffcore/i18n/react';
import { useState } from 'react';
import { Banner } from '../../../components/Banner.tsx';
import { Button } from '../../../components/Button.tsx';
import { bodyText, monoText } from '../../../components/styles.ts';
import { AllowFolderCard } from './AllowFolderCard.tsx';
import type { TurnControls } from './panelControls.ts';
import type { PanelMessage } from './panelLines.ts';
import { folderButtonStyle, RetryButtons } from './TurnControls.tsx';

interface Props {
  permission: NonNullable<PanelMessage['permission']>;
  agent: string;
  turn?: TurnControls;
  snippet?: string;
  repeated?: boolean;
  /** The notice's place in the chat, for the one-click allow. */
  at?: number;
}

/** The CLI supplies the exact snippet only for a verified sibling; the person edits the file. */
export function PanelPermission(props: Props) {
  const { permission, agent, snippet, repeated } = props;
  const t = useT();
  const read = t('studio.frame.lines.permission.read', { agent, path: permission.path });
  if (repeated) return <li style={{ ...bodyText, overflowWrap: 'anywhere' }}>{read}</li>;
  const onAllowFolder = props.turn?.onAllowFolder;
  if ((onAllowFolder && props.at !== undefined) || permission.allowed)
    return (
      <AllowFolderCard
        permission={permission}
        agent={agent}
        at={props.at ?? -1}
        turn={{ ...props.turn, onAllowFolder: onAllowFolder ?? (async () => '') }}
      />
    );
  return (
    <li>
      <Banner tone="attention" icon="key-round" title={t('studio.frame.lines.permission.title')}>
        <div
          style={snippet ? { display: 'grid', gap: 'var(--space-3)', minInlineSize: 0 } : undefined}
        >
          <p style={{ margin: 0 }}>{read}</p>
          <PermissionInstructions {...props} />
        </div>
      </Banner>
    </li>
  );
}

function PermissionInstructions({ permission, snippet, turn }: Props) {
  const t = useT();
  const value = permission.setting
    .split('.')
    .reduceRight<unknown>((inner, key) => ({ [key]: inner }), [permission.path]);
  return (
    <>
      <p style={{ margin: 0 }}>
        {t(snippet ? 'studio.frame.lines.permission.manual' : 'studio.frame.lines.permission.how', {
          setting: permission.setting,
          file: permission.file,
        })}
      </p>
      <p style={{ margin: 0 }}>{t('studio.frame.lines.permission.add')}</p>
      <pre
        translate="no"
        style={{ ...monoText, margin: 0, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}
      >
        {snippet ?? JSON.stringify(value, null, 2)}
      </pre>
      {snippet && <CopySnippet key={snippet} snippet={snippet} />}
      {snippet && <p style={{ margin: 0 }}>{t('studio.frame.lines.permission.scope')}</p>}
      <RetryButtons turn={turn} permission manualFolder={!!snippet} />
    </>
  );
}

function CopySnippet({ snippet }: { snippet: string }) {
  const t = useT();
  const [result, setResult] = useState<'copied' | 'copyFailed'>();
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(snippet);
      setResult('copied');
    } catch {
      setResult('copyFailed');
    }
  };
  return (
    <div style={{ display: 'grid', gap: 'var(--space-2)', justifyItems: 'start' }}>
      <Button size="lg" variant="secondary" style={folderButtonStyle} onClick={copy}>
        {t('studio.frame.lines.permission.copy')}
      </Button>
      {result && (
        <p role="status" style={{ margin: 0 }}>
          {t(`studio.frame.lines.permission.${result}`)}
        </p>
      )}
    </div>
  );
}
