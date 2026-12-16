const socket = io();
let currentRoom = null;
let currentGame = null;
let requiredCount = 2;

const $ = (id) => document.getElementById(id);

const RULES = {
  blitz: {
    title: '❄️ Снежный блиц',
    how: 'Игроки по очереди отвечают на новогодние вопросы. Один вопрос — один ход.',
    score: 'Место в рейтинге определяет число правильных ответов.'
  },
  pairs: {
    title: '🎁 Ёлочные пары',
    how: 'Игроки по очереди открывают две карточки и ищут одинаковые игрушки.',
    score: 'Место в рейтинге определяет число найденных пар.'
  },
  race: {
    title: '🛷 Снежная гонка',
    how: 'Все игроки одновременно собирают подарки, появляющиеся на поле. Раунд длится 30 секунд.',
    score: 'Место в рейтинге определяет число собранных подарков.'
  }
};

function show(id) {
  document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
  $(id).classList.add('active');
}

document.querySelectorAll('.tile').forEach(tile => {
  tile.addEventListener('click', () => {
    currentGame = tile.dataset.game;
    $('rules-title').textContent = RULES[currentGame].title;
    $('rules-how').textContent = 'Как играть: ' + RULES[currentGame].how;
    $('rules-score').textContent = RULES[currentGame].score;
    show('rules');
  });
});

$('rules-back').addEventListener('click', () => show('menu'));

$('rules-next').addEventListener('click', () => {
  socket.emit('create-room', { game: currentGame }, ({ room, joinUrl, qr }) => {
    currentRoom = room;
    $('qr').src = qr;
    $('join-url').textContent = joinUrl;
    updateLobby(room);
    show('lobby');
  });
});

$('lobby-back').addEventListener('click', () => { currentRoom = null; show('menu'); });
document.querySelectorAll('.count-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.count-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    requiredCount = Number(btn.dataset.count);
    $('required-count').textContent = requiredCount;
    updateStartState();
  });
});

$('start-round').addEventListener('click', () => {
  if (!currentRoom) return;
  socket.emit('start-round', { roomId: currentRoom.id, requiredCount });
});

$('play-local').addEventListener('click', () => {
  if (!currentGame) return;
  socket.emit('start-local-round', { game: currentGame, count: requiredCount }, ({ room }) => {
    currentRoom = room;
    renderGame(room);
  });
});

socket.on('room-update', (room) => {
  if (!currentRoom || room.id !== currentRoom.id) return;
  currentRoom = room;
  if (room.status === 'lobby') updateLobby(room);
  else if (room.status === 'playing') renderGame(room);
  else if (room.status === 'finished') renderLeaderboard(room);
});

function updateLobby(room) {
  $('players-list').innerHTML = room.players.map(p => `<li>${p.name}${p.connected ? '' : ' (отключён)'}</li>`).join('');
  $('connected-count').textContent = room.players.length;
  updateStartState();
  $('qr').style.display = room.players.length >= requiredCount ? 'none' : 'block';
}
function updateStartState() {
  const room = currentRoom;
  if (!room) return;
  $('start-round').disabled = room.players.length < requiredCount;
}

function renderGame(room) {
  show('game');
  $('game-title').textContent = RULES[room.game].title;
  const board = $('game-board');
  board.innerHTML = '';
  if (room.game === 'blitz') renderBlitz(room, board);
  if (room.game === 'pairs') renderPairs(room, board);
  if (room.game === 'race') renderRace(room, board);
}

function renderBlitz(room, board) {
  const st = room.state;
  if (st.qIndex >= BLITZ_QUESTIONS.length) return;
  const question = BLITZ_QUESTIONS[st.qIndex];
  if (!question) return;
  const current = room.players.find(p => p.id === st.currentPlayerId);

  const qDiv = document.createElement('div');
  qDiv.className = 'question';
  qDiv.textContent = question.q;
  board.appendChild(qDiv);

  const answers = document.createElement('div');
  answers.className = 'answers';
  question.a.forEach((text, i) => {
    const btn = document.createElement('button');
    btn.className = 'answer';
    btn.textContent = text;
    if (st.locked && st.lastResult) {
      if (i === st.lastResult.correctIndex) btn.classList.add('correct');
      if (i === st.lastResult.selectedIndex && !st.lastResult.correct) btn.classList.add('wrong');
      btn.disabled = true;
    } else {
      btn.disabled = !current;
      btn.addEventListener('click', () => {
        socket.emit('blitz-answer', {
          roomId: room.id,
          playerId: st.currentPlayerId,
          answerIndex: i
        });
      });
    }
    answers.appendChild(btn);
  });
  board.appendChild(answers);

  const turn = document.createElement('div');
  turn.className = 'big-text accent';
  if (st.locked && st.lastResult) {
    turn.textContent = st.lastResult.correct ? '✅ Верно!' : '❌ Неверно';
  } else {
    turn.textContent = current ? `Ход: ${current.name}` : 'Ожидание...';
  }
  board.appendChild(turn);
}

function renderPairs(room, board) {
  const st = room.state;
  const current = room.players.find(p => p.id === st.currentPlayerId);
  st.cards.forEach((icon, i) => {
    const card = document.createElement('div');
    card.className = 'card';
    if (st.matched.includes(i)) card.classList.add('matched');
    if (st.open.includes(i)) card.classList.add('open');
    card.textContent = (st.open.includes(i) || st.matched.includes(i)) ? icon : '❓';
    card.addEventListener('click', () => {
      if (st.locked) return;
      socket.emit('pairs-flip', { roomId: room.id, playerId: st.currentPlayerId, cardIndex: i });
    });
    board.appendChild(card);
  });
  const turn = document.createElement('div');
  turn.className = 'big-text accent';
  turn.style.width = '100%';
  turn.textContent = current ? `Ход: ${current.name}` : 'Ожидание...';
  board.appendChild(turn);
}

function renderRace(room, board) {
  const st = room.state;
  $('game-timer').textContent = `⏱ ${st.timeLeft} с`;
  const area = document.createElement('div');
  area.style.position = 'relative';
  area.style.width = '100%';
  area.style.height = '100%';
  board.appendChild(area);
  st.gifts.filter(g => !g.taken).forEach(g => {
    const el = document.createElement('div');
    el.className = 'gift';
    el.textContent = '🎁';
    el.style.left = g.x + '%';
    el.style.top = g.y + '%';
    el.addEventListener('click', () => {
  socket.emit('race-collect', { roomId: room.id, playerId: st.currentPlayerId, giftIndex: g.id });
    });
    area.appendChild(el);
  });
  const scores = document.createElement('div');
  scores.className = 'big-text';
  scores.style.width = '100%';
  scores.textContent = room.players.map(p => `${p.name}: ${p.score}`).join(' | ');
  board.appendChild(scores);
  const current = room.players.find(p => p.id === st.currentPlayerId);
  const turn = document.createElement('div');
  turn.className = 'big-text accent';
  turn.style.width = '100%';
  turn.textContent = current ? `Ход: ${current.name}` : 'Ожидание...';
  board.appendChild(turn);
}

let raceTurnIndex = 0;
function promptPlayerForRace(room) {
  if (!room.players.length) return null;
  const p = room.players[raceTurnIndex % room.players.length];
  raceTurnIndex++;
  return p.id;
}

function renderLeaderboard(room) {
  show('leaderboard');
  const tbody = $('lb-table').querySelector('tbody');
  tbody.innerHTML = '';
  const results = room.state.results || room.players.map(p => ({ name: p.name, score: p.score })).sort((a, b) => b.score - a.score);
  results.forEach((r, i) => {
    const tr = document.createElement('tr');
    tr.innerHTML = `<td>${i + 1}</td><td>${r.name}</td><td>${r.score}</td>`;
    tbody.appendChild(tr);
  });
}

$('play-again').addEventListener('click', () => {
  if (!currentRoom) return;
  socket.emit('start-round', { roomId: currentRoom.id });
  show('game');
});

$('lb-back').addEventListener('click', () => { currentRoom = null; show('menu'); });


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
window.BLITZ_QUESTIONS = BLITZ_QUESTIONS;