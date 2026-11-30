/** A render failure may be retried once; a timeout has its own retry budget. */
export class SceneRenderError extends Error {}
export class SceneTimeoutError extends SceneRenderError {}

export interface LoadFailure {
  file: string;
  imports: string[];
  error: string;
}

/** Raw browser/bundler evidence. It must pass safeLoadFailure before it can leave the runner. */
export class SceneLoadError extends SceneRenderError {
  readonly failure: LoadFailure;

  constructor(failure: LoadFailure) {
    super(failure.error);
    this.failure = failure;
  }
}

/** A page exception has a source, but the browser does not prove an import failure. */
export class SceneScriptError extends SceneRenderError {
  readonly failure: LoadFailure;

  constructor(file: string, error: string, message = error) {
    super(message);
    this.failure = { file, imports: [], error };
  }
}
