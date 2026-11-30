import './theme-browser-look.ts';
import { createScene } from '@buffcore/app-shell/prototype';
import { useT } from '@buffcore/i18n/react';
import type { NativeTheme } from '@buffcore/tokens';
import { Button, Text, useTheme } from '@buffcore/ui';
import { AppRegistry, Pressable, View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';

function InkPairs() {
  const t = useT();
  const { color, size } = useTheme();
  return (
    <div style={{ background: color['surface-page'] }}>
      <Button variant="secondary">{t('test.cancel')}</Button>
      <Button>{t('test.save')}</Button>
      <Text>{t('test.body')}</Text>
      <Text color="text-strong">{t('test.strong')}</Text>
      <div style={{ background: color['success-solid'] }}>
        <Text color="success-on-solid">{t('test.done')}</Text>
      </div>
      <div role="status" style={{ background: color['surface-inverse'] }}>
        <Pressable role="button" style={{ minHeight: size.target }}>
          <Text color="text-inverse">{t('test.undo')}</Text>
        </Pressable>
      </div>
      <View testID="shadow" style={styles.shadow} />
    </div>
  );
}

const styles = StyleSheet.create((theme: NativeTheme) => ({
  shadow: {
    shadowColor: theme.color['text-strong'],
    shadowOpacity: 0.2,
    shadowRadius: theme.space['space-1'],
  },
}));

const Scene = createScene({
  scenes: {
    scenes: [
      { key: 'ink', title: 'Ink', surface: 'app', frame: 'phone', view: 'InkPairs', props: {} },
    ],
    flows: [],
  },
  views: { InkPairs },
  catalogs: [
    {
      en: {
        'test.body': 'Details',
        'test.cancel': 'Cancel',
        'test.done': 'Done',
        'test.save': 'Save',
        'test.strong': 'Summary',
        'test.undo': 'Undo',
      },
    },
  ],
});

const root = document.getElementById('root');
if (!root) throw new Error('Expected scene root');
const mode = new URLSearchParams(location.search).get('mode');
AppRegistry.registerComponent('InkPairs', () => () => (
  <Scene scene="ink" mode={mode ?? undefined} />
));
AppRegistry.runApplication('InkPairs', { rootTag: root });
