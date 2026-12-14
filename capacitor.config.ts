import type { CapacitorConfig } from '@capacitor/cli';

// The native apps are a shell around the live site: screens ship with every Vercel deploy,
// while everything in this file (and the plugins it configures) ships only with a store update.
// Development only: point the app at a local dev server to try web changes before deploying, e.g.
//   CAP_SERVER_URL=http://localhost:5173 npx cap copy ios        (iOS simulator)
//   CAP_SERVER_URL=http://10.0.2.2:5173 npx cap copy android     (Android emulator, `npm run dev -- --host`)
// Run `npx cap copy` again without the variable before making a release build.
const devServerUrl = process.env.CAP_SERVER_URL;

const config: CapacitorConfig = {
  appId: 'com.theway.cafe',
  appName: '이음카페',
  // Only holds the offline fallback page; the real UI is loaded from server.url.
  webDir: 'dist',
  // Lets the server tell the app's WebView apart from a normal browser.
  appendUserAgent: 'IeumCafeApp',
  server: {
    url: devServerUrl ?? 'https://theway2.vercel.app',
    // Plain http is only ever allowed for the local dev server above.
    cleartext: Boolean(devServerUrl),
    // Shown when the site cannot be reached (no network, server down).
    errorPath: 'offline.html',
  },
  plugins: {
    SplashScreen: {
      // The web page hides the splash as soon as its loading screen (app/components/BootSplash.tsx),
      // drawn exactly like the splash image, is on screen. This duration is only the upper limit
      // for when the page cannot load.
      launchShowDuration: 5000,
      launchAutoHide: true,
      launchFadeOutDuration: 200,
      // Matches the light page background (--c-surface-soft) in app/tailwind.css.
      backgroundColor: '#f8f8f8',
      showSpinner: false,
    },
    FirebaseMessaging: {
      // In the foreground the web app already shows a toast and plays the order chime
      // (app/contexts/NotificationContext.tsx), so iOS must not present the push as well.
      presentationOptions: [],
    },
    SocialLogin: {
      // Only Sign in with Apple is native; Google and Kakao go through the system browser.
      providers: {
        apple: true,
        google: false,
        facebook: false,
        twitter: false,
      },
      logLevel: 1,
    },
  },
  experimental: {
    ios: {
      spm: {
        // Avoids a SwiftPM package identity collision in the Firebase plugin.
        packageOptions: {
          '@capacitor-firebase/messaging': { symlink: true },
        },
      },
    },
  },
};

export default config;
