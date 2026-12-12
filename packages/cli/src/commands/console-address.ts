// Where a person opens the admin console: its address, and `/app` when a package answers the
// product's root (the console's start moves there; `/` is the site's).
import { CONSOLE_HOME_AT_ROOT } from '@buffcore/contracts/content';

/** The console's address (`APE_ADMIN_URL`) as people open it, for the product's `root`. */
export const consoleAddress = (url: string, root: string | undefined): string =>
  root ? `${url.replace(/\/+$/, '')}${CONSOLE_HOME_AT_ROOT}` : url;
