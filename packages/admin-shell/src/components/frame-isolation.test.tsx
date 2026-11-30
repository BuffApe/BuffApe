import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { DeviceFrame } from './DeviceFrame.tsx';
import { IsolatedFrames, isolatedFrameAllowed } from './frame-isolation.tsx';

describe('the studio contains its existing scene and comparison frames too', () => {
  it('sandboxes a distinct-origin scene and leaves the standalone viewer compatible', () => {
    const f = render(
      <IsolatedFrames reason="Cannot show this app">
        <DeviceFrame src="https://app.example.test/_scene?key=one" frame="phone" title="Scene" />
      </IsolatedFrames>,
    );
    expect(screen.getByTitle('Scene').getAttribute('sandbox')).toBe(
      'allow-scripts allow-same-origin',
    );
    expect(screen.getByTitle('Scene').getAttribute('referrerpolicy')).toBe('no-referrer');
    f.rerender(
      <DeviceFrame src="https://app.example.test/_scene?key=one" frame="phone" title="Scene" />,
    );
    expect(screen.getByTitle('Scene').getAttribute('sandbox')).toBeNull();
  });
  it('refuses a same-origin scene in the studio instead of weakening its sandbox', () => {
    render(
      <IsolatedFrames reason="Cannot show this app">
        <DeviceFrame src={`${location.origin}/_scene?key=one`} frame="phone" title="Scene" />
      </IsolatedFrames>,
    );
    expect(screen.queryByTitle('Scene')).toBeNull();
    expect(screen.getByText('Cannot show this app')).toBeTruthy();
  });
  it('never makes containment depend on whether a translation is empty', () => {
    render(
      <IsolatedFrames reason="">
        <DeviceFrame src="https://app.example.test/_scene" frame="phone" title="Scene" />
      </IsolatedFrames>,
    );
    expect(screen.getByTitle('Scene').getAttribute('sandbox')).toBe(
      'allow-scripts allow-same-origin',
    );
  });
  it('refuses an authority alias that only changes scheme, as the existing hosted write gate trusts that authority', () => {
    expect(
      isolatedFrameAllowed('https://studio.example.test/_scene', 'http://studio.example.test/'),
    ).toBe(false);
  });
  it.each([
    'javascript:x',
    'data:text/html,x',
    'https://user:pass@app.example.test/_scene',
    'https://studio.example.test/_scene',
    'http://app.example.test/_scene',
  ])('refuses %s inside HTTPS studio', (src) => {
    expect(isolatedFrameAllowed(src, 'https://studio.example.test/')).toBe(false);
  });
});
