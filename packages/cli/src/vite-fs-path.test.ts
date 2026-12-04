import { resolve } from 'node:path';
import { expect, it } from 'vitest';
import { viteFsFile, viteFsPath } from './commands/prototype/vite-fs-path.ts';

it('reads a Linux or macOS /@fs/ path as the absolute file, never one under the working folder', () => {
  expect(viteFsFile('/@fs/home/me/repo/x.ts')).toBe(resolve('/home/me/repo/x.ts'));
  expect(viteFsFile('/@fs/home/me/repo/x.ts')).not.toBe(resolve('home/me/repo/x.ts'));
  expect(viteFsPath('/home/me/repo/x.ts')).toBe('/@fs/home/me/repo/x.ts');
});

it('reads a Windows /@fs/ path with its drive', () => {
  expect(viteFsPath('C:\\me\\repo\\x.ts')).toBe('/@fs/C:/me/repo/x.ts');
  if (process.platform === 'win32')
    expect(viteFsFile('/@fs/C:/me/repo/x.ts')).toBe('C:\\me\\repo\\x.ts');
});

it('names no file for any other path', () => {
  expect(viteFsFile('/src/x.ts')).toBeUndefined();
});
