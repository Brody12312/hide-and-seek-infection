// Hide & Seek: Infection — realtime game server (HTTP + Socket.IO).

import http from 'node:http';
import crypto from 'node:crypto';
import { Server } from 'socket.io';
import { Room, GameError, generateRoomCode } from './game.js';

const PORT = Number(process.env.PORT) || 3000;
const LOBBY_DISCONNECT_GRACE_MS = 2 * 60 * 1000;
const IDLE_ROOM_TTL_MS = 30 * 60 * 1000;
const ENDED_ROOM_TTL_MS = 2 * 60 * 60 * 1000;

/** @type {Map<string, Room>} */
const rooms = new Map();

const playerChannel = (code, id) => `p:${code}:${id}`;
const isValidId = (id) => typeof id === 'string' && /^[A-Za-z0-9-]{8,64}$/.test(id);

// ---------------- HTTP (health + background location) ----------------

const server = http.createServer((req, res) => {
  if (req.method === 'GET' && (req.url === '/' || req.url === '/health')) {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: true, rooms: rooms.size }));
    return;
  }
  // Phones post here from the background location task, when the socket may be asleep.
  if (req.method === 'POST' && req.url === '/location') {
    let body = '';
    req.on('data', (c) => {
      body += c;
      if (body.length > 10_000) req.destroy();
    });
    req.on('end', () => {
      try {
        const { code, playerId, token, lat, lng, accuracy } = JSON.parse(body);
        const room = rooms.get(String(code));
        const p = room?.players.get(playerId);
        if (!room || !p || p.token !== token) {
          res.writeHead(403).end();
          return;
        }
        handleLocation(room, playerId, { lat, lng, accuracy });
        res.writeHead(204).end();
      } catch {
        res.writeHead(400).end();
      }
    });
    return;
  }
  res.writeHead(404).end();
});

const io = new Server(server, { cors: { origin: '*' }, pingInterval: 10000, pingTimeout: 20000 });

// ---------------- broadcasting ----------------

function broadcastState(room) {
  const now = Date.now();
  for (const p of room.players.values()) {
    io.to(playerChannel(room.code, p.id)).emit('state', room.viewFor(p.id, now));
  }
}

function handleLocation(room, playerId, loc) {
  const p = room.updateLocation(playerId, loc);
  if (!p) return;
  // Hunters (and spectators) see hunters live; nobody sees hiders except at pings.
  if (p.role === 'hunter' && room.status !== 'lobby') {
    const payload = { id: p.id, ...p.location };
    for (const h of room.players.values()) {
      if (h.id !== p.id && (h.role === 'hunter' || h.role === 'spectator')) {
        io.to(playerChannel(room.code, h.id)).emit('teammate', payload);
      }
    }
  }
}

function attachSocketToPlayer(socket, room, player) {
  if (socket.data.code && (socket.data.code !== room.code || socket.data.playerId !== player.id)) {
    socket.leave(playerChannel(socket.data.code, socket.data.playerId));
  }
  socket.data.code = room.code;
  socket.data.playerId = player.id;
  socket.join(playerChannel(room.code, player.id));
  player.connected = true;
  clearTimeout(player.removeTimer);
}

function wrap(handler) {
  return async (payload, ack) => {
    const reply = typeof ack === 'function' ? ack : () => {};
    try {
      reply({ ok: true, ...(await handler(payload ?? {})) });
    } catch (err) {
      if (!(err instanceof GameError)) console.error(err);
      reply({ ok: false, error: err instanceof GameError ? err.message : 'Something went wrong' });
    }
  };
}

// ---------------- socket handlers ----------------

io.on('connection', (socket) => {
  const currentRoom = () => {
    const room = rooms.get(socket.data.code);
    if (!room || !room.players.has(socket.data.playerId)) throw new GameError('You are not in a game');
    return room;
  };

  socket.on(
    'create_room',
    wrap(({ playerId, name }) => {
      if (!isValidId(playerId)) throw new GameError('Invalid player id');
      const code = generateRoomCode(rooms);
      const room = new Room(code);
      rooms.set(code, room);
      const token = crypto.randomBytes(16).toString('hex');
      const player = room.addPlayer({ id: playerId, name, token });
      attachSocketToPlayer(socket, room, player);
      broadcastState(room);
      return { code, token };
    }),
  );

  // Used both for first join and for reconnecting (pass the token you were given).
  socket.on(
    'join_room',
    wrap(({ code, playerId, name, token }) => {
      if (!isValidId(playerId)) throw new GameError('Invalid player id');
      const room = rooms.get(String(code ?? '').trim());
      if (!room) throw new GameError('No game found with that code');
      const existing = room.players.get(playerId);
      if (existing && existing.token !== token) throw new GameError('That player is already in this game');
      const newToken = existing ? existing.token : crypto.randomBytes(16).toString('hex');
      const player = room.addPlayer({ id: playerId, name: existing && !name ? existing.name : name, token: newToken });
      attachSocketToPlayer(socket, room, player);
      broadcastState(room);
      return { code: room.code, token: newToken };
    }),
  );

  socket.on(
    'leave_room',
    wrap(() => {
      const room = rooms.get(socket.data.code);
      if (room) {
        socket.leave(playerChannel(room.code, socket.data.playerId));
        room.removePlayer(socket.data.playerId);
        if (room.players.size === 0) rooms.delete(room.code);
        else broadcastState(room);
      }
      socket.data.code = socket.data.playerId = undefined;
    }),
  );

  socket.on(
    'update_settings',
    wrap((patch) => {
      const room = currentRoom();
      room.updateSettings(socket.data.playerId, patch);
      broadcastState(room);
    }),
  );

  socket.on(
    'start_game',
    wrap(() => {
      const room = currentRoom();
      room.start(socket.data.playerId);
      if (room.status === 'playing') room.doPing(); // no head start: ping immediately
      broadcastState(room);
    }),
  );

  socket.on('location', (loc) => {
    const room = rooms.get(socket.data.code);
    if (room && loc && typeof loc === 'object') handleLocation(room, socket.data.playerId, loc);
  });

  socket.on(
    'tag',
    wrap(({ targetId }) => {
      const room = currentRoom();
      const target = room.players.get(targetId);
      room.tag(socket.data.playerId, targetId);
      io.to(playerChannel(room.code, targetId)).emit('you_were_found', { by: room.players.get(socket.data.playerId)?.name });
      broadcastState(room);
      return { name: target?.name };
    }),
  );

  socket.on(
    'surrender',
    wrap(() => {
      const room = currentRoom();
      room.surrender(socket.data.playerId);
      broadcastState(room);
    }),
  );

  socket.on(
    'choose_role',
    wrap(({ choice }) => {
      const room = currentRoom();
      room.chooseAfterTag(socket.data.playerId, choice);
      broadcastState(room);
    }),
  );

  socket.on(
    'end_game',
    wrap(() => {
      const room = currentRoom();
      room.endGame(socket.data.playerId);
      broadcastState(room);
    }),
  );

  socket.on(
    'back_to_lobby',
    wrap(() => {
      const room = currentRoom();
      room.backToLobby(socket.data.playerId);
      broadcastState(room);
    }),
  );

  socket.on('disconnect', async () => {
    const room = rooms.get(socket.data.code);
    const id = socket.data.playerId;
    const player = room?.players.get(id);
    if (!player) return;
    const stillConnected = (await io.in(playerChannel(room.code, id)).fetchSockets()).length > 0;
    if (stillConnected) return;
    player.connected = false;
    if (room.status === 'lobby') {
      // Drop people who vanish from the lobby, but give them time to reconnect.
      player.removeTimer = setTimeout(() => {
        if (!player.connected && room.status === 'lobby' && room.players.get(id) === player) {
          room.removePlayer(id);
          if (room.players.size === 0) rooms.delete(room.code);
          else broadcastState(room);
        }
      }, LOBBY_DISCONNECT_GRACE_MS);
    }
    broadcastState(room);
  });
});

// ---------------- game clock ----------------

setInterval(() => {
  const now = Date.now();
  for (const room of rooms.values()) {
    const { ping, statusChanged } = room.tick(now);
    if (ping) {
      for (const p of room.players.values()) {
        io.to(playerChannel(room.code, p.id)).emit('ping', { at: now, role: p.role });
      }
    }
    if (ping || statusChanged) broadcastState(room);

    const anyoneConnected = [...room.players.values()].some((p) => p.connected);
    const idleFor = now - room.lastActivity;
    if ((!anyoneConnected && idleFor > IDLE_ROOM_TTL_MS) || (room.status === 'ended' && idleFor > ENDED_ROOM_TTL_MS)) {
      rooms.delete(room.code);
    }
  }
}, 1000);

server.listen(PORT, () => {
  console.log(`Hide & Seek server listening on :${PORT}`);
});
