import { ClientConsentScreen } from '@buffcore/app-shell';
import { router, useLocalSearchParams } from 'expo-router';
import { Linking } from 'react-native';

/**
 * The page a members' AI client sends a member to (the user door): the sign-in library's signed
 * request, exactly as it came (the web page's own query), answered and sent back to the client.
 */
export default function OAuthConsent() {
  const params = useLocalSearchParams<Record<string, string>>();
  const search = (globalThis as { location?: Location }).location?.search;
  const query = search ? search.slice(1) : new URLSearchParams(params).toString();
  return (
    <ClientConsentScreen
      query={query}
      onDone={(url) => {
        const page = (globalThis as { location?: Location }).location;
        if (page) page.assign(url);
        else void Linking.openURL(url);
      }}
      onBack={() => router.replace('/')}
    />
  );
}
