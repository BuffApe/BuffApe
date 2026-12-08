// The showcase of the device and profile components: DeviceCode, PinPad, ProfileGate,
// ProfilePicker and NotificationList, each state side by side.
import type { T } from '@buffcore/i18n';
import { useLocale, useT } from '@buffcore/i18n/react';
import {
  Button,
  DeviceCode,
  NotificationList,
  PinPad,
  type PinPadLabels,
  ProfileGate,
  ProfilePicker,
} from '@buffcore/ui';
import { useState } from 'react';
import { Board, noop, State } from './board.tsx';

const MINUTE = 60_000;

const pinWords = (t: T): PinPadLabels => ({
  entered: (count, length) => t('shell.showcase.sample.entered', { count, length }),
  delete: t('shell.showcase.sample.delete'),
  wrong: t('shell.showcase.sample.wrongPin'),
  locked: (time) => t('shell.showcase.sample.locked', { time }),
});

export function DeviceCodeShowcase() {
  const t = useT();
  const { locale } = useLocale();
  // Fixed when first drawn, so the countdown runs from ten minutes.
  const [expiresAt] = useState(() => Date.now() + 10 * MINUTE);
  const show = {
    mode: 'show' as const,
    code: '482917',
    codeLabel: (spaced: string) => t('shell.showcase.sample.codeLabel', { code: spaced }),
    expiresLabel: (time: string) => t('shell.showcase.sample.expires', { time }),
    expiredLabel: t('shell.showcase.sample.expired'),
    locale,
  };
  const enter = {
    mode: 'enter' as const,
    length: 6,
    onChange: noop,
    label: t('shell.showcase.sample.code'),
  };
  return (
    <Board name="deviceCode">
      <State label="show">
        <DeviceCode {...show} expiresAt={expiresAt} />
      </State>
      <State label="expired">
        <DeviceCode {...show} expiresAt={0} />
      </State>
      <State label="empty">
        <DeviceCode {...enter} value="" help={t('shell.showcase.sample.help')} />
      </State>
      <State label="error">
        <DeviceCode {...enter} value="4829" error={t('shell.showcase.sample.error')} />
      </State>
      <State label="disabled">
        <DeviceCode {...enter} value="482917" disabled />
      </State>
    </Board>
  );
}

export function PinPadShowcase() {
  const t = useT();
  const { locale } = useLocale();
  const [lockedUntil] = useState(() => Date.now() + 5 * MINUTE);
  const shared = { length: 4, onChange: noop, labels: pinWords(t), locale };
  return (
    <Board name="pinPad">
      <State label="ready">
        <PinPad {...shared} value="12" state="ready" />
      </State>
      <State label="checking">
        <PinPad {...shared} value="1234" state="checking" />
      </State>
      <State label="wrong">
        <PinPad {...shared} value="" state="wrong" />
      </State>
      <State label="locked">
        <PinPad {...shared} value="" state="locked" lockedUntil={lockedUntil} />
      </State>
    </Board>
  );
}

export function ProfileGateShowcase() {
  const t = useT();
  const { locale } = useLocale();
  return (
    <Board name="profileGate">
      <ProfileGate
        open
        title={t('shell.showcase.sample.gate')}
        message={t('shell.showcase.sample.gateMessage')}
        onClose={noop}
        closeLabel={t('shell.showcase.sample.close')}
        length={4}
        value="1"
        onChange={noop}
        labels={pinWords(t)}
        locale={locale}
        actions={
          <Button variant="ghost" onPress={noop}>
            {t('shell.showcase.sample.forgotPin')}
          </Button>
        }
      />
    </Board>
  );
}

export function ProfilePickerShowcase() {
  const t = useT();
  const { locale } = useLocale();
  const profiles = [
    { id: 'p1', name: t('shell.showcase.sample.profileA') },
    { id: 'p2', name: t('shell.showcase.sample.profileB') },
    { id: 'p3', name: t('shell.showcase.sample.profileC') },
  ];
  return (
    <Board name="profilePicker">
      <State label="profiles" wide>
        <ProfilePicker
          title={t('shell.showcase.sample.whoIsHere')}
          profiles={profiles}
          onPick={noop}
          gateLabel={t('shell.showcase.sample.gate')}
          onGate={noop}
          locale={locale}
        />
      </State>
    </Board>
  );
}

export function NotificationListShowcase() {
  const t = useT();
  const { locale } = useLocale();
  const [now] = useState(() => Date.now());
  const items = [
    {
      id: 'n1',
      title: t('shell.showcase.sample.noticeA'),
      body: t('shell.showcase.sample.sentence'),
      at: now - 5 * MINUTE,
      read: false,
      icon: 'bell' as const,
    },
    { id: 'n2', title: t('shell.showcase.sample.noticeB'), at: now - 3 * 60 * MINUTE, read: true },
  ];
  const shared = {
    empty: t('shell.showcase.sample.noNotices'),
    unreadLabel: t('shell.showcase.sample.unread'),
    locale,
    now,
  };
  return (
    <Board name="notificationList">
      <State label="items" wide>
        <NotificationList {...shared} items={items} onOpen={noop} />
      </State>
      <State label="empty" wide>
        <NotificationList {...shared} items={[]} />
      </State>
    </Board>
  );
}
