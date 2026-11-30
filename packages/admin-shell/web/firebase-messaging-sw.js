// Firebase Cloud Messaging's service worker for the admin console: pages on this device (BC-D16).
// The console's Vite plugin (`@buffcore/admin-shell/vite`) serves it at /firebase-messaging-sw.js;
// a product never copies it. Firebase's public config comes from the URL the console registers it
// with (GET /v1/push/setup). The same worker as `@buffcore/app-shell/web/firebase-messaging-sw.js`.
importScripts('https://www.gstatic.com/firebasejs/12.19.0/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/12.19.0/firebase-messaging-compat.js');

const config = new URL(self.location.href).searchParams;
firebase.initializeApp({
  apiKey: config.get('apiKey'),
  appId: config.get('appId'),
  messagingSenderId: config.get('messagingSenderId'),
  projectId: config.get('projectId'),
});
// Shows each page while the console isn't the app in front; a tap opens its link, the flag on the
// console's own https URL (the server builds it from APE_ADMIN_URL).
firebase.messaging();
