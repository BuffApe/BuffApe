/**
 * `server` in `buffcore.config.ts`: what the product's server image holds beyond BuffCore's own.
 *
 * `systemPackages` are Debian package names (`openssh-client`, `poppler-utils`) for programs the
 * API starts itself, with a fixed argument list. `ape deploy` and `ape build server` install them
 * in the image's last stage, as root, before it drops to the API's user, and record the versions
 * installed beside the image. A changed list is a changed image.
 */
export interface ServerConfig {
  systemPackages?: readonly string[];
}

/**
 * A Debian package name: lowercase letters, digits and `+ . -`, starting with a letter or digit,
 * never ending in `-` or `.` (apt-get reads a trailing `-` as remove). A trailing `+` (`g++`) is a
 * real name; the build's exact-name check catches one apt-get read otherwise.
 */
export const SYSTEM_PACKAGE = /^[a-z0-9][a-z0-9+.-]{0,61}[a-z0-9+]$/;

/** What is wrong with the list, one line each; never a name that could reach a shell unchecked. */
export function serverProblems(server: unknown): string[] {
  if (server === undefined) return [];
  if (typeof server !== 'object' || server === null || Array.isArray(server))
    return ['server: must be an object, e.g. { systemPackages: [] }'];
  const list = (server as ServerConfig).systemPackages;
  if (list === undefined) return [];
  if (!Array.isArray(list))
    return ['server.systemPackages: must be a list of Debian package names'];
  const problems: string[] = [];
  const seen = new Set<string>();
  for (const [index, name] of list.entries()) {
    if (typeof name !== 'string' || !SYSTEM_PACKAGE.test(name))
      problems.push(
        `server.systemPackages[${index}] (${JSON.stringify(name)}): not a Debian package name (lowercase letters, digits and + . -, 2 to 63 characters, starting with a letter or digit, not ending in - or .)`,
      );
    else if (seen.has(name)) problems.push(`server.systemPackages lists ${name} twice`);
    else seen.add(name);
  }
  return problems;
}
