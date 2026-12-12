// Written by `ape add` and `ape remove` from the extensions buffcore.config.ts grants: never edit it.
import type { AdminExtension } from '@buffcore/admin-shell';
import feedback from '@buffcore/feedback/admin';
import payments from '@buffcore/payments/admin';
import publish from '@buffcore/publish/admin';
import site from '@buffcore/site/admin';
import waitlist from '@buffcore/waitlist/admin';

/** What the extensions give the console: sections and their strings (`createAdmin`). */
export const extensions: AdminExtension[] = [feedback, waitlist, payments, publish, site];
