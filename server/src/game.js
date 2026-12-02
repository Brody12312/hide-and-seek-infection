// Pure game logic for Hide & Seek: Infection.
// No networking in here so it can be unit-tested directly.

import crypto from 'node:crypto';

export const PLAYERS_PER_HUNTER = 10;
export const MAX_PLAYERS = 100;
export const MIN_PLAYERS_TO_START = 2;

export const DEFAULT_SETTINGS = Object.freeze({
  headStartSec: 120, // hiders get this long before hunters see anything
  pingIntervalSec: 60, // how often hunters get every hider's exact location
  tagRadiusM: 15, // hunter must be this close to tag a hider
});

export const SETTING_LIMITS = Object.freeze({
  headStartSec: [0, 1800],
  pingIntervalSec: [10, 900],
  tagRadiusM: [5, 100],
});

/** 1-10 players -> 1 hunter, 11-20 -> 2, 21-30 -> 3, ... */
export function hunterCountFor(playerCount) {
  if (playerCount <= 0) return 0;
  return Math.ceil(playerCount / PLAYERS_PER_HUNTER);
}

/** Random 6-digit code (100000-999999) not already in use. */
export function generateRoomCode(existing) {
  for (let i = 0; i < 1000; i++) {
    const code = String(crypto.randomInt(100000, 1000000));
    if (!existing.has(code)) return code;
  }
  throw new Error('Could not generate a unique room code');
}

/** Great-circle distance in metres. */
export function distanceMeters(a, b) {
  const R = 6371000;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function sanitizeName(name) {
  const clean = String(name ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .trim()
    .slice(0, 20);
  return clean || 'Player';
}

export function sanitizeSettings(current, patch) {
  const next = { ...current };
  for (const key of Object.keys(SETTING_LIMITS)) {
    if (patch && patch[key] !== undefined) {
      const n = Math.round(Number(patch[key]));
      if (Number.isFinite(n)) {
        const [min, max] = SETTING_LIMITS[key];
        next[key] = Math.min(max, Math.max(min, n));
      }
    }
  }
  return next;
}

export function isValidLocation(loc) {
  return (
    loc &&
    Number.isFinite(loc.lat) &&
    Number.isFinite(loc.lng) &&
    Math.abs(loc.lat) <= 90 &&
    Math.abs(loc.lng) <= 180
  );
}

export class Room {
  constructor(code, now = Date.now()) {
    this.code = code;
    this.hostId = null;
    /** @type {Map<string, Player>} */
    this.players = new Map();
    this.status = 'lobby'; // lobby | headstart | playing | ended
    this.settings = { ...DEFAULT_SETTINGS };
    this.startedAt = null; // when the game (head start) began
    this.huntStartsAt = null; // when the head start ends
    this.nextPingAt = null;
    this.endedAt = null;
    this.lastPing = null; // { at, hiders: [{id, name, lat, lng, accuracy, ts}] }
    this.events = []; // feed of things that happened
    this.createdAt = now;
    this.lastActivity = now;
  }

  // ---------- players ----------

  addPlayer({ id, name, token }, now = Date.now()) {
    if (this.players.has(id)) {
      const p = this.players.get(id);
      p.name = sanitizeName(name);
      return p;
    }
    if (this.status !== 'lobby') throw new GameError('Game already in progress');
    if (this.players.size >= MAX_PLAYERS) throw new GameError('Room is full');
    const player = {
      id,
      token,
      name: sanitizeName(name),
      role: 'hider',
      originalHunter: false,
      connected: true,
      location: null,
      foundAt: null,
      foundBy: null,
      joinedAt: now,
    };
    this.players.set(id, player);
    if (!this.hostId) this.hostId = id;
    this.touch(now);
    return player;
  }

  removePlayer(id, now = Date.now()) {
    const player = this.players.get(id);
    if (!player) return;
    this.players.delete(id);
    if (this.hostId === id) {
      const next = [...this.players.values()].find((p) => p.connected) ?? [...this.players.values()][0];
      this.hostId = next ? next.id : null;
    }
    if (this.status === 'headstart' || this.status === 'playing') {
      this.log(`${player.name} left the game`, now);
      this.rebalanceAfterLeave(now);
      this.checkGameOver(now);
    }
    this.touch(now);
  }

  /** If every hunter left mid-game, promote a random hider so the game can continue. */
  rebalanceAfterLeave(now) {
    const hunters = this.hunters();
    const hiders = this.hiders();
    if (hunters.length === 0 && hiders.length > 1) {
      const pick = hiders[crypto.randomInt(0, hiders.length)];
      pick.role = 'hunter';
      pick.originalHunter = true;
      this.log(`All hunters left — ${pick.name} is now a hunter`, now);
    }
  }

  hunters() {
    return [...this.players.values()].filter((p) => p.role === 'hunter');
  }

  hiders() {
    return [...this.players.values()].filter((p) => p.role === 'hider');
  }

  // ---------- game flow ----------

  updateSettings(byId, patch) {
    if (byId !== this.hostId) throw new GameError('Only the host can change settings');
    if (this.status !== 'lobby') throw new GameError('Settings are locked once the game starts');
    this.settings = sanitizeSettings(this.settings, patch);
  }

  start(byId, now = Date.now()) {
    if (byId !== this.hostId) throw new GameError('Only the host can start the game');
    if (this.status !== 'lobby') throw new GameError('Game already started');
    const players = [...this.players.values()];
    if (players.length < MIN_PLAYERS_TO_START) {
      throw new GameError(`Need at least ${MIN_PLAYERS_TO_START} players`);
    }
    const count = hunterCountFor(players.length);
    const shuffled = shuffle(players);
    shuffled.forEach((p, i) => {
      p.role = i < count ? 'hunter' : 'hider';
      p.originalHunter = i < count;
      p.foundAt = null;
      p.foundBy = null;
    });
    this.status = this.settings.headStartSec > 0 ? 'headstart' : 'playing';
    this.startedAt = now;
    this.huntStartsAt = now + this.settings.headStartSec * 1000;
    this.nextPingAt = this.huntStartsAt;
    this.endedAt = null;
    this.lastPing = null;
    this.events = [];
    const names = shuffled.slice(0, count).map((p) => p.name).join(', ');
    this.log(`Game started! Hunter${count > 1 ? 's' : ''}: ${names}`, now);
    this.touch(now);
  }

  /**
   * Advance timers. Returns { ping: boolean, statusChanged: boolean }.
   * Call this regularly (e.g. once a second).
   */
  tick(now = Date.now()) {
    const result = { ping: false, statusChanged: false };
    if (this.status === 'headstart' && now >= this.huntStartsAt) {
      this.status = 'playing';
      this.log('Head start is over — the hunt is on!', now);
      result.statusChanged = true;
    }
    if (this.status === 'playing' && now >= this.nextPingAt) {
      this.doPing(now);
      result.ping = true;
    }
    return result;
  }

  doPing(now = Date.now()) {
    this.lastPing = {
      at: now,
      hiders: this.hiders().map((p) => ({
        id: p.id,
        name: p.name,
        lat: p.location?.lat ?? null,
        lng: p.location?.lng ?? null,
        accuracy: p.location?.accuracy ?? null,
        ts: p.location?.ts ?? null,
        connected: p.connected,
      })),
    };
    this.nextPingAt = now + this.settings.pingIntervalSec * 1000;
  }

  updateLocation(id, loc, now = Date.now()) {
    const p = this.players.get(id);
    if (!p || !isValidLocation(loc)) return null;
    p.location = {
      lat: loc.lat,
      lng: loc.lng,
      accuracy: Number.isFinite(loc.accuracy) ? loc.accuracy : null,
      ts: now,
    };
    this.lastActivity = now;
    return p;
  }

  /** Hunter tags a hider; verified by GPS distance. */
  tag(hunterId, targetId, now = Date.now()) {
    if (this.status !== 'playing') throw new GameError('You can only tag during the hunt');
    const hunter = this.players.get(hunterId);
    const target = this.players.get(targetId);
    if (!hunter || hunter.role !== 'hunter') throw new GameError('Only hunters can tag');
    if (!target || target.role !== 'hider') throw new GameError('That player is not hiding');
    if (!hunter.location || !target.location) throw new GameError('Waiting for GPS from both players');
    const d = distanceMeters(hunter.location, target.location);
    // Allow some slack for GPS error, capped so it can't be abused.
    const slack = Math.min(15, Math.max(hunter.location.accuracy ?? 0, target.location.accuracy ?? 0) / 2);
    if (d > this.settings.tagRadiusM + slack) {
      throw new GameError(`Too far away (${Math.round(d)} m). Get within ${this.settings.tagRadiusM} m.`);
    }
    this.markFound(target, hunter, now);
  }

  /** Honour-system fallback: a hider admits they were caught. */
  surrender(hiderId, now = Date.now()) {
    if (this.status !== 'playing' && this.status !== 'headstart') throw new GameError('Game is not running');
    const hider = this.players.get(hiderId);
    if (!hider || hider.role !== 'hider') throw new GameError('You are not hiding');
    this.markFound(hider, null, now);
  }

  markFound(target, hunter, now) {
    // The tag always counts. The player is now 'tagged' until they choose
    // to become a hunter (Yes) or a spectator (No) — see chooseAfterTag().
    target.role = 'tagged';
    target.foundAt = now;
    target.foundBy = hunter ? hunter.id : null;
    this.log(hunter ? `${hunter.name} tagged ${target.name}!` : `${target.name} was caught!`, now);
    this.touch(now);
    this.checkGameOver(now);
  }

  /** After being tagged: choice 'hunter' (Yes) or 'spectator' (No). */
  chooseAfterTag(playerId, choice, now = Date.now()) {
    const p = this.players.get(playerId);
    if (!p || p.role !== 'tagged') throw new GameError('You have not been tagged');
    if (choice !== 'hunter' && choice !== 'spectator') throw new GameError('Invalid choice');
    p.role = choice;
    this.log(choice === 'hunter' ? `${p.name} joined the hunters 🧟` : `${p.name} is now spectating 👻`, now);
    this.touch(now);
  }

  checkGameOver(now = Date.now()) {
    if (this.status !== 'headstart' && this.status !== 'playing') return false;
    if (this.hiders().length === 0 || this.hunters().length === 0) {
      this.status = 'ended';
      this.endedAt = now;
      this.nextPingAt = null;
      this.log('Game over — every hider has been found!', now);
      return true;
    }
    return false;
  }

  endGame(byId, now = Date.now()) {
    if (byId !== this.hostId) throw new GameError('Only the host can end the game');
    if (this.status === 'lobby' || this.status === 'ended') return;
    this.status = 'ended';
    this.endedAt = now;
    this.nextPingAt = null;
    this.log('The host ended the game', now);
  }

  backToLobby(byId, now = Date.now()) {
    if (byId !== this.hostId) throw new GameError('Only the host can do that');
    if (this.status !== 'ended') throw new GameError('Game is still running');
    this.status = 'lobby';
    for (const p of this.players.values()) {
      p.role = 'hider';
      p.originalHunter = false;
      p.foundAt = null;
      p.foundBy = null;
    }
    this.startedAt = this.huntStartsAt = this.nextPingAt = this.endedAt = null;
    this.lastPing = null;
    this.events = [];
    this.touch(now);
  }

  log(text, now = Date.now()) {
    this.events.push({ at: now, text });
    if (this.events.length > 50) this.events.shift();
  }

  touch(now = Date.now()) {
    this.lastActivity = now;
  }

  // ---------- views ----------

  results() {
    if (this.status !== 'ended') return null;
    const all = [...this.players.values()];
    const survivors = all.filter((p) => p.role === 'hider');
    const caught = all
      .filter((p) => p.foundAt)
      .sort((a, b) => b.foundAt - a.foundAt) // last found first = best hider
      .map((p) => ({
        id: p.id,
        name: p.name,
        survivedMs: p.foundAt - this.huntStartsAt,
        foundBy: p.foundBy ? this.players.get(p.foundBy)?.name ?? 'someone' : null,
      }));
    const tagCounts = {};
    for (const p of all) if (p.foundBy) tagCounts[p.foundBy] = (tagCounts[p.foundBy] ?? 0) + 1;
    const topHunters = Object.entries(tagCounts)
      .map(([id, tags]) => ({ id, name: this.players.get(id)?.name ?? '?', tags }))
      .sort((a, b) => b.tags - a.tags);
    return {
      durationMs: this.endedAt - this.startedAt,
      survivors: survivors.map((p) => ({ id: p.id, name: p.name })),
      lastHider: caught[0] ?? null,
      ranking: caught,
      topHunters,
    };
  }

  /**
   * What a particular player is allowed to see.
   * Hiders never see anyone else's location. Hunters see fellow hunters live,
   * and hiders only as of the last ping.
   */
  viewFor(playerId, now = Date.now()) {
    const me = this.players.get(playerId);
    // Hunters and spectators see pinged hiders and live hunters; hiders/tagged see nobody.
    const isHunter = me?.role === 'hunter' || me?.role === 'spectator';
    const hunting = this.status === 'playing';
    const players = [...this.players.values()].map((p) => {
      const base = {
        id: p.id,
        name: p.name,
        role: this.status === 'lobby' ? null : p.role,
        originalHunter: p.originalHunter,
        connected: p.connected,
        foundAt: p.foundAt,
        isHost: p.id === this.hostId,
      };
      if (isHunter && p.role === 'hunter' && p.location && p.id !== playerId && this.status !== 'lobby') {
        base.location = p.location;
      }
      return base;
    });
    return {
      code: this.code,
      status: this.status,
      settings: this.settings,
      hostId: this.hostId,
      me: me
        ? {
            id: me.id,
            name: me.name,
            role: this.status === 'lobby' ? null : me.role,
            foundAt: me.foundAt,
            foundByName: me.foundBy ? this.players.get(me.foundBy)?.name ?? null : null,
          }
        : null,
      players,
      expectedHunters: hunterCountFor(this.players.size),
      counts: {
        total: this.players.size,
        hunters: this.hunters().length,
        hiders: this.hiders().length,
        spectators: [...this.players.values()].filter((p) => p.role === 'spectator').length,
      },
      startedAt: this.startedAt,
      huntStartsAt: this.huntStartsAt,
      nextPingAt: this.nextPingAt,
      endedAt: this.endedAt,
      lastPing: isHunter && (hunting || this.status === 'ended') ? this.lastPing : this.lastPing ? { at: this.lastPing.at } : null,
      events: this.events.slice(-15),
      results: this.results(),
      serverTime: now,
    };
  }
}

export class GameError extends Error {}
