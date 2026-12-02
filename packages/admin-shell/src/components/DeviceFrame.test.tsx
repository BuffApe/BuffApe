import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { DeviceFrame } from './DeviceFrame.tsx';

describe('a device frame', () => {
  const box = () => screen.getByTitle('Scene').parentElement as HTMLElement;

  it('shows a desktop scene at 1440 by 900, or at the product’s own desktop frame', () => {
    const f = render(
      <DeviceFrame src="https://app.example.test/_scene" frame="desktop" title="Scene" />,
    );
    expect([box().style.width, box().style.height]).toEqual(['1440px', '900px']);
    f.rerender(
      <DeviceFrame
        src="https://app.example.test/_scene"
        frame="desktop"
        size={{ width: 1280, height: 800 }}
        title="Scene"
      />,
    );
    expect([box().style.width, box().style.height]).toEqual(['1280px', '800px']);
  });
});
