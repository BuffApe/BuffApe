// /prototype: the product's prototype as one app, with its states and journeys panel. Development
// only: production builds drop the require below (`__DEV__` is false there), and with it the store,
// the states, the journeys and the sample data.
import { Redirect } from 'expo-router';

export default __DEV__
  ? (require('../prototype/home-route.tsx') as typeof import('../prototype/home-route.tsx'))
      .HomeRoute
  : () => <Redirect href="/" />;
