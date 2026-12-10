'use strict';

const $ = (s) => document.querySelector(s);
const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';');
const SIZE = 7,
  CELL_COLORS = ['#d3e9ec', '#acd3d9', '#82bac3', '#2f8795', '#1c6c7a', '#115766', '#0a4653'];
const renderText = (s) => escapeHtml(s).replace(/`([^`]+)`/g, '<code>$1</code>');
const TOKENS =
  /(\/\/.*|\/\*[\s\S]*?\*\/)|('[^'\n]*'|"[^"\n]*")|\b(const|let|var|function|async|await|return|if|for|class|new|this|try|catch|type|interface|extends|keyof|typeof|as|null|undefined|string|number|any)\b|\b(\d+)(?=\b|px|fr)/g;
function highlight(s) {
  let o = '',
    i = 0;
  for (const m of s.matchAll(TOKENS)) {
    o += escapeHtml(s.slice(i, m.index));
    const k = m[1] ? 'c' : m[2] ? 's' : m[3] ? 'k' : 'n';
    o += `<span class="${k}">${escapeHtml(m[0])}</span>`;
    i = m.index + m[0].length;
  }
  return o + escapeHtml(s.slice(i));
}

/* ---------- состояние: очки не хранятся, а считаются из вердиктов ---------- */
const STORAGE_KEY = 'front-quiz-v1';
const shuffle = (a) => {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};
function createGame(teams) {
  const cells = shuffle([...Array(SIZE * SIZE).keys()].filter((i) => i % SIZE > 0)).map(
    (i) => Math.floor(i / SIZE) + '-' + (i % SIZE),
  );
  return {
    v: 1,
    at: 0,
    teams: teams || [1, 2, 3].map((i) => ({ id: 't' + i, name: 'Команда ' + i, adj: 0 })),
    turn: 't1',
    played: {},
    cats: cells.slice(0, 3),
    dbl: cells.slice(3, 5),
    sec: 60,
    pen: false,
    fin: null,
  };
}
const isValidGame = (s) =>
  s &&
  s.v === 1 &&
  Array.isArray(s.teams) &&
  s.teams.length > 0 &&
  s.played &&
  Array.isArray(s.cats) &&
  Array.isArray(s.dbl);
let state = null;
try {
  state = JSON.parse(localStorage.getItem(STORAGE_KEY));
} catch {}
if (!isValidGame(state)) state = createGame();
const priceOf = (k) =>
  (+k.split('-')[1] + 1) * 100 * (state.dbl.includes(k) ? 2 : 1) * (state.played[k]?.h ? 0.5 : 1);
const baseScore = (id) => {
  let n = state.teams.find((t) => t.id === id)?.adj || 0;
  for (const k in state.played) {
    const v = state.played[k].v[id];
    if (v === 1) n += priceOf(k);
    if (v === -1 && state.pen) n -= priceOf(k);
  }
  return n;
};
const score = (id) =>
  baseScore(id) + (state.fin ? (state.fin.v[id] || 0) * (state.fin.bets[id] || 0) : 0);
const formatScore = (n) => String(n).replace('-', '−');

function saveGame() {
  state.at = Date.now();
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {}
  drawBoard();
}

/* ---------- перенос игры между компьютерами ---------- */
function exportGame() {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' }),
  );
  const link = document.createElement('a');
  link.href = url;
  link.download = 'frontend-quiz-save.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
async function importGame(file) {
  try {
    const data = JSON.parse(await file.text());
    if (!isValidGame(data)) return false;
    state = data;
    saveGame();
    return true;
  } catch {
    return false;
  }
}

/* ---------- поле ---------- */
const teamName = (id) => state.teams.find((t) => t.id === id)?.name;
function drawBoard() {
  const n = Object.keys(state.played).length;
  $('#prog').textContent = `Сыграно ${n} из ${SIZE * SIZE}`;
  $('#board').innerHTML = CATEGORIES.map(
    (c, i) =>
      `<div class="col"><h2>${c.t}</h2>${c.q
        .map((_, j) => {
          const k = i + '-' + j,
            p = state.played[k],
            w = p && Object.keys(p.v).find((id) => p.v[id] === 1 && teamName(id));
          return `<button class="cell${p ? ' done' : ''}" data-k="${k}" aria-label="${c.t}, ${(j + 1) * 100}${p ? ', сыгран' : ''}" style="background:${CELL_COLORS[j]};color:${j > 2 ? '#fff' : '#0a2b33'}">${p ? (w ? escapeHtml(teamName(w)) : '—') : (j + 1) * 100}</button>`;
        })
        .join('')}</div>`,
  ).join('');
  $('#teams').innerHTML = state.teams
    .map(
      (t) =>
        `<button class="team${t.id === state.turn ? ' turn' : ''}" data-t="${t.id}" title="Передать ход этой команде"><span>${escapeHtml(t.name)}<small>${t.id === state.turn ? 'Выбирает вопрос' : ''}</small></span><b>${formatScore(score(t.id))}</b></button>`,
    )
    .join('');
}
$('#board').onclick = (e) => {
  const b = e.target.closest('[data-k]');
  if (b) openQuestion(b.dataset.k);
};
$('#teams').onclick = (e) => {
  const b = e.target.closest('[data-t]');
  if (b) {
    state.turn = b.dataset.t;
    saveGame();
  }
};

/* ---------- таймер ---------- */
let secondsLeft = 0,
  timerId = 0,
  deadline = 0;
function showTimer() {
  $('#time').textContent = secondsLeft;
  $('#time').classList.toggle('low', secondsLeft <= 10);
  $('#bTime').textContent = timerId
    ? 'Пауза'
    : secondsLeft < state.sec && secondsLeft > 0
      ? 'Дальше'
      : secondsLeft === 0
        ? 'Ещё раз'
        : 'Старт';
}
function stopTimer() {
  clearInterval(timerId);
  timerId = 0;
}
function resetTimer() {
  stopTimer();
  secondsLeft = state.sec;
  showTimer();
}
$('#bTime').onclick = () => {
  if (timerId) {
    stopTimer();
    return showTimer();
  }
  if (secondsLeft <= 0) secondsLeft = state.sec;
  deadline = Date.now() + secondsLeft * 1000;
  timerId = setInterval(() => {
    secondsLeft = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
    if (!secondsLeft) stopTimer();
    showTimer();
  }, 200);
  showTimer();
};

/* ---------- вопрос ---------- */
let current = null; // {k, shown, only, v, stage} или {fin:true, stage}
const questionDialog = $('#dQ');
const questionHtml = (x, shown, hint) =>
  `<p class="q">${renderText(x.q)}</p>${x.c ? `<pre>${highlight(x.c)}</pre>` : ''}${x.o ? `<ol class="opts">${x.o.map((o, i) => `<li class="${shown && i === x.r ? 'yes' : hint && x.x.includes(i) ? 'off' : ''}"><b>${'АБВГ'[i]}</b><span>${renderText(o)}</span></li>`).join('')}</ol>` : ''}${hint && x.h && !shown ? `<p class="hint">${renderText(x.h)}</p>` : ''}${shown ? `<div class="ans">${x.o ? '' : `<p>${renderText(x.a)}</p>`}${x.c2 ? `<pre>${highlight(x.c2)}</pre>` : ''}<p>${renderText(x.e)}</p></div>` : ''}`;
const verdictsHtml = (v, ids, sub) =>
  state.teams
    .filter((t) => ids.includes(t.id))
    .map(
      (t) =>
        `<div class="vd"><span><b>${escapeHtml(t.name)}</b><b class="pts">${sub(t.id)}</b></span><button data-v="1" data-t="${t.id}" aria-pressed="${v[t.id] === 1}" class="${v[t.id] === 1 ? 'on1' : ''}">Верно</button><button data-v="-1" data-t="${t.id}" aria-pressed="${v[t.id] === -1}" class="${v[t.id] === -1 ? 'on0' : ''}">Неверно</button></div>`,
    )
    .join('');
function openQuestion(k) {
  const p = state.played[k];
  current = {
    k,
    shown: !!p && p.s !== false,
    h: !!p?.h,
    only: p?.only || null,
    v: { ...(p?.v || {}) },
    stage: 'q',
  };
  if (!p && state.teams.length > 1 && state.cats.includes(k)) current.stage = 'cat';
  if (!p && state.dbl.includes(k)) {
    current.stage = 'dbl';
    current.only = state.turn;
  }
  resetTimer();
  drawQuestion();
  questionDialog.showModal();
}
function drawQuestion() {
  const top = $('#qM').scrollTop;
  if (current.fin) drawFinal();
  else {
    const [i, j] = current.k.split('-').map(Number),
      c = CATEGORIES[i];
    $('#qT').textContent = c.t;
    $('#qN').textContent = priceOf(current.k) + ' очков' + (current.h ? ', с подсказкой' : '');
    const t = current.stage === 'q';
    $('#time').hidden = $('#bTime').hidden = !t;
    if (current.stage === 'cat') {
      $('#qM').innerHTML =
        `<p class="q">Кот в мешке. Кому вы отдаёте этот вопрос?</p><div class="pick">${state.teams
          .filter((x) => x.id !== state.turn)
          .map((x) => `<button data-give="${x.id}">${escapeHtml(x.name)}</button>`)
          .join('')}</div>`;
      $('#qF').innerHTML = '<button data-do="back">Вернуть на поле</button>';
    } else if (current.stage === 'dbl') {
      $('#qM').innerHTML =
        `<p class="q">Двойная цена. Отвечает только ${escapeHtml(teamName(state.turn) || '')}: верный ответ приносит ${priceOf(current.k)}${state.pen ? ', ошибка столько же отнимает' : ''}.</p><div class="pick"><button class="pri" data-do="go">Открыть вопрос</button></div>`;
      $('#qF').innerHTML = '<button data-do="back">Вернуть на поле</button>';
    } else {
      $('#qM').innerHTML = `<div>${questionHtml(c.q[j], current.shown, current.h)}</div>`;
      const ids =
          current.only && teamName(current.only) ? [current.only] : state.teams.map((x) => x.id),
        x = c.q[j],
        used = current.shown || current.h || Object.keys(current.v).length;
      $('#qF').innerHTML =
        verdictsHtml(current.v, ids, (id) => formatScore(score(id))) +
        `<div class="vd ctl">${x.h || x.x ? `<button data-do="hint"${current.h || current.shown ? ' disabled' : ''}>${x.x ? 'Убрать два варианта' : 'Подсказка'}</button>` : ''}<button class="${x.h || x.x ? '' : 'wide2'}" data-do="ans"${current.shown ? ' disabled' : ''}>Показать ответ</button><button class="wide2 ${used ? 'pri' : ''}" data-do="${used ? 'done' : 'back'}">${used ? 'К полю' : 'Вернуть на поле'}</button></div>`;
    }
  }
  $('#qM').scrollTop = top;
}
function saveVerdict() {
  state.played[current.k] = {
    v: { ...current.v },
    only: current.only,
    h: !!current.h,
    s: current.shown,
  };
  saveGame();
}
questionDialog.onclick = (e) => {
  const b = e.target.closest('button');
  if (!b || !current) return;
  const d = b.dataset;
  if (current.fin && handleFinalClick(b)) return;
  if (d.give) {
    current.only = d.give;
    current.stage = 'q';
    drawQuestion();
  } else if (d.do === 'go') {
    current.stage = 'q';
    drawQuestion();
  } else if (d.do === 'ans') {
    current.shown = true;
    stopTimer();
    showTimer();
    if (!current.fin) saveVerdict();
    drawQuestion();
    $('.ans')?.scrollIntoView({ block: 'nearest' });
  } else if (d.do === 'hint') {
    current.h = true;
    saveVerdict();
    drawQuestion();
    $('.hint')?.scrollIntoView({ block: 'nearest' });
  } else if (d.do === 'back' || d.do === 'done') questionDialog.close();
  else if (d.v && !current.fin) {
    const t = d.t,
      v = +d.v;
    if (current.v[t] === v) delete current.v[t];
    else {
      if (v === 1) for (const x in current.v) if (current.v[x] === 1) delete current.v[x];
      current.v[t] = v;
      stopTimer();
      showTimer();
      if (v === 1) {
        current.shown = true;
        state.turn = t;
      }
    }
    if (current.shown || current.h || Object.keys(current.v).length) saveVerdict();
    else {
      delete state.played[current.k];
      saveGame();
    }
    drawQuestion();
    if (v === 1) $('.ans')?.scrollIntoView({ block: 'nearest' });
  }
};
questionDialog.onclose = () => {
  stopTimer();
  current = null;
  drawBoard();
};

/* ---------- финал ---------- */
const maxBet = (id) => Math.max(500, baseScore(id));
function drawFinal() {
  const f = state.fin;
  $('#qT').textContent = 'Финал';
  $('#qN').textContent = f ? FINALS[f.i].t : '';
  $('#time').hidden = $('#bTime').hidden = current.stage !== 'q';
  const back = '<button data-do="back">К полю</button>';
  if (current.stage === 'theme') {
    $('#qM').innerHTML =
      `<p class="q">Выберите тему финала</p><div class="pick">${FINALS.map((x, i) => `<button data-theme-i="${i}">${x.t}</button>`).join('')}</div>`;
    $('#qF').innerHTML = back;
  } else if (current.stage === 'bets') {
    $('#qM').innerHTML =
      `<p class="q">Ставки. Тема: ${FINALS[f.i].t}</p><div class="bet">${state.teams.map((t) => `<label for="b-${t.id}">${escapeHtml(t.name)}<small>до ${maxBet(t.id)}</small></label><input id="b-${t.id}" data-bet="${t.id}" type="number" inputmode="numeric" min="0" step="100" max="${maxBet(t.id)}" value="${f.bets[t.id] ?? 0}">`).join('')}</div><p class="note">Команда с маленьким или отрицательным счётом может поставить до 500, чтобы у всех был шанс.</p>`;
    $('#qF').innerHTML =
      '<button class="pri" data-f="q">Показать вопрос</button><button data-f="theme">Сменить тему</button>' +
      back;
  } else if (current.stage === 'q') {
    $('#qM').innerHTML = `<div>${questionHtml(FINALS[f.i], current.shown)}</div>`;
    $('#qF').innerHTML =
      verdictsHtml(
        f.v,
        state.teams.map((t) => t.id),
        (id) => 'ставка ' + (f.bets[id] || 0),
      ) +
      `<div class="vd ctl one"><button data-do="ans"${current.shown ? ' disabled' : ''}>Показать ответ</button><button class="pri" data-f="end">Итоги</button></div>`;
  } else {
    const r = state.teams.map((t) => ({ n: t.name, s: score(t.id) })).sort((a, b) => b.s - a.s),
      top = r.filter((x) => x.s === r[0].s);
    $('#qM').innerHTML =
      `<p class="q">${top.length > 1 ? 'Ничья: ' + escapeHtml(top.map((x) => x.n).join(', ')) : 'Победитель: ' + escapeHtml(top[0].n)}</p><ol class="rank">${r.map((x) => `<li><span>${escapeHtml(x.n)}</span><span>${formatScore(x.s)}</span></li>`).join('')}</ol>`;
    $('#qF').innerHTML =
      '<button data-f="q">Назад к вопросу</button><button data-f="theme">Сыграть другой финал</button>' +
      back;
  }
}
function handleFinalClick(b) {
  const d = b.dataset;
  if (d.themeI !== undefined) {
    state.fin = { i: +d.themeI, bets: {}, v: {} };
    current.stage = 'bets';
    current.shown = false;
    saveGame();
    drawQuestion();
    return true;
  }
  if (d.f) {
    if (d.f === 'theme') {
      state.fin = null;
      saveGame();
    }
    if (d.f === 'q' && current.stage === 'bets') resetTimer();
    else stopTimer();
    current.stage = d.f;
    drawQuestion();
    showTimer();
    return true;
  }
  if (d.v) {
    const v = +d.v,
      f = state.fin;
    if (f.v[d.t] === v) delete f.v[d.t];
    else f.v[d.t] = v;
    saveGame();
    drawQuestion();
    return true;
  }
  return false;
}
questionDialog.addEventListener('change', (e) => {
  const id = e.target.dataset.bet;
  if (!id) return;
  const n = Math.min(maxBet(id), Math.max(0, Math.round(+e.target.value) || 0));
  e.target.value = n;
  state.fin.bets[id] = n;
  saveGame();
});
$('#bFin').onclick = () => {
  current = {
    fin: true,
    shown: false,
    stage: state.fin ? (Object.keys(state.fin.v).length ? 'end' : 'bets') : 'theme',
  };
  resetTimer();
  drawQuestion();
  questionDialog.showModal();
};

/* ---------- команды и правила ---------- */
const settingsDialog = $('#dSet');
let resetArmed = false;
function drawSettings() {
  settingsDialog.innerHTML = `<h2>Команды и правила</h2>${state.teams.map((t, i) => `<div class="row"><input id="n-${t.id}" data-name="${t.id}" maxlength="24" value="${escapeHtml(t.name)}" aria-label="Название команды ${i + 1}"><button data-adj="-100" data-t="${t.id}" aria-label="Отнять 100">−</button><output>${formatScore(score(t.id))}</output><button data-adj="100" data-t="${t.id}" aria-label="Добавить 100">+</button><button data-del="${t.id}" aria-label="Удалить команду"${state.teams.length < 2 ? ' disabled' : ''}>×</button></div>`).join('')}
 <button data-add${state.teams.length > 5 ? ' disabled' : ''}>Добавить команду</button>
 <h3>Правила</h3><div class="two"><label for="sec">Время на ответ<select id="sec">${[30, 45, 60, 90, 120].map((n) => `<option value="${n}"${n === state.sec ? ' selected' : ''}>${n} секунд</option>`).join('')}</select></label>
 <label for="pen">За неверный ответ<select id="pen"><option value="1"${state.pen ? ' selected' : ''}>отнимать очки</option><option value="0"${state.pen ? '' : ' selected'}>не отнимать</option></select></label></div>
 <p>Подсказки есть у вопросов от 400 и выше. С подсказкой вопрос до конца стоит половину цены для всех команд.</p><p>На поле спрятаны три «кота в мешке» и две «двойные цены», в каждой новой игре на новых местах. Если засчитали не той команде, откройте сыгранный вопрос и поменяйте решение.</p>
 <div class="act"><button class="pri" data-x="ok">Готово</button><button data-x="new">${resetArmed ? 'Точно сбросить поле и счёт?' : 'Новая игра'}</button></div>
 <h3>Перенос на другой компьютер</h3><div class="act move"><button data-x="export">Сохранить игру в файл</button><button data-x="import">Загрузить из файла</button><input type="file" id="saveFile" accept=".json,application/json" hidden></div><p id="importError" role="alert" hidden>Не получилось прочитать файл. Выберите тот, что сохранила эта игра.</p>`;
}
$('#bSet').onclick = () => {
  resetArmed = false;
  drawSettings();
  settingsDialog.showModal();
};
settingsDialog.onclick = (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  const d = b.dataset;
  if (d.x === 'ok') return settingsDialog.close();
  if (d.x === 'export') return exportGame();
  if (d.x === 'import') return $('#saveFile').click();
  if (d.x === 'new') {
    if (!resetArmed) {
      resetArmed = true;
    } else {
      resetArmed = false;
      state = createGame(state.teams.map((t) => ({ ...t, adj: 0 })));
      state.turn = state.teams[0].id;
      saveGame();
      return settingsDialog.close();
    }
  }
  if (d.adj) {
    state.teams.find((t) => t.id === d.t).adj += +d.adj;
    saveGame();
  }
  if (d.del) {
    state.teams = state.teams.filter((t) => t.id !== d.del);
    if (state.turn === d.del) state.turn = state.teams[0].id;
    saveGame();
  }
  if ('add' in d) {
    let i = 1;
    while (state.teams.some((t) => t.id === 't' + i)) i++;
    state.teams.push({ id: 't' + i, name: 'Команда ' + i, adj: 0 });
    saveGame();
  }
  drawSettings();
};
settingsDialog.addEventListener('change', async (e) => {
  const t = e.target;
  if (t.id === 'saveFile') {
    const ok = await importGame(t.files[0]);
    drawSettings();
    $('#importError').hidden = ok;
    return;
  }
  if (t.dataset.name) {
    const x = state.teams.find((y) => y.id === t.dataset.name);
    x.name = t.value.trim() || x.name;
  }
  if (t.id === 'sec') state.sec = +t.value;
  if (t.id === 'pen') state.pen = t.value === '1';
  saveGame();
});

$('#bFull').onclick = async () => {
  try {
    document.fullscreenElement
      ? await document.exitFullscreen()
      : await document.documentElement.requestFullscreen();
  } catch {
    $('#bFull').textContent = 'Нажмите F11';
  }
};
document.addEventListener('fullscreenchange', () => {
  $('#bFull').textContent = document.fullscreenElement ? 'Свернуть' : 'На весь экран';
});
drawBoard();
