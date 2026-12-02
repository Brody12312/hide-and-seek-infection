// Expo config. Google Maps on Android needs an API key:
//   GOOGLE_MAPS_API_KEY=xxxx npx expo run:android   (or set it as an EAS secret)
// iOS uses Apple Maps and needs no key.

// Paste the project ID that `eas init` prints between the quotes.
const EAS_PROJECT_ID = '';

module.exports = {
  expo: {
    name: 'Hide & Seek: Infection',
    slug: 'hide-and-seek-infection',
    version: '1.0.0',
    orientation: 'portrait',
    icon: './assets/icon.png',
    userInterfaceStyle: 'dark',
    backgroundColor: '#0b1020',
    ios: {
      supportsTablet: true,
      bundleIdentifier: 'com.example.hideandseekinfection',
      infoPlist: {
        UIBackgroundModes: ['location', 'fetch'],
      },
    },
    android: {
      package: 'com.example.hideandseekinfection',
      adaptiveIcon: {
        backgroundColor: '#0b1020',
        foregroundImage: './assets/android-icon-foreground.png',
        backgroundImage: './assets/android-icon-background.png',
        monochromeImage: './assets/android-icon-monochrome.png',
      },
      permissions: [
        'ACCESS_COARSE_LOCATION',
        'ACCESS_FINE_LOCATION',
        'ACCESS_BACKGROUND_LOCATION',
        'FOREGROUND_SERVICE',
        'FOREGROUND_SERVICE_LOCATION',
        'VIBRATE',
      ],
      predictiveBackGestureEnabled: false,
    },
    plugins: [
      [
        'expo-location',
        {
          locationWhenInUsePermission:
            'Hide & Seek uses your location to play: hunters see hiders at every ping, and hunters need it to tag hiders.',
          locationAlwaysAndWhenInUsePermission:
            'Allow location "Always" so the game keeps tracking you while your phone is locked or in your pocket.',
          isIosBackgroundLocationEnabled: true,
          isAndroidBackgroundLocationEnabled: true,
          isAndroidForegroundServiceEnabled: true,
        },
      ],
      [
        'react-native-maps',
        {
          androidGoogleMapsApiKey: process.env.GOOGLE_MAPS_API_KEY,
        },
      ],
    ],
    extra: {
      serverUrl: process.env.EXPO_PUBLIC_SERVER_URL,
      ...(EAS_PROJECT_ID ? { eas: { projectId: EAS_PROJECT_ID } } : {}),
    },
  },
};
