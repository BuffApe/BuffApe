/**
 * A wait long enough for a busy machine and events that meet the screen as it shows.
 */
import { act, configure } from '@testing-library/react';
import { createElement } from 'react';
import { createRoot } from 'react-dom/client';

// findBy and waitFor wait up to 5 s: screens render in time alone, but not always while every
// package's tests run at once.
configure({ asyncUtilTimeout: 5000 });

// React Native Web's Pressable takes its onPress and disabled from an effect, which React runs a
// moment after it shows a render that no test event caused (a fetch's answer). A click in that
// moment met the old ones: dropped, as when the button had been busy, only while the machine was
// busy. Before each event a render elsewhere runs the effects still pending (React runs them
// before any render), then the event fires inside act, as Testing Library's own wrapper does.
const flusher = createRoot(document.createElement('div'));
let flushes = 0;
configure({
  eventWrapper: (fire) => {
    act(() => flusher.render(createElement('span', { key: flushes++ })));
    let result: unknown;
    act(() => {
      result = fire();
    });
    return result;
  },
});
