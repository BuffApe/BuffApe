// The showcase of the core controls: Button and IconButton, Chip, Banner, Icon, Text and Switch,
// each state side by side.
import { useT } from '@buffcore/i18n/react';
import {
  Banner,
  Button,
  type ButtonVariant,
  Chip,
  type ControlSize,
  Icon,
  IconButton,
  type IconName,
  Switch,
  Text,
  type TextVariant,
  type Tone,
} from '@buffcore/ui';
import { Board, noop, Row, State } from './board.tsx';

const VARIANTS: readonly ButtonVariant[] = ['primary', 'secondary', 'ghost', 'tonal', 'danger'];
const SIZES: readonly ControlSize[] = ['sm', 'md', 'lg'];
const TONES: readonly Tone[] = [
  'neutral',
  'brand',
  'success',
  'attention',
  'error',
  'info',
  'not-started',
];

export function ButtonShowcase() {
  const t = useT();
  const save = t('shell.showcase.sample.save');
  return (
    <Board name="button">
      {VARIANTS.map((variant) => (
        <State key={variant} label={variant}>
          <Button variant={variant} onPress={noop}>
            {save}
          </Button>
        </State>
      ))}
      {SIZES.map((size) => (
        <State key={size} label={size}>
          <Button size={size} icon="plus" onPress={noop}>
            {t('shell.showcase.sample.add')}
          </Button>
        </State>
      ))}
      <State label="disabled">
        <Button disabled>{save}</Button>
      </State>
      <State label="loading">
        <Button loading>{save}</Button>
      </State>
      <State label="iconButton">
        <Row>
          <IconButton icon="settings" label={t('shell.showcase.sample.settings')} onPress={noop} />
          <IconButton
            icon="bell"
            variant="secondary"
            label={t('shell.showcase.sample.notifications')}
            onPress={noop}
          />
          <IconButton icon="star" pressed label={t('shell.showcase.sample.star')} onPress={noop} />
          <IconButton icon="x" disabled label={t('shell.showcase.sample.close')} />
        </Row>
      </State>
    </Board>
  );
}

export function ChipShowcase() {
  const t = useT();
  return (
    <Board name="chip">
      {TONES.map((tone) => (
        <State key={tone} label={tone}>
          <Row>
            <Chip tone={tone}>{t(`shell.showcase.tone.${tone}`)}</Chip>
            <Chip tone={tone} solid>
              {t(`shell.showcase.tone.${tone}`)}
            </Chip>
            <Chip tone={tone} size="sm" icon="tag">
              {t(`shell.showcase.tone.${tone}`)}
            </Chip>
          </Row>
        </State>
      ))}
    </Board>
  );
}

export function BannerShowcase() {
  const t = useT();
  const tones: readonly Tone[] = ['info', 'success', 'attention', 'error'];
  return (
    <Board name="banner">
      {tones.map((tone) => (
        <State key={tone} label={tone} wide>
          <Banner tone={tone} title={t(`shell.showcase.tone.${tone}`)}>
            {t('shell.showcase.sample.bannerBody')}
          </Banner>
        </State>
      ))}
      <State label="withAction" wide>
        <Banner
          tone="info"
          action={
            <Button size="sm" variant="secondary" onPress={noop}>
              {t('shell.showcase.sample.retry')}
            </Button>
          }
          onDismiss={noop}
          dismissLabel={t('shell.showcase.sample.close')}
        >
          {t('shell.showcase.sample.bannerBody')}
        </Banner>
      </State>
    </Board>
  );
}

const ICON_SAMPLES: readonly IconName[] = [
  'house',
  'settings',
  'bell',
  'search',
  'user',
  'calendar',
  'arrow-left',
  'arrow-right',
  'check',
  'triangle-alert',
  'phone',
  'zap',
];

export function IconShowcase() {
  const t = useT();
  const labels: Partial<Record<IconName, string>> = {
    phone: t('shell.showcase.sample.phone'),
    zap: t('shell.showcase.sample.zap'),
  };
  return (
    <Board name="icon">
      {(['sm', 'md', 'lg'] as const).map((size) => (
        <State key={size} label={size} wide>
          <Row>
            {ICON_SAMPLES.map((name) => (
              <Icon key={name} name={name} size={size} label={labels[name]} />
            ))}
          </Row>
        </State>
      ))}
      <State label="colored" wide>
        <Row>
          <Icon name="circle-check" color="success-ink" label={t('shell.showcase.tone.success')} />
          <Icon name="circle-alert" color="error-ink" label={t('shell.showcase.tone.error')} />
          <Icon name="info" color="info-ink" label={t('shell.showcase.tone.info')} />
        </Row>
      </State>
    </Board>
  );
}

const TEXT_VARIANTS: readonly TextVariant[] = [
  'display',
  'heading-2',
  'heading-3',
  'title',
  'body-lg',
  'body',
  'body-sm',
  'label',
  'caption',
];

export function TextShowcase() {
  const t = useT();
  return (
    <Board name="text">
      {TEXT_VARIANTS.map((variant) => (
        <State key={variant} label={variant} wide>
          <Text variant={variant}>{t('shell.showcase.sample.sentence')}</Text>
        </State>
      ))}
      <State label="muted" wide>
        <Text color="text-muted">{t('shell.showcase.sample.sentence')}</Text>
      </State>
    </Board>
  );
}

export function SwitchShowcase() {
  const t = useT();
  const label = t('shell.showcase.sample.reminders');
  return (
    <Board name="switch">
      <State label="off">
        <Switch label={label} onChange={noop} />
      </State>
      <State label="on">
        <Switch label={label} on onChange={noop} />
      </State>
      <State label="disabled">
        <Switch label={label} disabled />
      </State>
      <State label="disabledOn">
        <Switch label={label} on disabled />
      </State>
    </Board>
  );
}
