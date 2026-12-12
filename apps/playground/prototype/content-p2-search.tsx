// Draft P2's Ctrl K search: results grouped by section, the matched words highlighted, and the
// keys that move, open and close. At a phone's width it fills the screen.
import { Icon } from '../../../packages/admin-shell/src/components/Icon.tsx';
import { type Snippet, searchGroups, searchQuery } from './content-p2-data-site.ts';
import {
  control,
  Data,
  hairline,
  Kbd,
  labelText,
  mutedText,
  smallText,
  strongText,
} from './content-p2-ui.tsx';
import { useP2T } from './content-p2-words.ts';

function Marked({ parts }: { parts: Snippet }) {
  return (
    <Data>
      {parts.map((p, i) =>
        typeof p === 'string' ? (
          p
        ) : (
          <mark
            // biome-ignore lint/suspicious/noArrayIndexKey: the parts of one fixed snippet
            key={i}
            style={{
              background: 'var(--brand-tint-strong)',
              color: 'var(--text-strong)',
              borderRadius: 'var(--radius-xs)',
            }}
          >
            {p.match}
          </mark>
        ),
      )}
    </Data>
  );
}

function Hint({ keys, text }: { keys: string[]; text: string }) {
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 'var(--space-1)' }}>
      {keys.map((k) => (
        <Kbd key={k}>{k}</Kbd>
      ))}
      <span>{text}</span>
    </span>
  );
}

export function SearchDialog({ phone }: { phone?: boolean }) {
  const t = useP2T();
  const count = searchGroups.reduce((n, g) => n + g.results.length, 0);
  let row = 0;
  return (
    <div
      style={{
        position: phone ? 'relative' : 'absolute',
        inset: phone ? undefined : 0,
        minBlockSize: phone ? '100vh' : undefined,
        zIndex: 3,
        display: 'flex',
        justifyContent: 'center',
        alignItems: 'flex-start',
        paddingBlockStart: phone ? 0 : 'var(--space-20)',
        background: phone ? 'var(--surface-overlay)' : 'var(--surface-scrim)',
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t('p2.search.label')}
        style={{
          display: 'flex',
          flexDirection: 'column',
          inlineSize: phone ? '100%' : '40rem',
          minBlockSize: phone ? '100vh' : undefined,
          background: 'var(--surface-overlay)',
          border: phone ? 'none' : hairline,
          borderRadius: phone ? 0 : 'var(--radius-overlay)',
          boxShadow: 'var(--shadow-overlay)',
          overflow: phone ? 'visible' : 'hidden',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 'var(--space-2)',
            paddingInline: 'var(--space-4)',
            borderBlockEnd: hairline,
          }}
        >
          <span style={{ color: 'var(--text-muted)', display: 'inline-flex' }}>
            <Icon name="search" size="var(--icon-md)" />
          </span>
          <input
            aria-label={t('p2.search.label')}
            placeholder={t('p2.search.label')}
            defaultValue={searchQuery}
            translate="no"
            style={{
              ...strongText,
              flex: 1,
              minInlineSize: 0,
              blockSize: 'var(--control-xl)',
              border: 'none',
              outline: 'none',
              background: 'transparent',
              fontWeight: 'var(--weight-regular)',
            }}
          />
          {phone ? (
            <a href="#top" style={{ ...control(true), color: 'var(--text-link)' }}>
              {t('p2.search.cancel')}
            </a>
          ) : (
            <Kbd>{t('p2.search.esc')}</Kbd>
          )}
        </div>
        <div
          style={{
            flex: 1,
            overflowY: phone ? 'visible' : 'auto',
            padding: 'var(--space-2)',
            display: 'grid',
            alignContent: 'start',
            gap: 'var(--space-3)',
          }}
        >
          <p
            style={{
              ...mutedText,
              paddingInline: 'var(--space-3)',
              paddingBlockStart: 'var(--space-2)',
            }}
          >
            {t('p2.search.results', { count })}
          </p>
          {searchGroups.map((g) => (
            <section key={g.id} style={{ display: 'grid', gap: 'var(--space-1)' }}>
              <h3 style={{ ...labelText, paddingInline: 'var(--space-3)' }}>
                <Data>{g.section}</Data>
              </h3>
              {g.results.map((r) => {
                const on = row++ === 0;
                return (
                  <a
                    key={r.id}
                    href="#top"
                    aria-current={on ? 'true' : undefined}
                    style={{
                      display: 'flex',
                      gap: 'var(--space-3)',
                      alignItems: 'flex-start',
                      padding: 'var(--space-3)',
                      borderRadius: 'var(--radius-sm)',
                      textDecoration: 'none',
                      background: on ? 'var(--surface-selected)' : 'transparent',
                    }}
                  >
                    <span
                      style={{
                        color: 'var(--text-muted)',
                        display: 'inline-flex',
                        paddingBlockStart: 'var(--space-1)',
                      }}
                    >
                      <Icon name="file-text" size="var(--icon-sm)" />
                    </span>
                    <span style={{ flex: 1, display: 'grid', gap: 'var(--space-1)' }}>
                      <span style={{ ...strongText, fontSize: 'var(--font-size-body-sm)' }}>
                        <Marked parts={r.title} />
                      </span>
                      <span style={smallText}>
                        <Marked parts={r.text} />
                      </span>
                    </span>
                    {on && !phone && (
                      <span style={{ color: 'var(--text-muted)', display: 'inline-flex' }}>
                        <Icon name="chevron-right" size="var(--icon-sm)" />
                      </span>
                    )}
                  </a>
                );
              })}
            </section>
          ))}
        </div>
        {!phone && (
          <div
            style={{
              ...mutedText,
              display: 'flex',
              gap: 'var(--space-5)',
              paddingBlock: 'var(--space-3)',
              paddingInline: 'var(--space-4)',
              borderBlockStart: hairline,
            }}
          >
            <Hint keys={['↑', '↓']} text={t('p2.search.move')} />
            <Hint keys={[t('p2.search.enter')]} text={t('p2.search.open')} />
            <Hint keys={[t('p2.search.esc')]} text={t('p2.search.close')} />
          </div>
        )}
      </div>
    </div>
  );
}
