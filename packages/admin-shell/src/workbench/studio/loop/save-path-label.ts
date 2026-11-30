/** Show invisible filename characters explicitly without changing the path sent to Git. */
export const savePathLabel = (file: string) =>
  file.replace(
    /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu,
    (char) => `\\u${char.codePointAt(0)?.toString(16).padStart(4, '0')}`,
  );
