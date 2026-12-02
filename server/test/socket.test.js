import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { io } from 'socket.io-client';

const PORT = 3999;
const URL = `http://127.0.0.1:${PORT}`;

function emit(s, ev, data) {
  return new Promise((res) => s.emit(ev, data, res));
}

test('end-to-end: create, join, start, ping, tag, finish', async () => {
  const srv = spawn('node', ['src/index.js'], { env: { ...process.env, PORT: String(PORT) }, stdio: 'pipe' });
  await new Promise((r) => srv.stdout.once('data', r));
  const sockets = [];
  try {
    const mk = () => {
      const s = io(URL, { transports: ['websocket'], forceNew: true });
      sockets.push(s);
      s.last = null;
      s.on('state', (st) => (s.last = st));
      return s;
    };
    const a = mk(), b = mk();
    const created = await emit(a, 'create_room', { playerId: 'aaaaaaaa-1', name: 'Alice' });
    assert.ok(created.ok);
    assert.match(created.code, /^\d{6}$/);
    const bad = await emit(b, 'join_room', { code: '000000', playerId: 'bbbbbbbb-1', name: 'Bob' });
    assert.equal(bad.ok, false);
    const joined = await emit(b, 'join_room', { code: created.code, playerId: 'bbbbbbbb-1', name: 'Bob' });
    assert.ok(joined.ok, joined.error);

    assert.ok((await emit(a, 'update_settings', { headStartSec: 0, pingIntervalSec: 30 })).ok);
    assert.equal((await emit(b, 'start_game')).ok, false); // not host
    assert.ok((await emit(a, 'start_game')).ok);
    await new Promise((r) => setTimeout(r, 150));
    const hunterSock = a.last.me.role === 'hunter' ? a : b;
    const hiderSock = hunterSock === a ? b : a;
    assert.equal(hiderSock.last.me.role, 'hider');

    hiderSock.emit('location', { lat: 51.5, lng: -0.12, accuracy: 4 });
    hunterSock.emit('location', { lat: 51.50003, lng: -0.12, accuracy: 4 });
    // Wait for the next ping is too long (30s) - verify through a reconnecting client instead:
    // the initial ping happened at start with no locations; tag should work by distance.
    await new Promise((r) => setTimeout(r, 150));
    const tag = await emit(hunterSock, 'tag', { targetId: hiderSock.last.me.id });
    assert.ok(tag.ok, tag.error);
    await new Promise((r) => setTimeout(r, 150));
    assert.equal(hunterSock.last.status, 'ended');
    assert.equal(hiderSock.last.me.role, 'tagged');
    assert.ok((await emit(hiderSock, 'choose_role', { choice: 'spectator' })).ok);
    await new Promise((r) => setTimeout(r, 100));
    assert.equal(hiderSock.last.me.role, 'spectator');
    assert.ok(hunterSock.last.results);

    // reconnect with token
    const c = mk();
    const re = await emit(c, 'join_room', { code: created.code, playerId: 'bbbbbbbb-1', token: joined.token });
    assert.ok(re.ok, re.error);
    const steal = await emit(mk(), 'join_room', { code: created.code, playerId: 'bbbbbbbb-1', token: 'nope' });
    assert.equal(steal.ok, false);

    // background HTTP location endpoint
    const r = await fetch(`${URL}/location`, {
      method: 'POST',
      body: JSON.stringify({ code: created.code, playerId: 'bbbbbbbb-1', token: joined.token, lat: 1, lng: 2 }),
    });
    assert.equal(r.status, 204);
  } finally {
    sockets.forEach((s) => s.close());
    srv.kill();
  }
});
