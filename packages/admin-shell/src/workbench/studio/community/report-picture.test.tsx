import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { studioCatalog } from '../i18n/index.ts';
import { DetailsList, LastTurn, PastePicture, ReportPicture } from './ReportParts.tsx';
import { base64Bytes, burnBoxes, captureTab, MAX_PICTURE } from './report-picture.ts';

const wrap = (children: ReactNode) =>
  render(
    <I18nProvider translator={createI18n({ catalogs: [studioCatalog], locale: 'en' })}>
      {children}
    </I18nProvider>,
  );

/** A canvas that records what was drawn and answers PNGs of the sizes given, one per call. */
function fakeCanvas(sizes: number[]) {
  const drawn = { images: 0, boxes: [] as number[][], fill: '' };
  const context = {
    drawImage: () => {
      drawn.images++;
    },
    fillRect: (...box: number[]) => drawn.boxes.push(box),
    set fillStyle(value: string) {
      drawn.fill = value;
    },
  };
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
    () => context as unknown as CanvasRenderingContext2D,
  );
  let call = 0;
  vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockImplementation(
    () => `data:image/png;base64,${'A'.repeat(Math.ceil(((sizes[call++] ?? 3) * 4) / 3))}`,
  );
  return drawn;
}

class FakeImage {
  naturalWidth = 1000;
  naturalHeight = 500;
  onload?: () => void;
  onerror?: () => void;
  set src(_value: string) {
    queueMicrotask(() => this.onload?.());
  }
}

beforeEach(() => vi.stubGlobal('Image', FakeImage));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('the picture', () => {
  it('captures one frame of this tab and stops sharing at once', async () => {
    fakeCanvas([10]);
    const stop = vi.fn();
    const stream = { getTracks: () => [{ stop }] };
    vi.stubGlobal('navigator', {
      ...navigator,
      mediaDevices: { getDisplayMedia: vi.fn(async () => stream) },
    });
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
    expect(await captureTab()).toMatch(/^data:image\/png;base64,/);
    expect(stop).toHaveBeenCalled();
  });

  it('answers nothing when the person says no to sharing', async () => {
    vi.stubGlobal('navigator', {
      ...navigator,
      mediaDevices: { getDisplayMedia: vi.fn(async () => Promise.reject(new Error('no'))) },
    });
    expect(await captureTab()).toBeUndefined();
  });

  it('burns each box into the pixels in black', async () => {
    const drawn = fakeCanvas([100]);
    const png = await burnBoxes('data:x', [{ x: 0.1, y: 0.2, w: 0.5, h: 0.5 }]);
    expect(base64Bytes(png)).toBeLessThanOrEqual(MAX_PICTURE);
    expect(drawn.fill).toBe('#000');
    expect(drawn.boxes).toEqual([[100, 100, 500, 250]]);
  });

  it('shrinks in steps until the PNG is 2 MB at most, and says so when it cannot', async () => {
    const drawn = fakeCanvas([MAX_PICTURE + 10, MAX_PICTURE + 5, 1000]);
    await burnBoxes('data:x', []);
    expect(drawn.images).toBe(3);
    fakeCanvas(Array(10).fill(MAX_PICTURE + 1));
    await expect(burnBoxes('data:x', [])).rejects.toThrow('too big');
  });
});

describe('the sheet parts', () => {
  it('draws a box with one drag after "Draw a box", and removes the picture', () => {
    const onBox = vi.fn();
    const onRemove = vi.fn();
    const { container } = wrap(
      <ReportPicture src="data:x" boxes={[]} onBox={onBox} onRemove={onRemove} />,
    );
    const area = container.querySelector('[data-report-picture]') as HTMLElement;
    vi.spyOn(area, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 0,
      width: 200,
      height: 100,
    } as DOMRect);
    fireEvent.pointerDown(area, { clientX: 10, clientY: 10 });
    fireEvent.pointerUp(area, { clientX: 100, clientY: 60 });
    expect(onBox).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Draw a box' }));
    expect(screen.getByText('Drag over the part to hide')).toBeTruthy();
    fireEvent.pointerDown(area, { clientX: 20, clientY: 10 });
    fireEvent.pointerUp(area, { clientX: 120, clientY: 60 });
    expect(onBox).toHaveBeenCalledWith({ x: 0.1, y: 0.1, w: 0.5, h: 0.5 });
    fireEvent.click(screen.getByRole('button', { name: 'Remove picture' }));
    expect(onRemove).toHaveBeenCalled();
  });

  it('shows the boxes as hidden parts', () => {
    wrap(
      <ReportPicture
        src="data:x"
        boxes={[{ x: 0, y: 0, w: 0.5, h: 0.5 }]}
        onBox={() => {}}
        onRemove={() => {}}
      />,
    );
    expect(screen.getByText('Hidden')).toBeTruthy();
  });

  it('takes a pasted or attached file, and says when one was refused', () => {
    const onFile = vi.fn();
    const { container, rerender } = wrap(<PastePicture refused={false} onFile={onFile} />);
    const file = new File(['x'], 'a.png', { type: 'image/png' });
    fireEvent.paste(container.querySelector('[data-report-paste]') as HTMLElement, {
      clipboardData: { files: [file] },
    });
    fireEvent.change(container.querySelector('input[type=file]') as HTMLInputElement, {
      target: { files: [file] },
    });
    expect(onFile).toHaveBeenCalledTimes(2);
    rerender(
      <I18nProvider translator={createI18n({ catalogs: [studioCatalog], locale: 'en' })}>
        <PastePicture refused onFile={onFile} />
      </I18nProvider>,
    );
    expect(screen.getByText('Only a PNG of 2 MB at most can go.')).toBeTruthy();
  });

  it('lists the lines not removed, each with its remove button, and the turn in two blocks', () => {
    const onRemove = vi.fn();
    wrap(
      <>
        <DetailsList
          details={[
            { key: 'version', value: '1', removed: false },
            { key: 'log', value: '', removed: true },
            { key: 'turn', value: 'asked: a\n\nanswered: b', removed: false },
          ]}
          onRemove={onRemove}
        />
        <LastTurn value={'asked: make it blue\n\nanswered: done'} agent="claude" />
      </>,
    );
    fireEvent.click(screen.getByText('Details (1)'));
    fireEvent.click(screen.getByRole('button', { name: 'Remove Version and channel' }));
    expect(onRemove).toHaveBeenCalledWith('version');
    expect(screen.getByText('make it blue')).toBeTruthy();
    expect(screen.getByText('claude answered')).toBeTruthy();
  });
});
