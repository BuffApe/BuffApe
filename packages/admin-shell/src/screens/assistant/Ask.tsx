// The top of the Assistant page: the box where an operator asks in plain words (with examples
// to start from), or the question already asked. A view: props in, UI out.
import { useT } from '@buffcore/i18n/react';
import { Button } from '../../components/Button.tsx';
import { Icon } from '../../components/Icon.tsx';
import type { IconName } from '../../components/icons.ts';
import { Panel } from '../../components/Panel.tsx';
import { bodyText, captionText } from '../../components/styles.ts';
import { TextArea } from '../../components/TextArea.tsx';
import type { AssistantData } from './types.ts';

export interface AskProps
  extends Pick<AssistantData, 'purpose' | 'examples' | 'question' | 'stage'> {
  /** What is typed in the box (empty page). */
  draft?: string;
  onDraft?: (text: string) => void;
  onAsk: (question: string) => void;
  onNew: () => void;
}

const CAN: readonly (readonly [IconName, string])[] = [
  ['search', 'lookup'],
  ['users', 'reach'],
  ['list-checks', 'plan'],
];

const row = { display: 'flex', gap: 'var(--space-3)', alignItems: 'flex-start' } as const;
const quote = {
  ...bodyText,
  color: 'var(--text-strong)',
  background: 'var(--surface-sunken)',
  border: 'var(--border-width-hairline) solid var(--border-hairline)',
  borderRadius: 'var(--radius-panel)',
  padding: 'var(--space-3) var(--space-4)',
  margin: 0,
  overflowWrap: 'anywhere',
} as const;

/** What the assistant does, in three lines. */
function CanDo() {
  const t = useT();
  return (
    <ul
      style={{ margin: 0, padding: 0, listStyle: 'none', display: 'grid', gap: 'var(--space-3)' }}
    >
      {CAN.map(([icon, key]) => (
        <li key={key} style={row}>
          <span style={{ color: 'var(--text-muted)', paddingBlockStart: 'var(--space-1)' }}>
            <Icon name={icon} />
          </span>
          <span style={{ ...bodyText, minWidth: 0 }}>
            <strong style={{ color: 'var(--text-strong)' }}>
              {t(`admin.assistant.can.${key}`)}
            </strong>{' '}
            {t(`admin.assistant.can.${key}Body`)}
          </span>
        </li>
      ))}
    </ul>
  );
}

function Examples({
  examples,
  onPick,
}: {
  examples: readonly string[];
  onPick: (x: string) => void;
}) {
  const t = useT();
  return (
    <div style={{ display: 'grid', gap: 'var(--space-2)' }}>
      <span style={captionText}>{t('admin.assistant.examples')}</span>
      {examples.map((x) => (
        <div key={x}>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => onPick(x)}
            style={{ whiteSpace: 'normal', textAlign: 'start' }}
          >
            {x}
          </Button>
        </div>
      ))}
    </div>
  );
}

/** The one box. Before a question: the box, what it can do, examples. After: the question asked. */
export function Ask(props: AskProps) {
  const { stage, question, examples, purpose, draft = '', onDraft, onAsk, onNew } = props;
  const t = useT();
  if (stage !== 'empty') {
    return (
      <div style={{ display: 'grid', gap: 'var(--space-2)' }}>
        <span style={captionText}>{t('admin.assistant.youAsked')}</span>
        <blockquote style={quote}>{question}</blockquote>
        <div>
          <Button variant="ghost" size="sm" icon="refresh-cw" onClick={onNew}>
            {t('admin.assistant.askNew')}
          </Button>
        </div>
      </div>
    );
  }
  return (
    <Panel title={t('admin.assistant.askTitle')}>
      <TextArea
        label={t('admin.assistant.askLabel')}
        placeholder={t('admin.assistant.askPlaceholder')}
        value={draft}
        onChange={onDraft}
        rows={3}
        help={t('admin.assistant.dataClass', { sees: purpose.sees, keepsOut: purpose.keepsOut })}
      />
      <div>
        <Button icon="sparkles" disabled={draft.trim() === ''} onClick={() => onAsk(draft)}>
          {t('admin.assistant.ask')}
        </Button>
      </div>
      <CanDo />
      <Examples examples={examples} onPick={(x) => onDraft?.(x)} />
    </Panel>
  );
}
