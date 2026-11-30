import { useLocale, useT } from '@buffcore/i18n/react';
import { Text, TextField } from '@buffcore/ui';
import { Board, noop, State } from './board.tsx';

export function TextTabularShowcase() {
  const { locale } = useLocale();
  const number = new Intl.NumberFormat(locale, { useGrouping: false });
  return (
    <Board name="textTabular">
      <State label="plain">
        <Text>{number.format(1111)}</Text>
        <Text>{number.format(8888)}</Text>
      </State>
      <State label="tabular">
        <Text tabular>{number.format(1111)}</Text>
        <Text tabular>{number.format(8888)}</Text>
      </State>
    </Board>
  );
}

function FieldVariants({ variant }: { variant: 'quiet' | 'pill' }) {
  const t = useT();
  const label = t('shell.showcase.sample.email');
  const value = t('shell.showcase.sample.emailValue');
  return (
    <Board name={variant === 'quiet' ? 'textFieldQuiet' : 'textFieldPill'}>
      <State label="empty">
        <TextField variant={variant} label={label} value="" placeholder={value} onChange={noop} />
      </State>
      <State label="focused">
        <TextField variant={variant} label={label} value={value} onChange={noop} autoFocus />
      </State>
      <State label="error">
        <TextField
          variant={variant}
          label={label}
          value={t('shell.showcase.sample.wrongEmail')}
          error={t('shell.showcase.sample.error')}
          onChange={noop}
        />
      </State>
      <State label="disabled">
        <TextField variant={variant} label={label} value={value} disabled />
      </State>
    </Board>
  );
}

export const TextFieldQuietShowcase = () => <FieldVariants variant="quiet" />;
export const TextFieldPillShowcase = () => <FieldVariants variant="pill" />;
