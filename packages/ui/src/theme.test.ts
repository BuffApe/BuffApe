import { Platform } from 'react-native';
import { expect, it } from 'vitest';
import { face } from './theme.ts';

it('uses CSS generic keywords and quotes named faces on the web', () => {
  expect(face('ui-sans-serif')).toBe('ui-sans-serif, system-ui, sans-serif');
  expect(face('Space Face')).toBe('"Space Face", system-ui, sans-serif');
  expect(face('Face "Name" \\ Test')).toBe(
    String.raw`"Face \"Name\" \\ Test", system-ui, sans-serif`,
  );
});

it.each([
  ['ios', 'System', 'Menlo'],
  ['android', 'sans-serif', 'monospace'],
] as const)('maps generic faces and preserves named faces on %s', (os, system, mono) => {
  const original = Platform.OS;
  try {
    Platform.OS = os;
    expect(face('system-ui')).toBe(system);
    expect(face('monospace')).toBe(mono);
    expect(face('ui-monospace')).toBe(mono);
    expect(face('Inter')).toBe('Inter');
  } finally {
    Platform.OS = original;
  }
});
