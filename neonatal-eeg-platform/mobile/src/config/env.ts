/**
 * Runtime configuration for the mobile app.
 *
 * EXPO_PUBLIC_SERVER, when START.bat starts the app, pre-fills the server
 * address on the sign-in screen (for example http://192.168.1.5:8000).
 */

export const APP_ENV = {
  defaultServer: (process.env.EXPO_PUBLIC_SERVER ?? '') as string,
  buildLabel: 'NeuroAI phone app for doctors (connected to the v4 server)',
} as const;
