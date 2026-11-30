/** One bounded authority call. Consume late settlements; never retry or fall back. */
export async function hostCall<T>(
  call: (signal: AbortSignal) => Promise<unknown>,
  validate: (answer: unknown) => T,
  refused: (reason: 'error' | 'timeout') => T,
  timeout: number,
  signal?: AbortSignal,
): Promise<T> {
  if (signal?.aborted) return refused('error');
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let cancel: () => void = () => {};
  try {
    const stopped = new Promise<T>((done) => {
      cancel = () => {
        done(refused('error'));
        controller.abort();
      };
      signal?.addEventListener('abort', cancel, { once: true });
      timer = setTimeout(() => {
        done(refused('timeout'));
        controller.abort();
      }, timeout);
    });
    const answer = Promise.resolve(call(controller.signal)).then(validate, () => refused('error'));
    return await Promise.race([stopped, answer]);
  } catch {
    return refused('error');
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', cancel);
    controller.abort();
  }
}
