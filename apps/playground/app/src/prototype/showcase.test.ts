import { expect, it } from 'vitest';
import { showcase } from '../../../design/showcase.ts';

it.each([
  ['design-ui-theme-text', 'ThemeTextShowcase'],
  ['design-ui-text-tabular', 'TextTabularShowcase'],
  ['design-ui-text-field-quiet', 'TextFieldQuietShowcase'],
  ['design-ui-text-field-pill', 'TextFieldPillShowcase'],
] as const)('draws %s in the app showcase', (key, view) => {
  expect(showcase.find((scene) => scene.key === key)).toMatchObject({ surface: 'app', view });
});
