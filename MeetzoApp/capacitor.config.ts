import type { CapacitorConfig } from '@capacitor/cli';
import { KeyboardResize, KeyboardStyle } from '@capacitor/keyboard';

const config: CapacitorConfig = {
  appId: 'online.meetzo.app',
  appName: 'Meetzo',
  webDir: 'out',
  android: {
    // Keep the WebView viewport above Android system bars, including
    // three-button navigation bars on devices where edge-to-edge is enforced.
    adjustMarginsForEdgeToEdge: 'force',
  },
  plugins: {
    FirebaseAuthentication: {
      skipNativeAuth: false,
      providers: ["google.com", "phone"],
    },
    Keyboard: {
      resize: KeyboardResize.Native,
      style: KeyboardStyle.Default,
      resizeOnFullScreen: true,
    }
  },
};

export default config;
