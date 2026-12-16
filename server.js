const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const QRCode = require('qrcode');
const fs = require('fs');
const path = require('path');
const os = require('os');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static(path.join(__dirname, 'public')));

const DATA_FILE = path.join(__dirname, 'leaderboard.json');
let leaderboard = { blitz: [], pairs: [], race: [] };
if (fs.existsSync(DATA_FILE)) {
  try { leaderboard = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')); } catch (e) {}
}
function saveLeaderboard() {
  fs.writeFileSync(DATA_FILE, JSON.stringify(leaderboard, null, 2));
}

// ---- Вопросы для блица ----
const BLITZ_QUESTIONS = [
  { q: 'В каком году в России официально ввели празднование Нового года 1 января?', a: ['1700', '1699', '1725', '1812'], correct: 0 },
  { q: 'Какой город считается родиной Деда Мороза в России?', a: ['Москва', 'Великий Устюг', 'Санкт-Петербург', 'Ярославль'], correct: 1 },
  { q: 'Кто автор балета «Щелкунчик», ставшего символом новогодних праздников?', a: ['М. Глинка', 'С. Прокофьев', 'П. Чайковский', 'И. Стравинский'], correct: 2 },
  { q: 'Как в дореволюционной России называли рождественские подарки, которые дарили детям?', a: ['Гостинцы', 'Обновки', 'Сюрпризы', 'Подарки'], correct: 0 },
  { q: 'Какое дерево традиционно украшают на Новый год в России?', a: ['Сосна', 'Кедр', 'Пихта', 'Ель'], correct: 3 },
  { q: 'Откуда пришла традиция украшать ёлку стеклянными шарами в России?', a: ['Из Германии', 'Из Франции', 'Из Англии', 'Из Италии'], correct: 0 },
  { q: 'Какой персонаж сопровождает Деда Мороза в некоторых регионах России как его «помощник»?', a: ['Снеговик', 'Снегурочка', 'Зимушка', 'Метелица'], correct: 1 },
  { q: 'В какой стране Новый год традиционно встречают под бой часов и едят 12 виноградин?', a: ['Италия', 'Греция', 'Испания', 'Португалия'], correct: 2 },
  { q: 'Что в старину на Руси называли «колядками»?', a: ['Зимние салаты', 'Песни-поздравления', 'Ёлочные игрушки', 'Снежные фигуры'], correct: 1 },
  { q: 'Какой советский фильм стал культовым новогодним фильмом и до сих пор показывается 31 декабря?', a: ['«Ирония судьбы, или С лёгким паром!»', '«Служебный роман»', '«Гараж»', '«Осенний марафон»'], correct: 0 }
];

// комнаты
// room = { id, game, players: [{id, name, score, socketId, connected}], state, status }
const rooms = new Map();

function makeRoomId() {
  return Math.random().toString(36).slice(2, 8).toUpperCase();
}

function broadcastRoom(room) {
  io.to(room.id).emit('room-update', sanitizeRoom(room));
}

function sanitizeRoom(room) {
  return {
    id: room.id,
    game: room.game,
    status: room.status,
    players: room.players.map(p => ({ id: p.id, name: p.name, score: p.score, connected: p.connected })),
    state: room.state
  };
}

// создание комнаты
io.on('connection', (socket) => {
  console.log('socket connected', socket.id);

  socket.on('create-room', async ({ game }, cb) => {
    const id = makeRoomId();
    const room = {
      id, game, status: 'lobby',
      players: [],
      state: initGameState(game)
    };
    rooms.set(id, room);
    socket.join(id);
    socket.data.roomId = id;
    socket.data.isScreen = true;
    const lanIP = getLanIP();
    const joinUrl = `http://${lanIP}:3000/controller.html?room=${id}`;
    let qr = '';
    try { qr = await QRCode.toDataURL(joinUrl, { width: 400, margin: 1 }); } catch (e) {}
    cb({ room: sanitizeRoom(room), joinUrl, qr });
  });

  socket.on('join-room', ({ roomId, name }, cb) => {
    const room = rooms.get(roomId);
    if (!room) return cb({ error: 'Комната не найдена' });
    if (room.status !== 'lobby') return cb({ error: 'Раунд уже начался' });
    const id = 'p' + Math.random().toString(36).slice(2, 7);
    const player = { id, name: (name || '').trim() || `Игрок ${room.players.length + 1}`, score: 0, socketId: socket.id, connected: true };
    room.players.push(player);
    socket.join(roomId);
    socket.data.roomId = roomId;
    socket.data.playerId = id;
    cb({ player: { id, name: player.name }, room: sanitizeRoom(room) });
    broadcastRoom(room);
  });

  socket.on('rejoin', ({ roomId, playerId }, cb) => {
    const room = rooms.get(roomId);
    if (!room) return cb({ error: 'no room' });
    const p = room.players.find(p => p.id === playerId);
    if (!p) return cb({ error: 'no player' });
    p.socketId = socket.id; p.connected = true;
    socket.join(roomId);
    socket.data.roomId = roomId;
    socket.data.playerId = playerId;
    cb({ room: sanitizeRoom(room) });
    broadcastRoom(room);
  });

  socket.on('start-round', ({ roomId, requiredCount }) => {
    const room = rooms.get(roomId);
    if (!room) return;
    const need = Math.min(4, Math.max(2, requiredCount || 2));
    if (room.players.length < need) return;
    room.status = 'playing';
    room.state = initGameState(room.game);
    if ((room.game === 'blitz' || room.game === 'pairs' || room.game === 'race') && room.players.length) {
      room.state.currentPlayerId = room.players[0].id;
    }
    broadcastRoom(room);
    if (room.game === 'race') startRaceTimer(room);
});

  socket.on('start-local-round', async ({ game, count }, cb) => {
    const id = makeRoomId();
    const n = Math.min(4, Math.max(2, count || 2));
    const players = [];
    for (let i = 1; i <= n; i++) {
      players.push({ id: 'local' + i, name: 'Игрок ' + i, score: 0, socketId: socket.id, connected: true });
    }
    const room = {
      id, game, status: 'playing',
      players,
      state: initGameState(game)
    };
    if ((game === 'blitz' || game === 'pairs' || game === 'race') && players.length) {
      room.state.currentPlayerId = players[0].id;
    }
    rooms.set(id, room);
    socket.join(id);
    socket.data.roomId = id;
    socket.data.isScreen = true;
    cb({ room: sanitizeRoom(room) });
    broadcastRoom(room);
    if (game === 'race') startRaceTimer(room);
});

  socket.on('blitz-answer', ({ roomId, playerId, answerIndex }) => {
  const room = rooms.get(roomId);
  if (!room || room.game !== 'blitz' || room.status !== 'playing') return;
  const st = room.state;
  if (st.currentPlayerId !== playerId) return;
  if (st.locked) return;
  const q = BLITZ_QUESTIONS[st.qIndex];
  if (!q) return;
  const correct = answerIndex === q.correct;
  const p = room.players.find(p => p.id === playerId);
  if (p && correct) p.score += 1;

  st.locked = true;
  st.lastResult = {
    playerId,
    selectedIndex: answerIndex,
    correctIndex: q.correct,
    correct
  };
  broadcastRoom(room);

  setTimeout(() => {
    if (!rooms.has(roomId) || room.status !== 'playing') return;
    st.lastResult = null;
    st.locked = false;
    st.qIndex += 1;
    if (st.qIndex >= BLITZ_QUESTIONS.length) {
      finishRound(room);
    } else {
      const idx = room.players.findIndex(p => p.id === playerId);
      st.currentPlayerId = room.players[(idx + 1) % room.players.length].id;
      broadcastRoom(room);
    }
  }, 3000);
});

  socket.on('pairs-flip', ({ roomId, playerId, cardIndex }) => {
    const room = rooms.get(roomId);
    if (!room || room.game !== 'pairs' || room.status !== 'playing') return;
    const st = room.state;
    if (st.currentPlayerId !== playerId) return;
    if (st.open.length >= 2) return;
    if (st.matched.includes(cardIndex)) return;
    if (st.open.includes(cardIndex)) return;
    st.open.push(cardIndex);
    if (st.open.length === 2) {
      const [a, b] = st.open;
      if (st.cards[a] === st.cards[b]) {
        st.matched.push(a, b);
        const p = room.players.find(p => p.id === playerId);
        if (p) p.score += 1;
        st.open = [];
        if (st.matched.length === st.cards.length) finishRound(room);
      } else {
        st.locked = true;
        setTimeout(() => {
          st.open = []; st.locked = false;
          const idx = room.players.findIndex(p => p.id === playerId);
          st.currentPlayerId = room.players[(idx + 1) % room.players.length].id;
          broadcastRoom(room);
        }, 1200);
      }
    }
    broadcastRoom(room);
  });

  socket.on('race-collect', ({ roomId, playerId, giftIndex }) => {
    const room = rooms.get(roomId);
    if (!room || room.game !== 'race' || room.status !== 'playing') return;
    const st = room.state;
    if (st.currentPlayerId !== playerId) return;
    const gift = st.gifts.find(g => g.id === giftIndex && !g.taken);
    if (!gift) return;
    gift.taken = true;
    const p = room.players.find(p => p.id === playerId);
    if (p) p.score += 1;
    const idx = room.players.findIndex(p => p.id === playerId);
    if (idx >= 0) st.currentPlayerId = room.players[(idx + 1) % room.players.length].id;
    spawnGift(st);
    broadcastRoom(room);
});

  socket.on('disconnect', () => {
    const roomId = socket.data.roomId;
    if (!roomId) return;
    const room = rooms.get(roomId);
    if (!room) return;
    const p = room.players.find(p => p.socketId === socket.id);
    if (p) p.connected = false;
    broadcastRoom(room);
  });
});

function initGameState(game) {
  if (game === 'blitz') {
    return { qIndex: 0, currentPlayerId: null, lastResult: null, locked: false };
  }
  if (game === 'pairs') {
    const icons = ['🎄','🎁','⭐','❄️','🔔','🍬','🕯️','🧦'];
    const cards = [...icons, ...icons].sort(() => Math.random() - 0.5);
    return { cards, open: [], matched: [], locked: false, currentPlayerId: null };
  }
  if (game === 'race') {
    return { gifts: [], timeLeft: 30, currentPlayerId: null };
}
  return {};
}

function spawnGift(st) {
  st.gifts = st.gifts.filter(g => !g.taken);
  const id = Math.random().toString(36).slice(2, 7);
  st.gifts.push({
    id,
    x: 10 + Math.random() * 80,
    y: 10 + Math.random() * 80,
    taken: false
  });
}

function startRaceTimer(room) {
  room.state.timeLeft = 30;
  for (let i = 0; i < 5; i++) spawnGift(room.state);
  const interval = setInterval(() => {
    if (!rooms.has(room.id) || room.status !== 'playing') { clearInterval(interval); return; }
    room.state.timeLeft -= 1;
    if (room.state.timeLeft <= 0) {
      clearInterval(interval);
      finishRound(room);
    } else {
      broadcastRoom(room);
    }
  }, 1000);
}

function finishRound(room) {
  room.status = 'finished';
  const results = room.players.map(p => ({ name: p.name, score: p.score }))
    .sort((a, b) => b.score - a.score);
  const key = room.game;
  if (!leaderboard[key]) leaderboard[key] = [];
  leaderboard[key] = results;
  saveLeaderboard();
  room.state.results = results;
  broadcastRoom(room);
}

function getLanIP() {
  const ifaces = os.networkInterfaces();
  let fallback = 'localhost';
  for (const name of Object.keys(ifaces)) {
    for (const iface of ifaces[name]) {
      if (iface.family !== 'IPv4' || iface.internal) continue;
      fallback = iface.address;

      if (iface.netmask === '255.255.255.0' && name.toLowerCase().includes('беспроводная')) {
        return iface.address;
      }
    }
  }
  return fallback;
}

const PORT = 3000;
server.listen(PORT, () => {
  console.log(`Сервер запущен: http://${getLanIP()}:${PORT}`);
  console.log(`Доска: http://${getLanIP()}:${PORT}/`);
});