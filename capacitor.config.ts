import type { CapacitorConfig } from '@capacitor/cli'

const config: CapacitorConfig = {
  appId: 'in.mritunjaylive.sanchay',
  appName: 'Sanchay',
  webDir: 'apps/web/dist',
  plugins: {
    SplashScreen: {
      launchAutoHide: false,
      backgroundColor: '#030712',
      androidSplashResourceName: 'splash',
      showSpinner: false,
    },
    Keyboard: {
      resize: 'native',
      resizeOnFullScreen: true,
    },
  },
}

export default config
