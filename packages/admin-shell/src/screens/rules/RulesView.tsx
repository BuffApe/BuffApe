// Automation › Rules (E5): every action, the rules in force for it in words (its package's
// defaults, or the Owner's own), its risk, and Edit. The first rule that matches a call decides.
// It takes over from Dials: a dial was one rule for machines and agents. A view: props in, UI out.
import { useT } from '@buffcore/i18n/react';
import type { ReactNode } from 'react';
import { Badge } from '../../components/Badge.tsx';
import { Button } from '../../components/Button.tsx';
import { DataList } from '../../components/DataList.tsx';
import { Page } from '../../components/Page.tsx';
import { captionText, monoText } from '../../components/styles.ts';
import { useFormat } from '../../hooks.ts';
import { RiskBadges } from '../automation/DialsView.tsx';
import type { RuleAction, RulesData } from './types.ts';
import { useRuleWords } from './words.ts';

export interface RulesViewProps extends RulesData {
  /** Open an action's rules. */
  onEdit: (action: RuleAction) => void;
  /** What the last change said. */
  notice?: ReactNode;
  /** Loading or error, shown instead of the list. */
  state?: ReactNode;
  /** The rules' sheet, or the question asked before saving. */
  overlay?: ReactNode;
}

const caption = { ...captionText, fontWeight: 'var(--weight-regular)' } as const;
const stack = {
  display: 'flex',
  flexDirection: 'column',
  gap: 'var(--space-1)',
  minWidth: 0,
} as const;

/** The rules in force, one sentence each, first match first; none: what happens without one. */
function RuleLines({ action, roles }: { action: RuleAction } & Pick<RulesData, 'roles'>) {
  const t = useT();
  const words = useRuleWords({ fields: action.fields, roles });
  if (!action.rules.length) return <span style={caption}>{t('admin.rules.noRules')}</span>;
  return (
    <span style={stack}>
      {action.rules.map((rule) => (
        <span key={JSON.stringify(rule)}>{words.sentence(rule)}</span>
      ))}
    </span>
  );
}

function Source({ action }: { action: RuleAction }) {
  const t = useT();
  const f = useFormat();
  if (!action.changed) return <Badge>{t('admin.rules.source.default')}</Badge>;
  return (
    <span style={stack}>
      <span>
        <Badge tone="info">{t('admin.rules.source.own')}</Badge>
      </span>
      <span style={caption}>
        {t('admin.rules.changedBy', {
          name: action.changed.by,
          date: f.dateTime(action.changed.at),
        })}
      </span>
    </span>
  );
}

export function RulesView({ onEdit, notice, state, overlay, ...data }: RulesViewProps) {
  const t = useT();
  return (
    <Page audit={false} title={t('admin.rules.title')} sub={t('admin.rules.sub')}>
      {notice}
      {state ?? (
        <DataList
          label={t('admin.rules.title')}
          cols={[
            { k: t('admin.rules.cols.action'), w: 'minmax(0,1.8fr)' },
            { k: t('admin.rules.cols.rules'), w: 'minmax(0,3fr)' },
            { k: t('admin.rules.cols.from'), w: 'minmax(0,1.3fr)' },
            { k: t('admin.rules.cols.edit'), w: 'minmax(0,0.8fr)', end: true },
          ]}
          rows={data.actions.map((action) => ({
            id: action.key,
            cells: [
              {
                v: action.title,
                el: (
                  <span style={stack}>
                    <span style={{ color: 'var(--text-strong)' }}>{action.title}</span>
                    <span translate="no" style={{ ...monoText, color: 'var(--text-muted)' }}>
                      {action.key}
                    </span>
                    <RiskBadges row={action} />
                  </span>
                ),
              },
              { el: <RuleLines action={action} roles={data.roles} /> },
              { el: <Source action={action} /> },
              {
                el: (
                  <Button
                    size="sm"
                    variant="secondary"
                    icon="pencil"
                    aria-label={t('admin.rules.editNamed', { action: action.title })}
                    onClick={() => onEdit(action)}
                  >
                    {t('admin.rules.edit')}
                  </Button>
                ),
              },
            ],
          }))}
          empty={t('admin.rules.empty')}
        />
      )}
      {overlay}
    </Page>
  );
}
