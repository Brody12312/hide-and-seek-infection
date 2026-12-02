export type Role = 'hunter' | 'hider' | 'tagged' | 'spectator';
export type Status = 'lobby' | 'headstart' | 'playing' | 'ended';

export interface Loc {
  lat: number;
  lng: number;
  accuracy: number | null;
  ts: number;
}

export interface PlayerView {
  id: string;
  name: string;
  role: Role | null;
  originalHunter: boolean;
  connected: boolean;
  foundAt: number | null;
  isHost: boolean;
  location?: Loc;
}

export interface PingedHider {
  id: string;
  name: string;
  lat: number | null;
  lng: number | null;
  accuracy: number | null;
  ts: number | null;
  connected: boolean;
}

export interface Settings {
  headStartSec: number;
  pingIntervalSec: number;
  tagRadiusM: number;
}

export interface Results {
  durationMs: number;
  survivors: { id: string; name: string }[];
  lastHider: { id: string; name: string; survivedMs: number; foundBy: string | null } | null;
  ranking: { id: string; name: string; survivedMs: number; foundBy: string | null }[];
  topHunters: { id: string; name: string; tags: number }[];
}

export interface GameState {
  code: string;
  status: Status;
  settings: Settings;
  hostId: string;
  me: { id: string; name: string; role: Role | null; foundAt: number | null; foundByName: string | null } | null;
  players: PlayerView[];
  expectedHunters: number;
  counts: { total: number; hunters: number; hiders: number; spectators: number };
  startedAt: number | null;
  huntStartsAt: number | null;
  nextPingAt: number | null;
  endedAt: number | null;
  lastPing: { at: number; hiders?: PingedHider[] } | null;
  events: { at: number; text: string }[];
  results: Results | null;
  serverTime: number;
}

export interface Session {
  code: string;
  token: string;
  playerId: string;
  name: string;
}
