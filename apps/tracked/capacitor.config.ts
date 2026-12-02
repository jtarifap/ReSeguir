import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.reseguir.app',
  appName: 'ReSeguir',
  webDir: 'dist',
  android: {
    useLegacyBridge: true,
  },
  server: {
    androidScheme: 'https',
  },
};

export default config;
