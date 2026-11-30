import { cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { at, bodies, click, fixture, poll } from './test/turn-fixture.tsx';

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  try {
    cleanup();
  } finally {
    vi.useRealTimers();
  }
});

const unsent = 'Your message wasn’t sent. Send it again.';
const box = () => screen.getByRole('textbox', { name: 'About: Brief' });

async function sendWords(f: Awaited<ReturnType<typeof fixture>>, text: string) {
  fireEvent.change(box(), { target: { value: text } });
  await click('Send');
  expect(bodies(f, '/send').at(-1)).toEqual({ text });
  expect(box()).toHaveProperty('value', '');
}

it('gives the words back when the agent never read them, and does not repeat them after the next send', async () => {
  const f = await fixture('idle');
  await sendWords(f, 'Make it short');
  f.current.state = 'failed';
  f.current.messages.push(
    { from: 'system', text: unsent, at, unsent: true },
    { from: 'system', text: 'Claude stopped.', at, detail: 'stderr' },
    { from: 'system', text: '', at, end: { seconds: 1, failed: true } },
  );
  await poll();
  expect(box()).toHaveProperty('value', 'Make it short');
  expect(screen.getByText(unsent)).toBeTruthy();
  // More polls of the same ended turn never put it back again.
  fireEvent.change(box(), { target: { value: '' } });
  await poll(2);
  expect(box()).toHaveProperty('value', '');
  fireEvent.change(box(), { target: { value: 'Make it short' } });
  await click('Send');
  expect(bodies(f, '/send').filter((b) => b.text === 'Make it short')).toHaveLength(2);
  expect(box()).toHaveProperty('value', '');
  f.current.state = 'idle';
  f.current.messages.push({ from: 'system', text: '', at, end: { seconds: 2 } });
  await poll(2);
  expect(box()).toHaveProperty('value', '');
});

it('does not overwrite words the person has typed since, and keeps a normal failure cleared', async () => {
  const f = await fixture('idle');
  await sendWords(f, 'First words');
  fireEvent.change(box(), { target: { value: 'Newer words' } });
  f.current.state = 'failed';
  f.current.messages.push(
    { from: 'system', text: unsent, at, unsent: true },
    { from: 'system', text: '', at, end: { seconds: 1, failed: true } },
  );
  await poll();
  expect(box()).toHaveProperty('value', 'Newer words');
  fireEvent.change(box(), { target: { value: '' } });
  await sendWords(f, 'Output words');
  f.current.state = 'failed';
  f.current.messages.push(
    { from: 'agent', text: 'I started.', at },
    { from: 'system', text: 'Claude stopped.', at, detail: 'stderr' },
    { from: 'system', text: '', at, end: { seconds: 1, failed: true } },
  );
  await poll();
  expect(box()).toHaveProperty('value', '');
});
