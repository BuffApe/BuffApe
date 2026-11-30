// Firebase Cloud Messaging's service worker for the app on the web (`@buffcore/app-shell/push`).
// Serve this file at the app's root as /firebase-messaging-sw.js: copy it into the app's public/
// folder, which Expo serves at /. Keep it as it is; a BuffCore upgrade note says when it changes.
// Firebase's public config comes from the URL the app registers it with (GET /v1/push/setup).
importScripts('https://www.gstatic.com/firebasejs/12.19.0/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/12.19.0/firebase-messaging-compat.js');

const config = new URL(self.location.href).searchParams;
firebase.initializeApp({
  apiKey: config.get('apiKey'),
  appId: config.get('appId'),
  messagingSenderId: config.get('messagingSenderId'),
  projectId: config.get('projectId'),
});
// Shows each notification while the app is in the background; a tap opens its link (the app's
// own https URL, which the server builds from APE_APP_URL).
firebase.messaging();
