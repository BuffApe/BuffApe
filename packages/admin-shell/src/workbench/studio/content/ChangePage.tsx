// A block's change (P3 "Content: Callout version 3"): its code is a version ahead of records saved
// before. The deploy's own check ran on this computer's development data: every record upgrades
// cleanly, or these would break and the deploy would be refused, each with a link to the record in
// the console. Production is checked again at deploy, read-only, before anything restarts. The
// green verdict needs the whole check to pass; each problem is in words, with the field's message.
import { useLocale, useT } from '@buffcore/i18n/react';
import { Badge } from '../../../components/Badge.tsx';
import { Banner } from '../../../components/Banner.tsx';
import { Button } from '../../../components/Button.tsx';
import { Panel } from '../../../components/Panel.tsx';
import { Foot, hairline, Mono, Stack, small } from '../work/parts.tsx';
import { BlockScene } from './BlockScene.tsx';
import { blockName } from './BlocksTab.tsx';
import { grid, sceneBox, Version } from './parts.tsx';
import type { ContentBlock, ContentBreak, ContentChange } from './types.ts';

function Break({ b, adminUrl }: { b: ContentBreak; adminUrl: string }) {
  const t = useT();
  const href = new URL(`/ext/publish?record=${encodeURIComponent(b.itemId)}`, adminUrl).href;
  return (
    <li
      style={{
        display: 'grid',
        gap: 'var(--space-1)',
        padding: 'var(--space-3) var(--space-4)',
        borderBlockStart: hairline,
      }}
    >
      <span style={{ display: 'flex', justifyContent: 'space-between', gap: 'var(--space-2)' }}>
        <Mono>{b.path ?? b.itemId}</Mono>
        <Badge tone={b.state === 'published' ? 'success' : 'neutral'}>
          {t(`studio.content.status.${b.state}`)}
        </Badge>
      </span>
      <span style={small}>
        {b.where && (
          <>
            <Mono>{b.where}</Mono> ·{' '}
          </>
        )}
        {t(`studio.content.problem.${b.problem}`)}
        {b.detail && (
          <>
            {': '}
            <span translate="no">{b.detail}</span>
          </>
        )}
      </span>
      <a
        href={href}
        target="_blank"
        rel="noreferrer"
        style={{ ...small, color: 'var(--text-link)' }}
      >
        {t('studio.content.check.open')}
      </a>
    </li>
  );
}

function Verdict({ change }: { change: ContentChange }) {
  const t = useT();
  // Green only when the whole check passes: another block's records can still refuse the deploy.
  if (!change.failing && !change.passed)
    return (
      <Banner tone="attention" title={t('studio.content.check.others')}>
        {t('studio.content.check.othersLine')}
      </Banner>
    );
  if (!change.failing)
    return (
      <Banner tone="success" title={t('studio.content.check.clean', { count: change.total })}>
        {t('studio.content.check.cleanLine')}
      </Banner>
    );
  return (
    <Banner tone="error" title={t('studio.content.check.refused', { count: change.failing })}>
      {t('studio.content.check.refusedLine', {
        clean: change.total - change.failing,
        total: change.total,
      })}
    </Banner>
  );
}

export function ChangePage({
  block,
  change,
  css,
  adminUrl,
  branch,
  onAgain,
}: {
  block: ContentBlock;
  change: ContentChange;
  css: string;
  adminUrl: string;
  /** The checkout's branch the check ran on. */
  branch?: string | null;
  onAgain: () => void;
}) {
  const t = useT();
  const { locale } = useLocale();
  const at = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(
    new Date(change.checkedAt),
  );
  return (
    <Stack gap="var(--space-4)">
      <span
        style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-2)', alignItems: 'center' }}
      >
        <Version v={change.from} />
        <span aria-hidden="true">→</span>
        <Version v={change.to} tone="attention" />
        {branch && (
          <span style={small}>
            {t('studio.content.change.branch')} <Mono>{branch}</Mono>
          </span>
        )}
        <span style={{ marginInlineStart: 'auto' }}>
          <Button variant="secondary" icon="refresh-cw" onClick={onAgain}>
            {t('studio.content.check.again')}
          </Button>
        </span>
      </span>
      <Verdict change={change} />
      <div style={grid('20rem')}>
        <Panel title={t('studio.content.change.after')}>
          <div style={sceneBox}>
            {block.html && <BlockScene html={block.html} css={css} label={blockName(block)} />}
          </div>
        </Panel>
        {change.failing > 0 && (
          <Panel title={t('studio.content.check.break', { count: change.failing })} flush>
            <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
              {change.breaking.map((b) => (
                <Break key={`${b.itemId}:${b.state}`} b={b} adminUrl={adminUrl} />
              ))}
            </ul>
          </Panel>
        )}
      </div>
      <Foot icon="shield-check">
        {t('studio.content.check.where', { at })} <Mono>ape publish check</Mono>
      </Foot>
    </Stack>
  );
}
