// /prototype on the app: the prototype home, outside the shell (no sign-in, no API). Development
// only: production builds drop the require below (`__DEV__` is false there), and with it the home
// and the sample store.
import { Redirect } from 'expo-router';

export default __DEV__
  ? (require('../prototype/home-route.tsx') as typeof import('../prototype/home-route.tsx'))
      .PrototypeHomeRoute
  : () => <Redirect href="/" />;
