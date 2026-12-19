import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.desktopcontr.app',
  appName: 'Desktop Control',
  webDir: 'dist',
  server: {
    // Allow ws:// / http:// when connecting to a local LAN signaling server.
    cleartext: true,
    androidScheme: 'https',
  },
  android: {
    allowMixedContent: true,
  },
};

export default config;
