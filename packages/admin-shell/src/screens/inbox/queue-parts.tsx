// What Safety, Support, AI drafts and Alerts share: severity and how an item ended as badges (an
// icon and a word, never red, never an X), who an item is about in words, and a list cell with a
// title over its display ID.
import { useT } from '@buffcore/i18n/react';
import type { CSSProperties } from 'react';
import { Badge } from '../../components/Badge.tsx';
import { Button } from '../../components/Button.tsx';
import type { IconName } from '../../components/icons.ts';
import { bodyText, captionText, monoText } from '../../components/styles.ts';
import type { Tone } from '../../components/tone.ts';
import type { About, DraftResolution, FlagDecision, FlagSeverity } from './queue-types.ts';

export const caption: CSSProperties = { ...captionText, fontWeight: 'var(--weight-regular)' };
export const stack = { display: 'flex', flexDirection: 'column', minWidth: 0 } as const;

const SEVERITY: Record<FlagSeverity, [Tone, IconName]> = {
  high: ['attention', 'triangle-alert'],
  medium: ['info', 'circle-alert'],
  low: ['neutral', 'info'],
};

export function SeverityBadge({ severity }: { severity: FlagSeverity }) {
  const t = useT();
  const [tone, icon] = SEVERITY[severity];
  return (
    <Badge tone={tone} icon={icon}>
      {t(`admin.inbox.severity.${severity}`)}
    </Badge>
  );
}

/** Open, or how it ended: decided flags, finished drafts, closed reports and alerts. */
export function EndedBadge({
  ended,
}: {
  ended: FlagDecision | DraftResolution | 'closed' | 'replied' | null;
}) {
  const t = useT();
  if (!ended)
    return (
      <Badge tone="attention" icon="clock">
        {t('admin.inbox.status.open')}
      </Badge>
    );
  const icon: IconName = ended === 'rejected' ? 'circle-help' : 'circle-check';
  return (
    <Badge tone={ended === 'rejected' ? 'neutral' : 'success'} icon={icon}>
      {t(`admin.inbox.ended.${ended}`)}
    </Badge>
  );
}

/** Who an item is about: "Ana Rivera · Mia", the account alone, or nobody in particular. */
export function useAboutText() {
  const t = useT();
  return ({ account, profile }: About) => {
    if (account && profile) return t('admin.inbox.about.both', { account, profile });
    return account ?? profile ?? t('admin.inbox.about.nobody');
  };
}

/** A list's first cell: the title, its display ID under it. */
export function TitleCell({ title, displayId }: { title: string; displayId: string }) {
  return (
    <span style={stack}>
      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
        {title}
      </span>
      <span style={{ ...caption, ...monoText }}>{displayId}</span>
    </span>
  );
}

/** "Load more" under a list, while the server has more. */
export function LoadMore({
  hasMore,
  loadingMore,
  onMore,
}: {
  hasMore?: boolean | undefined;
  loadingMore?: boolean | undefined;
  onMore?: (() => void) | undefined;
}) {
  const t = useT();
  if (!hasMore || !onMore) return null;
  return (
    <div>
      <Button variant="secondary" loading={Boolean(loadingMore)} onClick={onMore}>
        {t('admin.common.loadMore')}
      </Button>
    </div>
  );
}

/** Words quoted as written: a decision's note, a playbook's rule. */
export function Quote({ children }: { children: string }) {
  return (
    <blockquote
      style={{
        ...bodyText,
        margin: 0,
        paddingInlineStart: 'var(--space-3)',
        borderInlineStart: 'var(--border-width-selected) solid var(--border-default)',
        whiteSpace: 'pre-wrap',
        overflowWrap: 'anywhere',
      }}
    >
      {children}
    </blockquote>
  );
}
