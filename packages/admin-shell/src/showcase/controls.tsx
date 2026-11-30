// The showcase of the console's controls: buttons, chips, badges, icons and switches.
import { useT } from '@buffcore/i18n/react';
import { Badge } from '../components/Badge.tsx';
import { Button } from '../components/Button.tsx';
import { Chip } from '../components/Chip.tsx';
import { CopyButton } from '../components/CopyButton.tsx';
import { EnvBadge } from '../components/EnvBadge.tsx';
import { Icon } from '../components/Icon.tsx';
import { IconButton } from '../components/IconButton.tsx';
import { Switch } from '../components/Switch.tsx';
import type { Tone } from '../components/tone.ts';
import { Board, row, State, tap } from './board.tsx';

export function ButtonShowcase() {
  const t = useT();
  const save = t('admin.showcase.sample.save');
  return (
    <Board name="Button">
      <State label={t('admin.showcase.state.variants')}>
        <div style={row}>
          <Button onClick={tap}>{save}</Button>
          <Button variant="secondary">{t('admin.showcase.sample.cancel')}</Button>
          <Button variant="ghost">{t('admin.showcase.sample.more')}</Button>
          <Button variant="tonal">{t('admin.showcase.sample.add')}</Button>
          <Button variant="danger">{t('admin.showcase.sample.delete')}</Button>
        </div>
      </State>
      <State label={t('admin.showcase.state.sizes')}>
        <div style={row}>
          <Button size="sm">{save}</Button>
          <Button size="md">{save}</Button>
          <Button size="lg">{save}</Button>
        </div>
      </State>
      <State label={t('admin.showcase.state.withIcons')}>
        <div style={row}>
          <Button icon="plus">{t('admin.showcase.sample.add')}</Button>
          <Button variant="secondary" iconEnd="chevron-right">
            {t('admin.showcase.sample.next')}
          </Button>
        </div>
      </State>
      <State label={t('admin.showcase.state.disabledLoading')}>
        <div style={row}>
          <Button disabled>{save}</Button>
          <Button variant="secondary" disabled>
            {t('admin.showcase.sample.cancel')}
          </Button>
          <Button loading>{save}</Button>
        </div>
      </State>
      <State label={t('admin.showcase.state.fullWidth')} wide>
        <Button fullWidth>{save}</Button>
      </State>
    </Board>
  );
}

export function IconButtonShowcase() {
  const t = useT();
  const label = t('admin.showcase.sample.settings');
  return (
    <Board name="IconButton">
      <State label={t('admin.showcase.state.variants')}>
        <div style={row}>
          <IconButton icon="settings" label={label} onClick={tap} />
          <IconButton icon="settings" label={label} variant="secondary" />
        </div>
      </State>
      <State label={t('admin.showcase.state.sizes')}>
        <div style={row}>
          <IconButton icon="search" label={label} size="sm" />
          <IconButton icon="search" label={label} size="md" />
          <IconButton icon="search" label={label} size="lg" />
        </div>
      </State>
      <State label={t('admin.showcase.state.pressedDisabled')}>
        <div style={row}>
          <IconButton icon="filter" label={label} pressed />
          <IconButton icon="filter" label={label} disabled />
        </div>
      </State>
    </Board>
  );
}

const TONES: readonly Tone[] = ['neutral', 'brand', 'success', 'attention', 'error', 'info'];

export function ChipShowcase() {
  const t = useT();
  const word = t('admin.showcase.sample.tag');
  return (
    <Board name="Chip">
      <State label={t('admin.showcase.state.tones')}>
        <div style={row}>
          {TONES.map((tone) => (
            <Chip key={tone} tone={tone}>
              {word}
            </Chip>
          ))}
        </div>
      </State>
      <State label={t('admin.showcase.state.solid')}>
        <div style={row}>
          {TONES.map((tone) => (
            <Chip key={tone} tone={tone} solid>
              {word}
            </Chip>
          ))}
        </div>
      </State>
      <State label={t('admin.showcase.state.smallWithIcon')}>
        <div style={row}>
          <Chip size="sm">{word}</Chip>
          <Chip icon="tag" tone="brand">
            {word}
          </Chip>
        </div>
      </State>
    </Board>
  );
}

export function BadgeShowcase() {
  const t = useT();
  return (
    <Board name="Badge">
      <State label={t('admin.showcase.state.statuses')}>
        <div style={row}>
          <Badge status="healthy" />
          <Badge status="degraded" />
          <Badge status="down" />
          <Badge status="unknown" />
        </div>
      </State>
      <State label={t('admin.showcase.state.tones')}>
        <div style={row}>
          {TONES.map((tone) => (
            <Badge key={tone} tone={tone} icon="info">
              {t('admin.showcase.sample.fact')}
            </Badge>
          ))}
        </div>
      </State>
    </Board>
  );
}

export function EnvBadgeShowcase() {
  const t = useT();
  return (
    <Board name="EnvBadge">
      <State label={t('admin.showcase.state.environments')}>
        <div style={row}>
          <EnvBadge env="development" />
          <EnvBadge env="preview" />
          <EnvBadge env="staging" />
          <EnvBadge env="production" />
        </div>
      </State>
    </Board>
  );
}

export function IconShowcase() {
  const t = useT();
  return (
    <Board name="Icon">
      <State label={t('admin.showcase.state.sizes')}>
        <div style={{ ...row, color: 'var(--text-body)' }}>
          <Icon name="bell" size="var(--icon-sm)" />
          <Icon name="bell" size="var(--icon-md)" />
          <Icon name="bell" size="var(--icon-lg)" />
        </div>
      </State>
      <State label={t('admin.showcase.state.labelledMirrored')}>
        <div style={{ ...row, color: 'var(--text-body)' }}>
          <Icon name="circle-check" label={t('admin.showcase.sample.done')} />
          <Icon name="chevron-right" mirror />
          <Icon name="arrow-left" mirror />
        </div>
      </State>
    </Board>
  );
}

export function CopyButtonShowcase() {
  const t = useT();
  return (
    <Board name="CopyButton">
      <State label={t('admin.showcase.state.sizes')}>
        <div style={row}>
          <CopyButton
            text="ak_test_0000"
            label={t('admin.showcase.sample.copy')}
            copiedLabel={t('admin.showcase.sample.copied')}
          />
          <CopyButton
            text="ak_test_0000"
            size="md"
            label={t('admin.showcase.sample.copy')}
            copiedLabel={t('admin.showcase.sample.copied')}
          />
        </div>
      </State>
    </Board>
  );
}

export function SwitchShowcase() {
  const t = useT();
  const label = t('admin.showcase.sample.emails');
  return (
    <Board name="Switch">
      <State label={t('admin.showcase.state.onOff')}>
        <div style={row}>
          <Switch on label={label} onChange={tap} />
          <Switch label={label} onChange={tap} />
        </div>
      </State>
      <State label={t('admin.showcase.state.disabled')}>
        <div style={row}>
          <Switch on disabled label={label} />
          <Switch disabled label={label} />
        </div>
      </State>
    </Board>
  );
}
