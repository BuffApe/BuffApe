import { vi } from 'vitest';

// Legacy multi-engine fixtures exercise the per-record safety layer independently of ownership.
vi.mock('../commands/ui/chat/studio-lock.ts', async (original) => ({
  ...(await original<typeof import('../commands/ui/chat/studio-lock.ts')>()),
  takeStudioLock: () => ({ release() {} }),
}));
