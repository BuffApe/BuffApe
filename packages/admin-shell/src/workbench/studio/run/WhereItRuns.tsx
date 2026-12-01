// Setup's "Where it runs": Web is always on; iOS and Android are switches. Turning one on asks for its
// store ID first; turning one off confirms. The runner's refusal is one sentence under the row.
import { useT } from '@buffcore/i18n/react';
import { useEffect, useRef, useState } from 'react';
import { Banner } from '../../../components/Banner.tsx';
import { Panel } from '../../../components/Panel.tsx';
import { Switch } from '../../../components/Switch.tsx';
import { EmptyState } from '../../../components/states.tsx';
import { captionText } from '../../../components/styles.ts';
import { Foot, List, muted, strong } from '../work/parts.tsx';
import { type Platform, TurnOffSheet, TurnOnSheet } from './StoreIdSheet.tsx';
import { suggestStoreId } from './store-id-suggest.ts';

export interface PlatformFacts {
  on: boolean;
  /** The store ID the app holds, and whether it is only the template's placeholder. */
  id?: string;
  placeholder?: boolean;
}

export interface WhereItRunsProps {
  /** Unknown (unreadable) draws no switches. */
  platforms?: { ios: PlatformFacts; android: PlatformFacts };
  /** The product's name and the domain typed in the Release form, for the store ID suggestion. */
  name: string;
  domain?: string;
  /** The runner's one-sentence refusal, under that platform's row. */
  refusal?: { platform: Platform; text: string };
  /** A sheet open at the start (a scene or a test). */
  open?: { platform: Platform; mode: 'on' | 'off' };
  onEnable?: (platform: Platform, id: string) => void;
  onDisable?: (platform: Platform) => void;
  /** Chosen in a chat's platforms card: the section scrolls into view and opens each change's sheet. */
  wanted?: { ios: boolean; android: boolean };
}

type Open = { platform: Platform; mode: 'on' | 'off' };
/** The sheets that turn the platforms into the wanted ones, in the rows' order. */
function changes(props: WhereItRunsProps): Open[] {
  const { platforms, wanted } = props;
  if (!platforms || !wanted) return [];
  return (['ios', 'android'] as const)
    .filter((p) => platforms[p].on !== wanted[p])
    .map((p) => ({ platform: p, mode: wanted[p] ? 'on' : 'off' }));
}

function stateLine(facts: PlatformFacts, t: ReturnType<typeof useT>): string {
  if (!facts.on) return t('studio.start.where.off');
  if (facts.id && !facts.placeholder) return t('studio.start.where.onId', { id: facts.id });
  return t(facts.placeholder ? 'studio.start.where.onPlaceholder' : 'studio.start.where.on');
}

function Row({
  name,
  line,
  on,
  disabled,
  onChange,
  refusal,
}: {
  name: string;
  line: string;
  on: boolean;
  disabled?: boolean;
  onChange?: () => void;
  refusal?: string;
}) {
  const t = useT();
  return (
    <li style={{ display: 'grid', gap: 'var(--space-2)' }}>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 'var(--space-3)',
        }}
      >
        <span style={{ display: 'grid', gap: 'var(--space-1)', minWidth: 0 }}>
          <strong style={strong}>{name}</strong>
          <span style={{ ...muted, overflowWrap: 'anywhere' }}>{line}</span>
        </span>
        <Switch
          on={on}
          disabled={disabled}
          touchTarget
          label={t('studio.start.where.switch', { platform: name })}
          onChange={onChange}
        />
      </div>
      {refusal && (
        <Banner tone="error" style={captionText}>
          {refusal}
        </Banner>
      )}
    </li>
  );
}

export function WhereItRuns(props: WhereItRunsProps) {
  const t = useT();
  const [queue, setQueue] = useState(() => changes(props));
  const [open, setOpen] = useState<Open | null>(props.open ?? queue[0] ?? null);
  const section = useRef<HTMLDivElement>(null);
  const { platforms } = props;
  const chosen = !!props.wanted;
  useEffect(() => {
    if (chosen) section.current?.scrollIntoView?.({ block: 'start' });
  }, [chosen]);
  const close = () => {
    const next = queue.filter((change) => change.platform !== open?.platform);
    setQueue(next);
    setOpen(next[0] ?? null);
  };
  return (
    <div ref={section} style={{ scrollMarginBlockStart: 'var(--space-4)' }}>
      <Panel title={t('studio.start.where.title')}>
        {platforms ? (
          <List gap="var(--space-4)">
            <Row
              name={t('studio.start.where.web')}
              line={t('studio.start.where.webWhy')}
              on
              disabled
            />
            {(['ios', 'android'] as const).map((p) => (
              <Row
                key={p}
                name={t(`studio.start.where.${p}`)}
                line={stateLine(platforms[p], t)}
                on={platforms[p].on}
                disabled={platforms[p].on ? !props.onDisable : !props.onEnable}
                onChange={() => setOpen({ platform: p, mode: platforms[p].on ? 'off' : 'on' })}
                refusal={props.refusal?.platform === p ? props.refusal.text : undefined}
              />
            ))}
          </List>
        ) : (
          <EmptyState title={t('admin.status.unknown')} />
        )}
        <Foot>{t('studio.start.where.foot')}</Foot>
        {platforms && open?.mode === 'on' && (
          <TurnOnSheet
            platform={open.platform}
            suggestion={suggestStoreId({
              current: platforms[open.platform].id,
              placeholder: platforms[open.platform].placeholder,
              domain: props.domain,
              name: props.name,
            })}
            onEnable={
              props.onEnable &&
              ((p, id) => {
                props.onEnable?.(p, id);
                close();
              })
            }
            onCancel={close}
          />
        )}
        {platforms && open?.mode === 'off' && (
          <TurnOffSheet
            platform={open.platform}
            onDisable={
              props.onDisable &&
              ((p) => {
                props.onDisable?.(p);
                close();
              })
            }
            onCancel={close}
          />
        )}
      </Panel>
    </div>
  );
}
