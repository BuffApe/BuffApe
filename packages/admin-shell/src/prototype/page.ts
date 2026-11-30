// Which page of the admin's site is the prototype's. In the console's main bundle, so it carries
// nothing else: a product's main.tsx asks it before loading the prototype behind
// `import.meta.env.DEV`.

/**
 * Whether `pathname` is a prototype page: the viewer (`/prototype`) or an admin scene (`/_scene`)
 * on the development server, or the same under `/prototype/` in a static export
 * (`ape prototype export`, whose file server adds a closing slash).
 */
export const isPrototypePage = (pathname: string): boolean =>
  /^\/(prototype|_scene|prototype\/_scene)\/?$/.test(pathname);

/** Whether `pathname` is an admin scene's page, on the development server or in an export. */
export const isScenePage = (pathname: string): boolean => /(^|\/)_scene\/?$/.test(pathname);
