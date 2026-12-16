const socket = io();
const params = new URLSearchParams(location.search);
const roomId = params.get('room');
let myPlayer = null;

const $ = (id) => document.getElementById(id);

$('join-btn').addEventListener('click', () => {
  const name = $('name-input').value.trim();
  socket.emit('join-room', { roomId, name }, ({ error, player }) => {
    if (error) {
      $('join-status').textContent = error;
      return;
    }
    myPlayer = player;
    $('join-box').style.display = 'none';
    $('control-box').style.display = 'flex';
    $('control-title').textContent = `Вы: ${player.name}`;
    $('control-status').textContent = 'Ожидание старта раунда...';
  });
});

socket.on('room-update', (room) => {
  if (!myPlayer) return;
  if (room.status === 'playing') {
    $('control-status').textContent = 'Раунд идёт!';
    renderControl(room);
  } else if (room.status === 'finished') {
    $('control-status').textContent = 'Раунд окончен. Смотрите таблицу на экране.';
    $('control-area').innerHTML = '';
  } else if (room.status === 'lobby') {
    $('control-status').textContent = 'Ожидание других игроков...';
  }
});

function renderControl(room) {
  const area = $('control-area');
  if (room.game === 'blitz') {
    const st = room.state;
    const q = BLITZ_QUESTIONS[st.qIndex];
    if (!q || st.currentPlayerId !== myPlayer.id) {
      area.innerHTML = '<p class="small">Сейчас ход другого игрока</p>';
      return;
    }
    area.innerHTML = '';
    q.a.forEach((text, i) => {
      const btn = document.createElement('button');
      btn.className = 'ctrl-btn';
      btn.textContent = text;
      btn.addEventListener('click', () => {
        socket.emit('blitz-answer', { roomId, playerId: myPlayer.id, answerIndex: i });
      });
      area.appendChild(btn);
    });
  } else {
    area.innerHTML = '<p class="small">Управление для этой игры пока не реализовано</p>';
  }
}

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