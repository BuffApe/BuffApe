// Navigation (CT13): the top bar's and the footer's links per language, saved by editors and shown
// in every page's frame, with record links resolved at render.
export * as navContract from '../admin/nav/contract.ts';
export { navJobs } from './clear.ts';
export { MenuEntity, navEntities } from './entities.ts';
export { menuLocale, menuStale, menuTarget } from './errors.ts';
export { type Destination, destinations, linkedIds, menuLinks } from './resolve.ts';
export { navigationRoute, navRoutes } from './routes.ts';
export { navSource, storedMenus } from './source.ts';
export { menusIn, readNavigation, type UpdateNavigationInput, updateNavigation } from './store.ts';
