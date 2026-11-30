// Written by `ape add` and `ape remove` from the extensions buffcore.config.ts grants: never edit it.
import type { AppExtension } from '@buffcore/app-shell';
import feedback from '@buffcore/feedback/app';
import payments from '@buffcore/payments/app';
import waitlist from '@buffcore/waitlist/app';

/** What the extensions give the app shell: their screens' strings (`createAppShell`). */
export const extensions: AppExtension[] = [feedback, waitlist, payments];
