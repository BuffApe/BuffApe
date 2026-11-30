import { vi } from 'vitest';

/** Synchronous ports for fake-timer tables; browser regressions use native MessageChannel. */
export class PrototypeTestPort {
  onmessage: ((event: MessageEvent) => void) | null = null;
  peer?: PrototypeTestPort;
  closed = false;
  start = vi.fn();
  close = vi.fn(() => {
    this.closed = true;
  });
  postMessage = vi.fn((data: unknown) => {
    if (!this.closed && this.peer && !this.peer.closed)
      this.peer.onmessage?.(new MessageEvent('message', { data }));
  });
}
export class PrototypeTestChannel {
  port1 = new PrototypeTestPort();
  port2 = new PrototypeTestPort();
  constructor() {
    this.port1.peer = this.port2;
    this.port2.peer = this.port1;
  }
}
export function prototypeTestChannels() {
  vi.stubGlobal('MessageChannel', PrototypeTestChannel);
}
