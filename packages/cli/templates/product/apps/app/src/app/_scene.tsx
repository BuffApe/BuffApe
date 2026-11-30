// /_scene?key&theme&mode&locale&scale: one prototype scene alone, for the viewer at the admin's
// /prototype and for `ape prototype snapshot`. Development only: production builds drop the
// require below (`__DEV__` is false there), and with it the scenes and the sample data.
import { Redirect } from 'expo-router';

export default __DEV__
  ? (require('../prototype/scene.tsx') as typeof import('../prototype/scene.tsx')).SceneRoute
  : () => <Redirect href="/" />;
