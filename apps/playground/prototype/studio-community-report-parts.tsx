// Draft C9's pieces inside the report sheet: the captured tab with boxes drawn to hide parts, the
// paste fallback, the details list with each line removable, and the last agent turn shown in full.
import type { CSSProperties } from 'react';
import { Button } from '../../../packages/admin-shell/src/components/Button.tsx';
import { Disclosure } from '../../../packages/admin-shell/src/components/Disclosure.tsx';
import { Icon } from '../../../packages/admin-shell/src/components/Icon.tsx';
import { IconButton } from '../../../packages/admin-shell/src/components/IconButton.tsx';
import {
  bodyText,
  captionText,
  monoText,
} from '../../../packages/admin-shell/src/components/styles.ts';
import type { StudioCommunityProps } from './studio-community-data.ts';
import { useCommunityT } from './studio-community-words.ts';

const tap = () => {};
const label: CSSProperties = {
  ...captionText,
  margin: 0,
  color: 'var(--text-strong)',
  fontWeight: 'var(--weight-bold)',
};
const bar = (inline: string, block = 'var(--space-2)'): CSSProperties => ({
  inlineSize: inline,
  blockSize: block,
  borderRadius: 'var(--radius-pill)',
  background: 'var(--border-default)',
});
const hide: CSSProperties = {
  position: 'absolute',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  background: 'var(--text-strong)',
  color: 'var(--text-inverse)',
  borderRadius: 'var(--radius-control)',
  outline: 'var(--border-width-control) dashed var(--brand-solid)',
  outlineOffset: 'var(--border-width-control)',
};

/** The studio's tab as it was, drawn small: the app, the panel and two boxes hiding parts. */
export function CapturedTab() {
  const t = useCommunityT();
  return (
    <section style={{ display: 'grid', gap: 'var(--space-2)' }}>
      <h3 style={label}>{t('community.report.picture')}</h3>
      <p style={{ ...captionText, fontWeight: 'var(--weight-regular)', margin: 0 }}>
        {t('community.report.picture.note')}
      </p>
      <div
        style={{
          position: 'relative',
          aspectRatio: '16 / 9',
          background: 'var(--surface-page)',
          border: 'var(--border-width-hairline) solid var(--border-default)',
          borderRadius: 'var(--radius-control)',
          overflow: 'hidden',
          display: 'grid',
          gridTemplateRows: 'var(--space-5) 1fr',
        }}
      >
        <div
          style={{
            background: 'var(--surface-canvas)',
            display: 'flex',
            gap: 'var(--space-2)',
            alignItems: 'center',
            paddingInline: 'var(--space-2)',
          }}
        >
          <span style={bar('15%')} />
          <span style={{ flex: 1 }} />
          <span style={bar('8%')} />
        </div>
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: '1fr 35%',
            gap: 'var(--space-2)',
            padding: 'var(--space-2)',
          }}
        >
          <div
            style={{
              background: 'var(--surface-sunken)',
              borderRadius: 'var(--radius-control)',
              display: 'grid',
              alignContent: 'start',
              gap: 'var(--space-2)',
              padding: 'var(--space-3)',
            }}
          >
            <span style={bar('60%', 'var(--space-3)')} />
            <span style={bar('80%')} />
            <span style={bar('70%')} />
          </div>
          <div style={{ display: 'grid', alignContent: 'start', gap: 'var(--space-2)' }}>
            <span style={bar('90%')} />
            <span style={bar('70%')} />
            <span style={bar('85%')} />
          </div>
        </div>
        <HideBox
          at={{
            insetBlockStart: '22%',
            insetInlineStart: '6%',
            inlineSize: '34%',
            blockSize: '16%',
          }}
        />
        <HideBox
          at={{ insetBlockStart: '40%', insetInlineEnd: '4%', inlineSize: '30%', blockSize: '22%' }}
        />
      </div>
      <span style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-2)' }}>
        <Button size="sm" variant="secondary" icon="pencil" onClick={tap}>
          {t('community.report.picture.box')}
        </Button>
        <Button size="sm" variant="ghost" icon="x" onClick={tap}>
          {t('community.report.picture.remove')}
        </Button>
      </span>
    </section>
  );
}

function HideBox({ at }: { at: CSSProperties }) {
  const t = useCommunityT();
  return (
    <span style={{ ...hide, ...at }}>
      <span style={{ ...captionText, color: 'inherit' }}>
        {t('community.report.picture.hidden')}
      </span>
    </span>
  );
}

/** Pasting or attaching a picture, when the tab could not be captured. */
export function PastePicture() {
  const t = useCommunityT();
  return (
    <section style={{ display: 'grid', gap: 'var(--space-2)' }}>
      <h3 style={label}>{t('community.report.picture')}</h3>
      <div
        style={{
          display: 'grid',
          justifyItems: 'center',
          gap: 'var(--space-2)',
          padding: 'var(--space-5)',
          border: 'var(--border-width-control) dashed var(--border-default)',
          borderRadius: 'var(--radius-control)',
          color: 'var(--text-muted)',
        }}
      >
        <Icon name="image" size="var(--icon-lg)" />
        <p style={{ ...bodyText, margin: 0 }}>{t('community.report.paste')}</p>
        <Button size="sm" variant="secondary" icon="upload" onClick={tap}>
          {t('community.report.paste.attach')}
        </Button>
      </div>
    </section>
  );
}

type Report = StudioCommunityProps['report'];

export function DetailsList({ details, open }: { details: Report['details']; open: boolean }) {
  const t = useCommunityT();
  return (
    <Disclosure
      summary={t('community.report.details', { count: details.length })}
      defaultOpen={open}
    >
      <p style={{ ...captionText, fontWeight: 'var(--weight-regular)', margin: 0 }}>
        {t('community.report.details.note')}
      </p>
      <ul style={{ margin: 0, padding: 0, listStyle: 'none' }}>
        {details.map(({ id, value }) => {
          const name = t(`community.report.detail.${id}`);
          return (
            <li
              key={id}
              style={{
                display: 'flex',
                gap: 'var(--space-2)',
                alignItems: 'center',
                paddingBlock: 'var(--space-1)',
                borderBlockEnd: 'var(--border-width-hairline) solid var(--border-hairline)',
              }}
            >
              <span style={{ flex: 1, minInlineSize: 0, display: 'grid' }}>
                <span style={captionText}>{name}</span>
                <span style={{ ...monoText, overflowWrap: 'anywhere' }}>{value}</span>
              </span>
              <IconButton
                icon="x"
                size="sm"
                label={t('community.report.details.remove', { line: name })}
                onClick={tap}
              />
            </li>
          );
        })}
      </ul>
    </Disclosure>
  );
}

export function LastTurn({ turn, agent }: { turn: Report['turn']; agent: string }) {
  const t = useCommunityT();
  const block: CSSProperties = {
    ...bodyText,
    margin: 0,
    padding: 'var(--space-3)',
    background: 'var(--surface-sunken)',
    borderRadius: 'var(--radius-control)',
  };
  return (
    <div style={{ display: 'grid', gap: 'var(--space-2)' }}>
      <span style={captionText}>{t('community.report.turn.asked')}</span>
      <p style={block}>{turn.asked}</p>
      <span style={captionText}>{t('community.report.turn.answered', { agent })}</span>
      <p style={block}>{turn.answered}</p>
    </div>
  );
}
