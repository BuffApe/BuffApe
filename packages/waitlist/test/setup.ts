// Use the app shell's event timing for the wired screen. The server's tests run in Node.
if (typeof document !== 'undefined') await import('../../app-shell/test/setup.ts');
