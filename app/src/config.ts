import { Platform } from 'react-native';

// Where the game server runs. Set EXPO_PUBLIC_SERVER_URL to your deployed server,
// e.g. EXPO_PUBLIC_SERVER_URL=https://hide-seek.example.com npx expo start
// For local testing on a real phone, use your computer's LAN IP (http://192.168.x.x:3000).
const fallback = Platform.OS === 'android' ? 'http://10.0.2.2:3000' : 'http://localhost:3000';

export const SERVER_URL = (process.env.EXPO_PUBLIC_SERVER_URL || fallback).replace(/\/$/, '');
