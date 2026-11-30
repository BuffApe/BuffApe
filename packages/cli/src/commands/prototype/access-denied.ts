/** Recognize an OS refusal through the error wrappers used by Git and Playwright. */
export function accessDenied(error: unknown): boolean {
  for (
    let depth = 0, cause = error;
    depth < 8 && cause instanceof Error;
    depth++, cause = cause.cause
  ) {
    const { code, stderr } = cause as NodeJS.ErrnoException & { stderr?: string | Buffer };
    if (code === 'EACCES' || code === 'EPERM' || code === 'EROFS') return true;
    if (
      /\b(?:EACCES|EPERM|EROFS|permission denied|access is denied|access denied|operation not permitted)\b/i.test(
        String(stderr ?? cause.message),
      )
    )
      return true;
  }
  return false;
}
