// Asphalt-style racer — Node server
// Responsibilities:
//   1. Serve the static game + controller clients from /public
//   2. WebSocket relay that pairs a "host" (PC game) with a "controller" (phone)
//      using a short room code, then forwards input frames host <-> controller.
//
// Run:  npm install  &&  npm start
// Then open http://localhost:3000/game/ on the PC and scan the QR with a phone
// on the same WiFi network.

import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { WebSocketServer } from 'ws';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, '..', 'public');
const PORT = process.env.PORT || 3000;

const app = express();
// Vendored libs are big and immutable -> cache them.
app.use('/vendor', express.static(path.join(PUBLIC_DIR, 'vendor'), {
  maxAge: '1d', immutable: true,
}));
// App code changes during development -> never cache, so refresh always gets
// the latest game/controller code (avoids "I fixed it but you still see old").
app.use(express.static(PUBLIC_DIR, {
  extensions: ['html'], etag: false, lastModified: false,
  setHeaders: (res) => res.setHeader('Cache-Control', 'no-store'),
}));

// Redirect bare root to the game
app.get('/', (_req, res) => res.redirect('/game/'));

const server = http.createServer(app);
const wss = new WebSocketServer({ server });

// --- Room registry -----------------------------------------------------------
// rooms: code -> { host: ws|null, controllers: Set<ws> }
const rooms = new Map();

// --- Persistent best-lap leaderboard (per track, top 10, survives restarts) ---
const LB_FILE = path.join(__dirname, 'leaderboard.json');
let leaderboard = {};
try { leaderboard = JSON.parse(fs.readFileSync(LB_FILE, 'utf8')); } catch { /* first run */ }

function broadcastToHosts(obj) {
  const payload = JSON.stringify(obj);
  for (const c of wss.clients) {
    if (c.role === 'host' && c.readyState === c.OPEN) c.send(payload);
  }
}

function addLapRecord(trackId, name, ms) {
  if (!trackId || !isFinite(ms) || ms <= 0) return;
  const cleanName = String(name || 'RACER').slice(0, 16).trim() || 'RACER';
  const list = (leaderboard[trackId] ||= []);
  const existing = list.find((r) => r.name === cleanName);
  const today = new Date().toISOString().slice(0, 10);
  if (existing) {
    if (ms < existing.ms) { existing.ms = ms; existing.date = today; }
  } else {
    list.push({ name: cleanName, ms, date: today });
  }
  list.sort((a, b) => a.ms - b.ms);
  leaderboard[trackId] = list.slice(0, 10);
  fs.writeFile(LB_FILE, JSON.stringify(leaderboard, null, 2), () => {});
  broadcastToHosts({ type: 'leaderboard', board: leaderboard });
}

function makeRoomCode() {
  // 4-char code, avoids ambiguous chars (0/O, 1/I) so it's QR/typing friendly.
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code;
  do {
    code = Array.from({ length: 4 }, () =>
      alphabet[Math.floor(Math.random() * alphabet.length)]
    ).join('');
  } while (rooms.has(code));
  return code;
}

function send(ws, obj) {
  if (ws && ws.readyState === ws.OPEN) ws.send(JSON.stringify(obj));
}

function getLanIp() {
  const ifaces = os.networkInterfaces();
  const candidates = [];
  for (const name of Object.keys(ifaces)) {
    for (const net of ifaces[name] || []) {
      if (net.family === 'IPv4' && !net.internal) {
        candidates.push({ name, address: net.address });
      }
    }
  }
  // Prefer common private LAN ranges; de-prioritize virtual adapters.
  const priority = (c) => {
    let score = 0;
    if (/^192\.168\./.test(c.address)) score += 3;
    else if (/^10\./.test(c.address)) score += 2;
    else if (/^172\.(1[6-9]|2\d|3[01])\./.test(c.address)) score += 2;
    if (/vethernet|virtual|vmware|vbox|loopback|wsl|hyper-v/i.test(c.name)) score -= 5;
    if (/wi-?fi|wlan|ethernet|eth|en\d/i.test(c.name)) score += 1;
    return score;
  };
  candidates.sort((a, b) => priority(b) - priority(a));
  return candidates.length ? candidates[0].address : 'localhost';
}

const LAN_IP = getLanIp();

wss.on('connection', (ws) => {
  ws.role = null;      // 'host' | 'controller'
  ws.roomCode = null;
  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });

  ws.on('message', (raw) => {
    let msg;
    try { msg = JSON.parse(raw.toString()); } catch { return; }

    switch (msg.type) {
      case 'host': {
        // PC game registers. It may request a STABLE code (persisted in the
        // game's localStorage) so refreshing the game keeps the same room and
        // the phone stays paired. Falls back to a fresh code.
        let code = (msg.room || '').toString().toUpperCase();
        if (!/^[A-Z0-9]{3,6}$/.test(code)) code = makeRoomCode();
        ws.role = 'host';
        ws.roomCode = code;
        let room = rooms.get(code);
        if (room) {
          room.host = ws; // reclaim existing room, keep any controllers
          for (const c of room.controllers) send(c, { type: 'host-rejoined' });
        } else {
          room = { host: ws, controllers: new Set() };
          rooms.set(code, room);
        }
        const controllerUrl =
          `http://${LAN_IP}:${PORT}/controller/?room=${code}`;
        send(ws, {
          type: 'hosted', room: code, lanIp: LAN_IP, port: PORT, controllerUrl,
        });
        if (room.controllers.size) {
          send(ws, { type: 'controller-connected', count: room.controllers.size });
        }
        send(ws, { type: 'leaderboard', board: leaderboard });
        break;
      }

      case 'race-state': {
        // Host reports live race progress; standings are broadcast on a timer.
        if (ws.role !== 'host' || !msg.data) return;
        ws.raceState = { ...msg.data, at: Date.now() };
        break;
      }

      case 'lap-record': {
        if (ws.role !== 'host' || !msg.data) return;
        addLapRecord(msg.data.trackId, msg.data.name, msg.data.ms);
        break;
      }

      case 'join': {
        // Phone controller joins an existing room by code.
        const code = (msg.room || '').toUpperCase();
        const room = rooms.get(code);
        if (!room || !room.host) {
          send(ws, { type: 'join-failed', room: code });
          return;
        }
        ws.role = 'controller';
        ws.roomCode = code;
        room.controllers.add(ws);
        send(ws, { type: 'joined', room: code });
        send(room.host, { type: 'controller-connected', count: room.controllers.size });
        break;
      }

      case 'input': {
        // Forward the latest input frame from controller -> host.
        const room = rooms.get(ws.roomCode);
        if (room && room.host && ws.role === 'controller') {
          send(room.host, { type: 'input', data: msg.data });
        }
        break;
      }

      case 'rumble': {
        // Optional: host -> controller feedback (e.g. crash haptic).
        const room = rooms.get(ws.roomCode);
        if (room && ws.role === 'host') {
          for (const c of room.controllers) send(c, { type: 'rumble', ms: msg.ms });
        }
        break;
      }

      default:
        break;
    }
  });

  ws.on('close', () => {
    const room = rooms.get(ws.roomCode);
    if (!room) return;
    if (ws.role === 'host') {
      for (const c of room.controllers) send(c, { type: 'host-left' });
      rooms.delete(ws.roomCode);
    } else if (ws.role === 'controller') {
      room.controllers.delete(ws);
      if (room.host) {
        send(room.host, {
          type: 'controller-disconnected',
          count: room.controllers.size,
        });
      }
    }
  });
});

// --- Live standings: every 500ms, group racing hosts by track and broadcast
//     the ranked list to everyone on that track. -------------------------------
setInterval(() => {
  const now = Date.now();
  const byTrack = new Map();
  for (const c of wss.clients) {
    const rs = c.raceState;
    if (c.role === 'host' && rs && now - rs.at < 3000 && rs.trackId) {
      if (!byTrack.has(rs.trackId)) byTrack.set(rs.trackId, []);
      byTrack.get(rs.trackId).push(c);
    }
  }
  for (const [trackId, hosts] of byTrack) {
    const players = hosts.map((h) => ({
      room: h.roomCode,
      name: String(h.raceState.name || 'RACER').slice(0, 16),
      lap: h.raceState.lap | 0,
      progress: +h.raceState.progress || 0,   // lapsDone + t along track
      bestLap: h.raceState.bestLap ?? null,
      speed: h.raceState.speed | 0,
      finished: !!h.raceState.finished,
      totalTime: h.raceState.totalTime ?? null,
    }));
    players.sort((a, b) => {
      if (a.finished !== b.finished) return a.finished ? -1 : 1; // finishers on top
      if (a.finished) return (a.totalTime ?? 1e12) - (b.totalTime ?? 1e12);
      return b.progress - a.progress;                            // furthest ahead
    });
    const payload = JSON.stringify({ type: 'standings', trackId, players });
    for (const h of hosts) {
      if (h.readyState === h.OPEN) h.send(payload);
    }
  }
}, 500);

// Heartbeat: drop dead sockets so rooms don't leak.
const heartbeat = setInterval(() => {
  for (const ws of wss.clients) {
    if (ws.isAlive === false) { ws.terminate(); continue; }
    ws.isAlive = false;
    try { ws.ping(); } catch { /* ignore */ }
  }
}, 30000);
wss.on('close', () => clearInterval(heartbeat));

server.listen(PORT, () => {
  console.log('\n  🏁  PHANTOM RUSH server running');
  console.log('  ────────────────────────────────────────');
  console.log(`  PC game:     http://localhost:${PORT}/game/`);
  console.log(`  On network:  http://${LAN_IP}:${PORT}/game/`);
  console.log(`  Controller:  scan the QR shown on the game screen`);
  console.log('  ────────────────────────────────────────');
  console.log('  Phone and PC must be on the same WiFi network.\n');
});
