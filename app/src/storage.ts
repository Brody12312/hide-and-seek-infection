import AsyncStorage from '@react-native-async-storage/async-storage';
import type { Session } from './types';

const SESSION_KEY = 'hs.session';
const PLAYER_KEY = 'hs.player';
const NAME_KEY = 'hs.name';

function randomId() {
  const hex = () => Math.floor(Math.random() * 0x10000).toString(16).padStart(4, '0');
  return `${hex()}${hex()}-${hex()}-${hex()}-${hex()}-${hex()}${hex()}${hex()}`;
}

export async function getPlayerId(): Promise<string> {
  let id = await AsyncStorage.getItem(PLAYER_KEY);
  if (!id) {
    id = randomId();
    await AsyncStorage.setItem(PLAYER_KEY, id);
  }
  return id;
}

export async function loadSession(): Promise<Session | null> {
  try {
    const raw = await AsyncStorage.getItem(SESSION_KEY);
    return raw ? (JSON.parse(raw) as Session) : null;
  } catch {
    return null;
  }
}

export const saveSession = (s: Session) => AsyncStorage.setItem(SESSION_KEY, JSON.stringify(s));
export const clearSession = () => AsyncStorage.removeItem(SESSION_KEY);
export const loadName = () => AsyncStorage.getItem(NAME_KEY);
export const saveName = (n: string) => AsyncStorage.setItem(NAME_KEY, n);
