// The settings gear's sheet: the development level (its choices and what is always a person's open
// from here), this computer's pages, and help when the studio has it.
import { useT } from '@buffcore/i18n/react';
import { type ReactNode, useContext } from 'react';
import { Button } from '../../../components/Button.tsx';
import { Icon } from '../../../components/Icon.tsx';
import {
  chosenLanguage,
  type LanguageChoice,
  languageOptions,
} from '../../../components/language-options.ts';
import { Select } from '../../../components/Select.tsx';
import { Sheet } from '../../../components/Sheet.tsx';
import { Switch } from '../../../components/Switch.tsx';
import { captionText } from '../../../components/styles.ts';
import { LevelChoiceContext } from '../../app/level-choice.tsx';
import { UsageRow } from '../community/UsageRow.tsx';
import { VersionCheckRow } from '../community/VersionCheckRow.tsx';
import { useVersion } from '../community/VersionProvider.tsx';
import type { Level, StudioPage, StudioProduct } from '../types.ts';
import { useMachine } from './machine.ts';
import { COMPUTER } from './PlaceList.tsx';
import { useStoredFlag } from './stored-choice.ts';

const heading = {
  ...captionText,
  margin: 0,
  padding: 'var(--space-2) var(--space-3) var(--space-1)',
  fontWeight: 'var(--weight-bold)',
} as const;

const note = {
  ...captionText,
  fontWeight: 'var(--weight-regular)',
  margin: 0,
  padding: '0 var(--space-3)',
  display: 'flex',
  gap: 'var(--space-2)',
  alignItems: 'center',
} as const;

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title} style={{ display: 'grid', gap: 'var(--space-1)' }}>
      <h3 style={heading}>{title}</h3>
      {children}
    </section>
  );
}

function Row({
  on,
  onClick,
  children,
}: {
  on?: boolean;
  onClick?: () => void;
  children: ReactNode;
}) {
  return (
    <Button
      variant={on ? 'tonal' : 'ghost'}
      fullWidth
      disabled={!onClick}
      aria-current={on ? 'page' : undefined}
      onClick={onClick}
      style={{ justifyContent: 'flex-start', textAlign: 'start', gap: 'var(--space-3)' }}
    >
      {children}
    </Button>
  );
}

export function SettingsSheet({
  level,
  product,
  places,
  page,
  language,
  onClose,
  onLevel,
  onGo,
  onHelp,
}: {
  level: Level;
  product: StudioProduct;
  places?: readonly StudioPage[];
  page?: StudioPage;
  /** The language select, under the level; left out when not given. */
  language?: LanguageChoice;
  onClose: () => void;
  onLevel: () => void;
  onGo?: (page: StudioPage) => void;
  onHelp?: () => void;
}) {
  const t = useT();
  const machine = useMachine(product);
  // A phone's level chip is an icon: this row says the level in words, Never ask included.
  const name = t(`studio.frame.level.${level}`);
  const never = useContext(LevelChoiceContext)?.neverAsk;
  const computer = places ? COMPUTER.filter(({ id }) => places.includes(id)) : COMPUTER;
  const [chime, setChime] = useStoredFlag('chime', true);
  const versions = useVersion()?.answer;
  return (
    <Sheet title={t('studio.frame.settings')} onClose={onClose}>
      <div style={{ display: 'grid', gap: 'var(--space-4)' }}>
        <Section title={t('studio.level.choices')}>
          <Row onClick={onLevel}>
            <Icon name="sliders-horizontal" size="var(--icon-md)" />
            <span style={{ flex: 1 }}>
              {never ? t('studio.level.neverAsk.chip', { level: name }) : name}
            </span>
            <Icon name="chevron-right" size="var(--icon-sm)" />
          </Row>
          <p style={note}>
            <Icon name="shield-check" size="var(--icon-sm)" />
            <span>{t('studio.frame.settings.person')}</span>
          </p>
          {product.hostLaunched && (
            <p style={note}>
              <Icon name="lock" size="var(--icon-sm)" />
              <span>{t('studio.frame.settings.host')}</span>
            </p>
          )}
        </Section>
        {language && (
          <Section title={t('studio.frame.settings.language')}>
            <Select
              label={t('studio.frame.settings.language')}
              labelHidden
              value={chosenLanguage(language.value)}
              onChange={language.onChange}
              options={languageOptions()}
              style={{ paddingInline: 'var(--space-3)' }}
            />
          </Section>
        )}
        <Section title={t('studio.frame.chime.section')}>
          <span style={{ paddingInline: 'var(--space-3)' }}>
            <Switch on={chime} onChange={setChime} label={t('studio.frame.chime.label')} />
          </span>
          <p style={note}>
            <Icon name="bell" size="var(--icon-sm)" />
            <span>{t('studio.frame.chime.help')}</span>
          </p>
        </Section>
        {versions && (
          <Section title={t('studio.version.section')}>
            <VersionCheckRow note={note} />
          </Section>
        )}
        <UsageRow />
        {computer.length > 0 && (
          <Section title={machine.name}>
            {computer.map(({ id, icon }) => (
              <Row key={id} on={page === id} onClick={onGo && (() => onGo(id))}>
                <Icon name={icon} size="var(--icon-md)" />
                <span style={{ flex: 1 }}>{t(`studio.frame.page.${id}`)}</span>
              </Row>
            ))}
          </Section>
        )}
        {onHelp && (
          <Row onClick={onHelp}>
            <Icon name="circle-help" size="var(--icon-md)" />
            <span style={{ flex: 1 }}>{t('studio.frame.help')}</span>
          </Row>
        )}
      </div>
    </Sheet>
  );
}
