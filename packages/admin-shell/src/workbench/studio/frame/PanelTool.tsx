import { useT } from '@buffcore/i18n/react';
import { Icon } from '../../../components/Icon.tsx';
import type { IconName } from '../../../components/icons.ts';
import { bodyText, captionText, monoText } from '../../../components/styles.ts';
import type { PanelMessage } from './panelLines.ts';

const caption = {
  ...captionText,
  display: 'flex',
  gap: 'var(--space-1)',
  alignItems: 'center',
} as const;
const icons: Record<NonNullable<PanelMessage['tool']>['verb'], IconName> = {
  read: 'file-text',
  edit: 'pencil',
  write: 'pencil',
  search: 'search',
  fetch: 'globe',
  ran: 'wrench',
  other: 'wrench',
};
const toolStyle = {
  ...bodyText,
  color: 'var(--text-muted)',
  display: 'grid',
  gap: 'var(--space-1)',
  padding: 'var(--space-1) var(--space-2)',
  borderRadius: 'var(--radius-control)',
  overflowWrap: 'anywhere',
} as const;

function ToolWords({ tool }: { tool: NonNullable<PanelMessage['tool']> }) {
  const t = useT();
  const reason = tool.refused && tool.reason;
  if (reason) {
    const target = (tool.targets[0] ?? '')
      .replace(/[\r\n\t]+/g, ' ')
      .replace(/[\p{Cc}\p{Cf}]/gu, '');
    return (
      <>
        <Icon name="lock" size="var(--icon-sm)" />
        <span style={{ minWidth: 0, color: 'var(--attention-ink)' }}>
          {t(`studio.frame.lines.refusal.${reason}`, {
            verb: tool.verb,
            target: target.length > 300 ? `${target.slice(0, 300)}…` : target,
          })}
        </span>
      </>
    );
  }
  const many = tool.targets.length > 1 && ['read', 'edit'].includes(tool.verb);
  return (
    <>
      <Icon name={tool.refused ? 'lock' : icons[tool.verb]} size="var(--icon-sm)" />
      <span style={{ minWidth: 0 }}>
        {t(`studio.frame.lines.tool.${many ? `${tool.verb}Many` : tool.verb}`, {
          target: tool.targets[0] ?? '',
          count: tool.targets.length,
        })}
        {tool.verb === 'ran' && (
          <>
            {' '}
            <code translate="no" style={{ ...monoText, color: 'var(--text-body)' }}>
              {tool.targets[0]}
            </code>
          </>
        )}
      </span>
    </>
  );
}

/** One quiet line per call; folded reads disclose every path. */
export function PanelTool({ tool }: { tool: NonNullable<PanelMessage['tool']> }) {
  const t = useT();
  const many = !tool.reason && ['read', 'edit'].includes(tool.verb) && tool.targets.length > 1;
  return (
    <li
      style={{
        ...toolStyle,
        border: `var(--border-width-hairline) solid ${tool.refused ? 'var(--attention-border)' : 'transparent'}`,
      }}
    >
      {many ? (
        <details>
          <summary style={{ ...caption, cursor: 'pointer' }}>
            <ToolWords tool={tool} />
            <Icon name="chevron-down" size="var(--icon-sm)" />
          </summary>
          <ul style={{ ...monoText, margin: 0, paddingInlineStart: 'var(--space-6)' }}>
            {tool.targets.map((path, index) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: a read may repeat a path
              <li key={index} translate="no">
                {path}
              </li>
            ))}
          </ul>
        </details>
      ) : (
        <span style={{ ...caption, alignItems: 'flex-start', fontWeight: 'var(--weight-regular)' }}>
          <ToolWords tool={tool} />
        </span>
      )}
      {tool.refused && !tool.reason && (
        <span style={{ ...caption, color: 'var(--attention-ink)' }}>
          {t('studio.frame.lines.refused')}
        </span>
      )}
    </li>
  );
}
