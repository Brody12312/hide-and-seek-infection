import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Room, hunterCountFor, generateRoomCode, distanceMeters, GameError } from '../src/game.js';

test('hunter count: 1 per 10 players', () => {
  assert.equal(hunterCountFor(1), 1);
  assert.equal(hunterCountFor(10), 1);
  assert.equal(hunterCountFor(11), 2);
  assert.equal(hunterCountFor(20), 2);
  assert.equal(hunterCountFor(21), 3);
  assert.equal(hunterCountFor(55), 6);
});

test('room codes are 6 digits and unique', () => {
  const used = new Map();
  for (let i = 0; i < 2000; i++) {
    const c = generateRoomCode(used);
    assert.match(c, /^\d{6}$/);
    assert.ok(!used.has(c));
    used.set(c, true);
  }
});

test('distance sanity', () => {
  const d = distanceMeters({ lat: 0, lng: 0 }, { lat: 0, lng: 0.001 });
  assert.ok(d > 110 && d < 112, String(d));
});

function makeRoom(n, now = 0) {
  const r = new Room('123456', now);
  for (let i = 0; i < n; i++) r.addPlayer({ id: `player-${i}x`, name: `P${i}`, token: 't' + i }, now);
  return r;
}

test('start assigns correct number of hunters for 15 players', () => {
  const r = makeRoom(15);
  r.start('player-0x', 1000);
  assert.equal(r.hunters().length, 2);
  assert.equal(r.hiders().length, 13);
  assert.equal(r.status, 'headstart');
});

test('only host can start; need 2 players', () => {
  const r = makeRoom(1);
  assert.throws(() => r.start('player-0x'), GameError);
  r.addPlayer({ id: 'player-1x', name: 'B', token: 'x' });
  assert.throws(() => r.start('player-1x'), /host/);
});

test('pings, tagging, infection, game over', () => {
  const r = makeRoom(3, 0);
  r.updateSettings('player-0x', { headStartSec: 10, pingIntervalSec: 30, tagRadiusM: 15 });
  r.start('player-0x', 0);
  const [hunter] = r.hunters();
  const hiders = r.hiders();
  assert.equal(hiders.length, 2);

  hiders.forEach((h, i) => r.updateLocation(h.id, { lat: 40 + i * 0.01, lng: -70, accuracy: 5 }, 100));
  r.updateLocation(hunter.id, { lat: 40, lng: -70.00005, accuracy: 5 }, 100); // ~4m from hider 0

  // No tagging/pings during head start
  assert.throws(() => r.tag(hunter.id, hiders[0].id, 5000), /during the hunt/);
  assert.equal(r.tick(5000).ping, false);
  const hiderView = r.viewFor(hiders[0].id, 5000);
  assert.equal(hiderView.lastPing, null);

  // Head start ends -> first ping, hunters get exact locations
  const t = r.tick(10_000);
  assert.ok(t.ping && t.statusChanged);
  const hv = r.viewFor(hunter.id, 10_000);
  assert.equal(hv.lastPing.hiders.length, 2);
  assert.equal(hv.lastPing.hiders[0].lat, hiders[0].location.lat);
  // hiders don't get coordinates
  assert.equal(r.viewFor(hiders[0].id, 10_000).lastPing.hiders, undefined);

  // next ping only after interval
  assert.equal(r.tick(20_000).ping, false);
  assert.equal(r.tick(40_000).ping, true);

  // too far
  assert.throws(() => r.tag(hunter.id, hiders[1].id, 41_000), /Too far/);
  // close enough -> infection
  r.tag(hunter.id, hiders[0].id, 41_000);
  assert.equal(hiders[0].role, 'tagged'); // waiting for their Yes/No
  assert.equal(r.status, 'playing');
  assert.throws(() => r.tag(hunter.id, hiders[0].id, 41_000), /not hiding/);
  assert.throws(() => r.chooseAfterTag(hiders[1].id, 'hunter'), /not been tagged/);
  r.chooseAfterTag(hiders[0].id, 'hunter', 41_500); // "Yes"
  assert.equal(hiders[0].role, 'hunter');

  // new hunter sees fellow hunter live
  const nv = r.viewFor(hiders[0].id, 41_000);
  assert.ok(nv.players.find((p) => p.id === hunter.id).location);

  // last hider surrenders -> game over
  r.surrender(hiders[1].id, 50_000);
  assert.equal(r.status, 'ended');
  const res = r.results();
  assert.equal(res.lastHider.id, hiders[1].id);
  assert.equal(res.survivors.length, 0);
  assert.equal(res.topHunters[0].id, hunter.id);
});

test('if all hunters leave, a hider is promoted', () => {
  const r = makeRoom(4);
  r.start('player-0x', 0);
  const [h] = r.hunters();
  r.removePlayer(h.id, 1);
  assert.equal(r.hunters().length, 1);
  assert.equal(r.status, 'headstart');
});

test('cannot join game in progress', () => {
  const r = makeRoom(2);
  r.start('player-0x');
  assert.throws(() => r.addPlayer({ id: 'newbie-123', name: 'N', token: 'z' }), /in progress/);
  // but an existing player can rejoin
  assert.ok(r.addPlayer({ id: 'player-1x', name: 'P1', token: 't1' }));
});

test('tagged player who picks "No" becomes a spectator', () => {
  const r = makeRoom(4, 0);
  r.updateSettings('player-0x', { headStartSec: 0 });
  r.start('player-0x', 0);
  r.doPing(0);
  const [hunter] = r.hunters();
  const [a, b] = r.hiders();
  r.updateLocation(hunter.id, { lat: 10, lng: 10, accuracy: 3 }, 1);
  r.updateLocation(a.id, { lat: 10, lng: 10.00002, accuracy: 3 }, 1);
  r.tag(hunter.id, a.id, 2);
  // a tagged player sees no hider locations while deciding
  assert.equal(r.viewFor(a.id, 2).lastPing.hiders, undefined);
  r.chooseAfterTag(a.id, 'spectator', 3);
  assert.equal(a.role, 'spectator');
  assert.equal(r.viewFor(a.id, 3).counts.spectators, 1);
  // spectators can watch the map but cannot tag
  assert.ok(Array.isArray(r.viewFor(a.id, 3).lastPing.hiders));
  r.updateLocation(b.id, { lat: 10, lng: 10.00002, accuracy: 3 }, 4);
  assert.throws(() => r.tag(a.id, b.id, 4), /Only hunters/);
  assert.throws(() => r.chooseAfterTag(a.id, 'hunter', 5), /not been tagged/);
});
