import { fireEvent, render, screen } from '@testing-library/react';
import { useEffect, useState } from 'react';
import { Pressable, Text } from 'react-native';
import { expect, it, vi } from 'vitest';

/** A button that turns on by itself, from a timer: a render no test event caused. */
function TurnsOn({ onPress }: { onPress: () => void }) {
  const [on, setOn] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setOn(true), 10);
    return () => clearTimeout(timer);
  }, []);
  return (
    <Pressable role="button" disabled={!on} onPress={onPress}>
      <Text>{on ? 'On' : 'Off'}</Text>
    </Pressable>
  );
}

// test/setup.ts: without its event wrapper this click, the moment "On" shows, is dropped.
it('a press the moment a button shows reaches it, before its effects would have run', async () => {
  const onPress = vi.fn();
  render(<TurnsOn onPress={onPress} />);
  await new Promise<void>((shown) => {
    const watch = new MutationObserver(() => {
      if (!screen.queryByText('On')) return;
      watch.disconnect();
      shown();
    });
    watch.observe(document.body, { subtree: true, childList: true, characterData: true });
  });
  fireEvent.click(screen.getByRole('button'));
  expect(onPress).toHaveBeenCalledOnce();
});
