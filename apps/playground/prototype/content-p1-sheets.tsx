// Draft P1: what opens over the editor: the block picker after "/", scheduling, and choosing an
// image from Media. Views only; nothing here saves.
import { useLocale } from '@buffcore/i18n/react';
import type { ReactNode } from 'react';
import { Button } from '../../../packages/admin-shell/src/components/Button.tsx';
import { Icon } from '../../../packages/admin-shell/src/components/Icon.tsx';
import type { IconName } from '../../../packages/admin-shell/src/components/icons.ts';
import { Sheet } from '../../../packages/admin-shell/src/components/Sheet.tsx';
import {
  bodyText,
  captionText,
  monoText,
} from '../../../packages/admin-shell/src/components/styles.ts';
import { TextField } from '../../../packages/admin-shell/src/components/TextField.tsx';
import { MARK, WithData } from './content-p1-blocks.tsx';
import type { MediaRow } from './content-p1-data.ts';
import { MediaTile } from './content-p1-media.tsx';
import { useP1T } from './content-p1-words.ts';

const tap = () => {};

const GROUPS: [string, [string, IconName][]][] = [
  [
    'text',
    [
      ['heading', 'file-text'],
      ['paragraph', 'file-text'],
      ['list', 'list-checks'],
    ],
  ],
  [
    'docs',
    [
      ['callout', 'info'],
      ['steps', 'list-checks'],
      ['tabs', 'folder'],
      ['code', 'copy'],
      ['cards', 'layers'],
      ['accordion', 'chevron-down'],
    ],
  ],
  ['media', [['image', 'layers']]],
];

function Key({ children }: { children: ReactNode }) {
  return (
    <kbd
      translate="no"
      style={{
        ...monoText,
        paddingInline: 'var(--space-1)',
        borderRadius: 'var(--radius-xs)',
        border: 'var(--border-width-hairline) solid var(--border-default)',
        background: 'var(--surface-sunken)',
        color: 'var(--text-strong)',
      }}
    >
      {children}
    </kbd>
  );
}

/** The "/" menu: blocks in groups, a search, and the keys that drive it. */
export function BlockPicker({ sheet = false }: { sheet?: boolean }) {
  const t = useP1T();
  const slash = (
    <div
      style={{
        padding: 'var(--space-2)',
        fontSize: 'var(--font-size-body)',
        color: 'var(--text-strong)',
      }}
    >
      <span translate="no">/</span>
    </div>
  );
  const list = (
    <div
      role="listbox"
      aria-label={t('p1.picker.label')}
      style={{
        width: sheet ? '100%' : 'min(100%, 24rem)',
        display: 'grid',
        gap: 'var(--space-2)',
        padding: sheet ? 'var(--space-3) var(--space-4) var(--space-5)' : 'var(--space-2)',
        background: 'var(--surface-overlay)',
        border: 'var(--border-width-hairline) solid var(--border-hairline)',
        borderRadius: sheet ? 0 : 'var(--radius-overlay)',
        borderStartStartRadius: 'var(--radius-overlay)',
        borderStartEndRadius: 'var(--radius-overlay)',
        boxShadow: 'var(--shadow-overlay)',
        ...(sheet ? { maxBlockSize: '75dvh', overflowY: 'auto', boxSizing: 'border-box' } : {}),
      }}
    >
      <TextField label={t('p1.picker.search')} type="search" placeholder={t('p1.picker.search')} />
      {GROUPS.map(([group, items]) => (
        <div key={group} style={{ display: 'grid' }}>
          <span style={{ ...captionText, padding: 'var(--space-1) var(--space-2)' }}>
            {t(`p1.picker.${group}`)}
          </span>
          {items.map(([type, icon]) => {
            const on = type === 'heading';
            return (
              <div
                key={type}
                role="option"
                aria-selected={on}
                tabIndex={-1}
                style={{
                  display: 'flex',
                  gap: 'var(--space-3)',
                  alignItems: 'center',
                  minBlockSize: 'var(--control-lg)',
                  paddingInline: 'var(--space-2)',
                  borderRadius: 'var(--radius-control)',
                  background: on ? 'var(--surface-selected)' : undefined,
                }}
              >
                <Icon name={icon} />
                <span style={{ display: 'grid', minWidth: 0 }}>
                  <span
                    style={{
                      ...bodyText,
                      color: 'var(--text-strong)',
                      fontWeight: 'var(--weight-medium)',
                    }}
                  >
                    {t(`p1.block.${type}`)}
                  </span>
                  <span style={{ ...captionText, fontWeight: 'var(--weight-regular)' }}>
                    {t(`p1.about.${type}`)}
                  </span>
                </span>
              </div>
            );
          })}
        </div>
      ))}
      {!sheet && (
        <div
          style={{
            ...captionText,
            display: 'flex',
            flexWrap: 'wrap',
            gap: 'var(--space-3)',
            padding: 'var(--space-2)',
            borderBlockStart: 'var(--border-width-hairline) solid var(--border-hairline)',
          }}
        >
          <span>
            <Key>↑</Key> <Key>↓</Key> {t('p1.picker.keys')}
          </span>
          <span>
            <Key>Enter</Key> {t('p1.picker.enter')}
          </span>
          <span>
            <Key>Esc</Key> {t('p1.picker.esc')}
          </span>
        </div>
      )}
    </div>
  );
  if (!sheet)
    return (
      <div style={{ display: 'grid', gap: 'var(--space-2)' }}>
        {slash}
        {list}
      </div>
    );
  return (
    <>
      {slash}
      <div
        style={{
          position: 'fixed',
          inset: 0,
          zIndex: 50,
          background: 'var(--surface-scrim)',
          display: 'flex',
          alignItems: 'flex-end',
        }}
      >
        {list}
      </div>
    </>
  );
}

/** Scheduling: a day and a time in the person's own time zone. */
export function ScheduleSheet({ zone }: { zone: string }) {
  const t = useP1T();
  const { locale } = useLocale();
  const at = new Date('2026-12-15T08:00:00Z');
  const zoneName =
    new Intl.DateTimeFormat(locale, { timeZone: zone, timeZoneName: 'longGeneric' })
      .formatToParts(at)
      .find((p) => p.type === 'timeZoneName')?.value ?? zone;
  const when = new Intl.DateTimeFormat(locale, {
    dateStyle: 'full',
    timeStyle: 'short',
    timeZone: zone,
  }).format(at);
  const time = new Intl.DateTimeFormat(locale, { timeStyle: 'short', timeZone: zone }).format(at);
  return (
    <Sheet
      title={t('p1.schedule.title')}
      sub={<span style={bodyText}>{t('p1.schedule.sub')}</span>}
      onClose={tap}
      manageFocus={false}
      footer={
        <>
          <Button variant="secondary" onClick={tap}>
            {t('p1.schedule.cancel')}
          </Button>
          <Button icon="clock" onClick={tap}>
            {t('p1.schedule.go')}
          </Button>
        </>
      }
    >
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-3)' }}>
        <div style={{ flex: '1 1 10rem' }}>
          <TextField label={t('p1.schedule.day')} type="date" value="2026-12-15" />
        </div>
        <div style={{ flex: '1 1 8rem' }}>
          <TextField label={t('p1.schedule.time')} value={time} inputMode="numeric" />
        </div>
      </div>
      <span
        style={{ ...captionText, display: 'flex', gap: 'var(--space-1)', alignItems: 'center' }}
      >
        <Icon name="globe" size="var(--icon-sm)" />
        <span>
          <WithData text={t('p1.schedule.zone', { zone: MARK })} values={[zoneName]} />
        </span>
      </span>
      <p style={{ ...bodyText, margin: 0, color: 'var(--text-strong)' }}>
        {t('p1.schedule.summary', { when })}
      </p>
    </Sheet>
  );
}

/** Choosing an image for an image block, with its alt text. */
export function MediaPicker({ media }: { media: readonly MediaRow[] }) {
  const t = useP1T();
  const chosen = media[1];
  return (
    <Sheet
      title={t('p1.media.pickTitle')}
      onClose={tap}
      manageFocus={false}
      footer={
        <>
          <Button
            variant="secondary"
            icon="upload"
            onClick={tap}
            style={{ marginInlineEnd: 'auto' }}
          >
            {t('p1.media.upload')}
          </Button>
          <Button variant="secondary" onClick={tap}>
            {t('p1.schedule.cancel')}
          </Button>
          <Button onClick={tap}>{t('p1.media.use')}</Button>
        </>
      }
    >
      <TextField label={t('p1.media.search')} type="search" />
      <div
        style={{
          display: 'grid',
          gap: 'var(--space-3)',
          gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 8rem), 1fr))',
        }}
      >
        {media.slice(0, 6).map((m) => (
          <MediaTile key={m.id} item={m} small chosen={m.id === chosen?.id} />
        ))}
      </div>
      <TextField label={t('p1.media.alt')} value={chosen?.alt ?? ''} help={t('p1.media.altHelp')} />
    </Sheet>
  );
}
