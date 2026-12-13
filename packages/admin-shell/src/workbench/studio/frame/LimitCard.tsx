// A command the limits refused at every level: the chat says the agent was stopped, shows the
// command, says in plain words what it tried and who does that instead, and that nothing is asked
// of the person. Only a package or a release, which a person publishes from their own terminal,
// offers to copy the command. No Allow: the studio could never let it run. Views are props in, UI out.
import type { ChatLimit } from '@buffcore/contracts/workbench';
import { useT } from '@buffcore/i18n/react';
import { useState } from 'react';
import { Button } from '../../../components/Button.tsx';
import { chatCard } from './AllowFolderCard.tsx';
import { AskTitle, askCommand, askFine } from './PermissionAskCard.tsx';
import { isRedactedTarget } from './panelLines.ts';
import { folderButtonStyle } from './TurnControls.tsx';

/** The chat keeps a command's first 2000 characters: a longer one is cut, and never copied. */
const KEPT = 2000;
/** What a person does from their own terminal: the only limits whose command is offered to copy. */
const TERMINAL = new Set<ChatLimit>(['publish', 'release']);

export function LimitCard({ limit, command }: { limit: ChatLimit; command: string }) {
  const t = useT();
  // A cut or scrubbed command is no longer the one the agent wrote: copying it would mislead.
  const whole = command.length < KEPT && !isRedactedTarget([command]);
  const [copied, setCopied] = useState<'copied' | 'copyFailed'>();
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(command);
      setCopied('copied');
    } catch {
      setCopied('copyFailed');
    }
  };
  return (
    <li data-limit-card={limit}>
      <div style={chatCard}>
        <AskTitle icon="lock">{t('studio.frame.limit.title')}</AskTitle>
        <pre translate="no" style={askCommand}>
          {command}
        </pre>
        <p style={{ margin: 0, fontWeight: 'var(--weight-semibold)', color: 'var(--text-strong)' }}>
          {t(`studio.frame.limit.kind.${limit}`)}
        </p>
        <p style={{ margin: 0 }}>{t('studio.frame.limit.next')}</p>
        {!TERMINAL.has(limit) ? null : whole ? (
          <span style={{ display: 'grid', gap: 'var(--space-2)', justifyItems: 'start' }}>
            <Button
              size="lg"
              variant="secondary"
              icon="copy"
              style={folderButtonStyle}
              onClick={() => void copy()}
            >
              {t('studio.frame.limit.copy')}
            </Button>
            {copied && (
              <span role="status" style={askFine}>
                {t(`studio.frame.limit.${copied}`)}
              </span>
            )}
          </span>
        ) : (
          <p style={askFine}>{t('studio.frame.limit.long')}</p>
        )}
        <p style={askFine}>{t('studio.frame.limit.list')}</p>
      </div>
    </li>
  );
}
