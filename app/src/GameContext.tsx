import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Vibration } from 'react-native';
import { io, Socket } from 'socket.io-client';
import { SERVER_URL } from './config';
import {
  requestBackgroundPermission,
  requestForegroundPermission,
  startBackgroundTracking,
  stopBackgroundTracking,
  watchForeground,
} from './location';
import { clearSession, getPlayerId, loadName, loadSession, saveName, saveSession } from './storage';
import type { GameState, Loc, Session, Settings } from './types';

type Ack = { ok: boolean; error?: string; [k: string]: unknown };

interface GameContextValue {
  ready: boolean;
  connected: boolean;
  game: GameState | null;
  myLocation: Loc | null;
  teammates: Record<string, Loc>;
  locationDenied: boolean;
  backgroundEnabled: boolean;
  /** server clock minus local clock, for accurate countdowns */
  clockOffset: number;
  savedName: string;
  banner: string | null;
  createGame(name: string): Promise<void>;
  joinGame(code: string, name: string): Promise<void>;
  leaveGame(): Promise<void>;
  updateSettings(patch: Partial<Settings>): Promise<void>;
  startGame(): Promise<void>;
  tag(targetId: string): Promise<void>;
  surrender(): Promise<void>;
  /** After being tagged: Yes -> 'hunter', No -> 'spectator' */
  chooseRole(choice: 'hunter' | 'spectator'): Promise<void>;
  endGame(): Promise<void>;
  backToLobby(): Promise<void>;
}

const Ctx = createContext<GameContextValue | null>(null);

export function useGame() {
  const v = useContext(Ctx);
  if (!v) throw new Error('useGame must be used inside GameProvider');
  return v;
}

export function GameProvider({ children }: { children: React.ReactNode }) {
  const socketRef = useRef<Socket | null>(null);
  const sessionRef = useRef<Session | null>(null);
  const playerIdRef = useRef<string>('');
  const [ready, setReady] = useState(false);
  const [connected, setConnected] = useState(false);
  const [game, setGame] = useState<GameState | null>(null);
  const [myLocation, setMyLocation] = useState<Loc | null>(null);
  const [teammates, setTeammates] = useState<Record<string, Loc>>({});
  const [locationDenied, setLocationDenied] = useState(false);
  const [backgroundEnabled, setBackgroundEnabled] = useState(false);
  const [clockOffset, setClockOffset] = useState(0);
  const [savedName, setSavedName] = useState('');
  const [banner, setBanner] = useState<string | null>(null);
  const bannerTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const flash = useCallback((text: string) => {
    setBanner(text);
    if (bannerTimer.current) clearTimeout(bannerTimer.current);
    bannerTimer.current = setTimeout(() => setBanner(null), 5000);
  }, []);

  const emit = useCallback((event: string, payload?: unknown): Promise<Ack> => {
    return new Promise((resolve) => {
      const s = socketRef.current;
      if (!s || !s.connected) {
        resolve({ ok: false, error: 'Not connected to the server' });
        return;
      }
      s.timeout(10000).emit(event, payload ?? {}, (err: Error | null, res: Ack) => {
        resolve(err ? { ok: false, error: 'Server did not respond' } : res);
      });
    });
  }, []);

  const resetLocal = useCallback(async () => {
    sessionRef.current = null;
    setGame(null);
    setTeammates({});
    await clearSession();
    await stopBackgroundTracking();
  }, []);

  // ---- connect once on startup ----
  useEffect(() => {
    let cancelled = false;
    (async () => {
      playerIdRef.current = await getPlayerId();
      sessionRef.current = await loadSession();
      setSavedName((await loadName()) ?? '');
      if (cancelled) return;

      const socket = io(SERVER_URL, { transports: ['websocket'], reconnection: true, reconnectionDelayMax: 5000 });
      socketRef.current = socket;

      socket.on('connect', async () => {
        setConnected(true);
        const s = sessionRef.current;
        if (s) {
          // Rejoin the game we were in (after app restart or network drop).
          const res = await emit('join_room', { code: s.code, playerId: s.playerId, token: s.token, name: s.name });
          if (!res.ok) await resetLocal();
        }
        setReady(true);
      });
      socket.on('disconnect', () => setConnected(false));
      socket.on('connect_error', () => setReady(true));

      socket.on('state', (state: GameState) => {
        setClockOffset(state.serverTime - Date.now());
        setGame(state);
        // Seed teammate positions from the full state.
        const tm: Record<string, Loc> = {};
        for (const p of state.players) if (p.location) tm[p.id] = p.location;
        setTeammates(tm);
      });
      socket.on('teammate', (t: Loc & { id: string }) => {
        setTeammates((prev) => ({ ...prev, [t.id]: t }));
      });
      socket.on('ping', ({ role }: { role: string }) => {
        Vibration.vibrate([0, 250, 120, 250]);
        flash(role === 'hunter' ? '📡 PING! Every hider\'s location just updated.' : '📡 You were just pinged! Hunters can see where you are.');
      });
      socket.on('you_were_found', () => {
        // The "become hunter?" prompt is shown by GameScreen whenever my role is 'tagged'.
        Vibration.vibrate([0, 600, 200, 600]);
      });
    })();
    return () => {
      cancelled = true;
      socketRef.current?.close();
    };
  }, [emit, flash, resetLocal]);

  // ---- foreground GPS while in a room ----
  const inRoom = !!game;
  useEffect(() => {
    if (!inRoom) return;
    let stop: (() => void) | undefined;
    let cancelled = false;
    (async () => {
      const ok = await requestForegroundPermission();
      setLocationDenied(!ok);
      if (!ok || cancelled) return;
      stop = await watchForeground((l) => {
        const loc = { lat: l.coords.latitude, lng: l.coords.longitude, accuracy: l.coords.accuracy ?? null, ts: l.timestamp };
        setMyLocation(loc);
        socketRef.current?.emit('location', loc);
      });
      if (cancelled) stop();
    })();
    return () => {
      cancelled = true;
      stop?.();
    };
  }, [inRoom]);

  // ---- background GPS while a game is running ----
  const running = game?.status === 'headstart' || game?.status === 'playing';
  useEffect(() => {
    if (!running) {
      stopBackgroundTracking();
      setBackgroundEnabled(false);
      return;
    }
    (async () => {
      const ok = await requestBackgroundPermission();
      setBackgroundEnabled(ok ? await startBackgroundTracking() : false);
    })();
  }, [running]);

  // ---- actions ----
  const enterRoom = useCallback(async (res: Ack, name: string) => {
    if (!res.ok) throw new Error(res.error ?? 'Could not join');
    const session: Session = { code: String(res.code), token: String(res.token), playerId: playerIdRef.current, name };
    sessionRef.current = session;
    await saveSession(session);
    await saveName(name);
    setSavedName(name);
  }, []);

  const createGame = useCallback(
    async (name: string) => enterRoom(await emit('create_room', { playerId: playerIdRef.current, name }), name),
    [emit, enterRoom],
  );

  const joinGame = useCallback(
    async (code: string, name: string) =>
      enterRoom(await emit('join_room', { code: code.trim(), playerId: playerIdRef.current, name }), name),
    [emit, enterRoom],
  );

  const simple = useCallback(
    (event: string) => async (payload?: unknown) => {
      const res = await emit(event, payload);
      if (!res.ok) throw new Error(res.error ?? 'Something went wrong');
    },
    [emit],
  );

  const value = useMemo<GameContextValue>(
    () => ({
      ready,
      connected,
      game,
      myLocation,
      teammates,
      locationDenied,
      backgroundEnabled,
      clockOffset,
      savedName,
      banner,
      createGame,
      joinGame,
      leaveGame: async () => {
        await emit('leave_room');
        await resetLocal();
      },
      updateSettings: (patch) => simple('update_settings')(patch),
      startGame: () => simple('start_game')(),
      tag: (targetId) => simple('tag')({ targetId }),
      surrender: () => simple('surrender')(),
      chooseRole: (choice) => simple('choose_role')({ choice }),
      endGame: () => simple('end_game')(),
      backToLobby: () => simple('back_to_lobby')(),
    }),
    [ready, connected, game, myLocation, teammates, locationDenied, backgroundEnabled, clockOffset, savedName, banner, createGame, joinGame, emit, resetLocal, simple],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/** Re-render every second for countdowns. */
export function useNow(clockOffset: number) {
  const [now, setNow] = useState(Date.now() + clockOffset);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now() + clockOffset), 500);
    return () => clearInterval(t);
  }, [clockOffset]);
  return now;
}
