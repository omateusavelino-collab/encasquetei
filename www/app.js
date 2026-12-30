const CATEGORIES = window.ESCASQUETEI_CATEGORIES;
const BASE_DECK = window.ESCASQUETEI_BASE_DECK;

const TOTAL_CELLS = 130;
const BONUS_CELLS = new Set([8, 16, 24, 33, 42, 51, 60, 69, 78, 87, 96, 105, 114, 122]);
const BLUE_CELLS = new Set([12, 28, 46, 64, 82, 100, 118]);
const PAWN_COLORS = [
  'var(--color-pawn-1)',
  'var(--color-pawn-2)',
  'var(--color-pawn-3)',
  'var(--color-pawn-4)',
  'var(--color-pawn-5)',
  'var(--color-pawn-6)'
];
const BONUS_REWARDS = [10, 8, 6, 4, 2];
const TURN_SECONDS = 60; // tempo para responder depois de abrir a dica (1:00)
const REVEAL_SECONDS = 8; // o pop-up da resposta segue sozinho depois disso
const COMMUNITY_KEY = 'escasquetei_community_cards_v1';
const LEGACY_COMMUNITY_KEY = 'perfil8_community_cards_v1';
const GAME_STATE_KEY = 'escasquetei_saved_game_v1';
const SETUP_KEY = 'escasquetei_setup_v1';

const state = {
  mode: 'auto', // 'auto' | 'human'
  playerCount: 3,
  players: [],
  deck: [],
  deckIndex: 0,
  roundNumber: 1,
  mediatorIndex: 0,
  turnIndex: 0,
  revealedClues: new Map(), // num (1..20) -> { text, special }
  eliminated: new Set(),
  hasPickedClueThisTurn: false,
  roundClues: [], // as 20 dicas da carta, embaralhadas a cada rodada
  lastClue: null, // { num, text, special } a dica que acabou de sair
  deadline: null, // hora (ms) em que acaba o tempo do jogador da vez
  reveal: null, // pop-up de acerto/erro mostrando a resposta
  bluePool: 5,
  secretVisible: false,
  roundEnded: false,
  bonus: null,
  blueReq: null,
  winner: null,
  banner: { m: '', t: 'neutral' },
  mobileTab: 'round'
};

// Elements
const elSetup = document.getElementById('screen-setup');
const elGame = document.getElementById('screen-game');
const elSetupPlayers = document.getElementById('setup-players');
const elTopbarStatus = document.getElementById('topbar-status');
const elBtnNewGame = document.getElementById('btn-new-game');
const elBoardCanvas = document.getElementById('board-canvas');
const elPreviewCanvas = document.getElementById('preview-canvas');
const PAWN_LIGHT_TEXT = [false, true, false, false, false, false];
let board = null;
let preview = null;
const elScoreboard = document.getElementById('scoreboard');
const elRoundHeading = document.getElementById('round-heading');
const elDeckCounter = document.getElementById('deck-counter');
const elCatStrip = document.getElementById('cat-strip');
const elStatUsed = document.getElementById('stat-used');
const elStatReward = document.getElementById('stat-reward');
const elStatBlue = document.getElementById('stat-blue');
const elTurnBanner = document.getElementById('turn-banner');
const elMediatorPanel = document.getElementById('mediator-panel');
const elMediatorLabel = document.getElementById('mediator-label');
const elBtnToggleSecret = document.getElementById('btn-toggle-secret');
const elJudgeQ = document.getElementById('judge-q');
const elJudgeHint = document.getElementById('judge-hint');
const elBtnMedCorrect = document.getElementById('btn-med-correct');
const elBtnMedWrong = document.getElementById('btn-med-wrong');
const elSecretBox = document.getElementById('secret-box');
const elSecretAnswer = document.getElementById('secret-answer-text');
const elClueGrid = document.getElementById('clue-grid');
const elGuessForm = document.getElementById('guess-form');
const elGuessInput = document.getElementById('guess-input');
const elGuessLabel = document.getElementById('guess-label');
const elBtnSubmitGuess = document.getElementById('btn-submit-guess');
const elBtnPassTurn = document.getElementById('btn-pass-turn');
const elBtnBlueChip = document.getElementById('btn-blue-chip');
const elHumanExtra = document.getElementById('human-extra-actions');
const elGuessRow = document.getElementById('guess-row');
const elRemoteWait = document.getElementById('remote-wait');
const elBtnBlueChipHuman = document.getElementById('btn-blue-chip-human');
const elClueFeed = document.getElementById('clue-feed');
const elSpotlight = document.getElementById('clue-spotlight');
const elSpotNum = document.getElementById('spot-num');
const elSpotText = document.getElementById('spot-text');
const elTimer = document.getElementById('turn-timer');
const elTimerVal = document.getElementById('turn-timer-val');
const elTimerBar = document.getElementById('turn-timer-bar');
const elToast = document.getElementById('toast');
const elMobileTabs = document.getElementById('mobile-tabs');
const elPanelBoard = document.getElementById('panel-board');
const elPanelRound = document.getElementById('panel-round');

// Utilities
function normalizeText(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// ---------- conferência de palpites tolerante ----------
// Aceita pequenos erros de digitação, ignora acentos, artigos e espaços e,
// para Pessoa e Lugar, aceita só uma parte do nome (ex.: "Frida" ou "Kahlo").
const STOPWORDS = new Set(['de', 'da', 'do', 'das', 'dos', 'e', 'o', 'a', 'os', 'as', 'um', 'uma', 'the', 'ano', 'em', 'no', 'na']);
const GENERIC_WORDS = new Set(['biblioteca', 'cidade', 'ilha', 'ilhas', 'rio', 'monte', 'serra', 'praia', 'lago', 'parque', 'museu', 'torre', 'ponte', 'palacio', 'igreja', 'catedral', 'estadio', 'sistema', 'cubo', 'santa', 'santo', 'sao', 'dona', 'dom']);
function sigTokens(str) {
  return normalizeText(str).split(' ').filter((t) => t && !STOPWORDS.has(t));
}
function editDistance(a, b) {
  const m = a.length, n = b.length;
  if (!m) return n;
  if (!n) return m;
  const d = [];
  for (let i = 0; i <= m; i++) { d.push(new Array(n + 1).fill(0)); d[i][0] = i; }
  for (let j = 0; j <= n; j++) d[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return d[m][n];
}
function tolerance(len) {
  if (len <= 4) return 0;
  if (len <= 7) return 1;
  if (len <= 11) return 2;
  return 3;
}
function closeEnough(guess, target) {
  if (!guess || !target) return false;
  if (/\d/.test(guess) || /\d/.test(target)) return guess === target; // anos e números: só exato
  return editDistance(guess, target) <= tolerance(target.length);
}
function matchesAnswer(card, raw) {
  const gTokens = sigTokens(raw);
  if (!gTokens.length) return false;
  const gJoined = gTokens.join('');
  const targets = [card.answer, ...(card.aliases || [])];
  for (const t of targets) {
    const tt = sigTokens(t);
    if (tt.length && closeEnough(gJoined, tt.join(''))) return true;
  }
  // parte do nome: cada palavra do palpite tem que bater com uma palavra marcante da resposta
  if (card.category === 'Pessoa' || card.category === 'Lugar') {
    const parts = [...new Set(targets.flatMap(sigTokens))].filter((t) => t.length >= 4 && !GENERIC_WORDS.has(t) && !/\d/.test(t));
    if (parts.length && gTokens.every((g) => parts.some((t) => closeEnough(g, t))) && gTokens.some((g) => g.length >= 4)) return true;
  }
  return false;
}

function shuffle(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

// ---------- persistência híbrida (localStorage + Capacitor Preferences no APK) ----------
function getNativePrefs() {
  return window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.Preferences
    ? window.Capacitor.Plugins.Preferences
    : null;
}

function storageGetSync(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function storageSet(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Ignore storage quota errors
  }
  const prefs = getNativePrefs();
  if (prefs) {
    prefs.set({ key, value }).catch(() => {});
  }
}

function storageRemove(key) {
  try {
    localStorage.removeItem(key);
  } catch {
    // Ignore storage errors
  }
  const prefs = getNativePrefs();
  if (prefs) {
    prefs.remove({ key }).catch(() => {});
  }
}

function loadCommunityCards() {
  try {
    let raw = storageGetSync(COMMUNITY_KEY);
    if (!raw) {
      // cartas salvas antes da troca de nome: leva para a chave nova
      raw = storageGetSync(LEGACY_COMMUNITY_KEY);
      if (raw) storageSet(COMMUNITY_KEY, raw);
    }
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function saveCommunityCards(cards) {
  storageSet(COMMUNITY_KEY, JSON.stringify(cards));
}

// Sem repetição entre partidas: cada aparelho lembra as cartas já jogadas e começa pelas inéditas.
const SEEN_KEY = 'escasquetei-cartas-vistas';
function loadSeen() { try { const v = JSON.parse(storageGetSync(SEEN_KEY) || '[]'); return Array.isArray(v) ? v : []; } catch { return []; } }
function saveSeen(v) { storageSet(SEEN_KEY, JSON.stringify(v.slice(-2000))); }
const cardKey = (c) => c.id || c.answer;

function buildDeck() {
  const all = [...BASE_DECK, ...loadCommunityCards()];
  const seen = loadSeen();
  const order = new Map(seen.map((id, i) => [id, i]));
  const fresh = shuffle(all.filter((c) => !order.has(cardKey(c))));
  // as já vistas vão para o fim, das mais antigas para as mais recentes
  const old = all.filter((c) => order.has(cardKey(c))).sort((a, b) => order.get(cardKey(a)) - order.get(cardKey(b)));
  if (!fresh.length) saveSeen(seen.slice(-Math.floor(all.length / 2)));
  return [...fresh, ...old];
}

let lastSeenKey = null;
function currentCard() {
  const c = state.deck[state.deckIndex % state.deck.length];
  if (c && cardKey(c) !== lastSeenKey) {
    lastSeenKey = cardKey(c);
    saveSeen([...loadSeen().filter((x) => x !== lastSeenKey), lastSeenKey]);
  }
  return c;
}

function isSpecialClue(text) {
  const norm = normalizeText(text);
  if (norm.includes('perca a vez') || norm.includes('perca sua vez')) return { type: 'skip' };
  const adv = norm.match(/avance (\d+)/);
  if (adv) return { type: 'move', delta: Number(adv[1]) };
  const back = norm.match(/volte (\d+)/);
  if (back) return { type: 'move', delta: -Number(back[1]) };
  return null;
}

function setBanner(msg, tone = 'neutral') {
  state.banner = { m: msg, t: tone };
  elTurnBanner.textContent = msg;
  elTurnBanner.className = 'status-banner mt-md';
  if (tone === 'ok') elTurnBanner.classList.add('status-banner--ok');
  if (tone === 'warn') elTurnBanner.classList.add('status-banner--warn');
  if (tone === 'err') elTurnBanner.classList.add('status-banner--err');
}

// Aviso rápido no canto (palpite errado, tempo esgotado)
let toastTimer = 0;
function showToast(msg, tone = 'err') {
  if (!elToast) return;
  elToast.textContent = msg;
  elToast.className = 'toast toast--' + tone + ' toast--show';
  elToast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { elToast.classList.remove('toast--show'); setTimeout(() => { elToast.hidden = true; }, 250); }, 2600);
}

// ---------- tempo para responder (1:00 depois de abrir a dica) ----------
let turnTimerId = 0;
function clearTurnTimer() {
  clearTimeout(turnTimerId);
  turnTimerId = 0;
  state.deadline = null;
}
function armTurnTimer(ms = TURN_SECONDS * 1000) {
  clearTimeout(turnTimerId);
  state.deadline = Date.now() + ms;
  turnTimerId = setTimeout(onTurnTimeout, ms);
}
function onTurnTimeout() {
  if (state.roundEnded || state.deadline == null) return;
  // com bônus, ficha azul ou pop-up abertos, dá mais alguns segundos
  if (state.bonus || state.blueReq != null || state.reveal) { armTurnTimer(5000); renderAll(); return; }
  const p = state.players[state.turnIndex];
  elGuessInput.value = '';
  showToast(`Tempo esgotado! ${p.name} perdeu a vez.`, 'warn');
  passTurnToNext(`Tempo esgotado para ${p.name}.`, 'warn');
}
function fmtTime(sec) {
  const s = Math.max(0, Math.ceil(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
function updateTimerUI() {
  if (!elTimer) return;
  const on = state.deadline != null && !state.roundEnded && !elGame.hidden;
  elTimer.hidden = !on;
  if (!on) return;
  const rest = Math.max(0, (state.deadline - Date.now()) / 1000);
  elTimerVal.textContent = fmtTime(rest);
  elTimerBar.style.transform = `scaleX(${Math.min(1, rest / TURN_SECONDS)})`;
  elTimer.classList.toggle('turn-timer--low', rest <= 15);
}
setInterval(updateTimerUI, 250);

// ---------- pop-up com a palavra da carta (acerto, erro, carta pulada) ----------
let revealTimer = 0;
let revealThen = null;
function showReveal({ tone, kicker, word, detail, then }) {
  clearTurnTimer();
  state.reveal = { tone, kicker, word, detail, until: Date.now() + REVEAL_SECONDS * 1000 };
  revealThen = then || null;
  const dlg = document.getElementById('dialog-reveal');
  dlg.className = 'dialog reveal reveal--' + tone;
  document.getElementById('reveal-kicker').textContent = kicker;
  document.getElementById('reveal-word').textContent = word;
  document.getElementById('reveal-detail').textContent = detail || '';
  const word2 = document.getElementById('reveal-word');
  word2.classList.remove('reveal-pop'); void word2.offsetWidth; word2.classList.add('reveal-pop');
  if (!dlg.open) dlg.showModal();
  clearInterval(revealTimer);
  const tick = () => {
    const rest = Math.ceil((state.reveal ? state.reveal.until - Date.now() : 0) / 1000);
    document.getElementById('reveal-count').textContent = rest > 0 ? `Segue sozinho em ${rest}s` : '';
    if (rest <= 0) closeReveal();
  };
  tick();
  revealTimer = setInterval(tick, 250);
  if (typeof pushViews === 'function') pushViews();
}
function closeReveal() {
  if (!state.reveal) return;
  clearInterval(revealTimer);
  state.reveal = null;
  const dlg = document.getElementById('dialog-reveal');
  if (dlg.open) dlg.close();
  const fn = revealThen;
  revealThen = null;
  if (fn) fn(); else if (typeof pushViews === 'function') pushViews();
}
document.getElementById('btn-reveal-next').addEventListener('click', closeReveal);
document.getElementById('dialog-reveal').addEventListener('cancel', (e) => { e.preventDefault(); closeReveal(); });

// Peão: quadrado com o número do jogador, na mesma cor usada no tabuleiro
function styleDot(dot, idx) {
  dot.style.background = PAWN_COLORS[idx % PAWN_COLORS.length];
  dot.style.color = PAWN_LIGHT_TEXT[idx % PAWN_LIGHT_TEXT.length] ? 'var(--color-ink)' : 'var(--color-on-accent)';
  dot.textContent = String((idx % 6) + 1);
}

// Setup Screen
function renderSetupPlayers() {
  elSetupPlayers.innerHTML = '';
  for (let i = 0; i < state.playerCount; i++) {
    const row = document.createElement('div');
    row.className = 'player-row';

    const dot = document.createElement('span');
    dot.className = 'pawn-dot';
    styleDot(dot, i);

    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'input';
    input.value = `Jogador ${i + 1}`;
    input.setAttribute('aria-label', `Nome do jogador ${i + 1}`);
    input.dataset.playerInput = String(i);

    row.append(dot, input);
    elSetupPlayers.appendChild(row);
  }
}

document.querySelectorAll('[data-mode]').forEach((btn) => {
  btn.addEventListener('click', () => {
    state.mode = btn.dataset.mode;
    document.querySelectorAll('[data-mode]').forEach((b) =>
      b.setAttribute('aria-pressed', String(b === btn))
    );
    document.getElementById('mode-desc').textContent =
      state.mode === 'auto'
        ? 'Todos os jogadores dão palpites na tela; o sistema lê as dicas e valida as respostas.'
        : 'Um jogador por rodada é o Mediador, vê a resposta secreta na cortina e julga os palpites da mesa.';
  });
});

document.querySelectorAll('[data-count]').forEach((btn) => {
  btn.addEventListener('click', () => {
    state.playerCount = Number(btn.dataset.count);
    document.querySelectorAll('[data-count]').forEach((b) =>
      b.setAttribute('aria-pressed', String(b === btn))
    );
    renderSetupPlayers();
    syncPreview();
  });
});

// Start Game
document.getElementById('btn-start-game').addEventListener('click', () => {
  const inputs = [...elSetupPlayers.querySelectorAll('input')];
  state.players = inputs.map((inp, idx) => ({
    id: idx,
    name: inp.value.trim() || `Jogador ${idx + 1}`,
    color: PAWN_COLORS[idx],
    colorIdx: idx,
    pos: 0,
    blueChips: 1
  }));
  state.bluePool = Math.max(0, 5 - state.players.length);
  // Official rule: 5 blue chips total on table; if >5 players, 5 available in pool
  if (state.players.length > 5) {
    state.players.forEach((p, i) => {
      p.blueChips = i < 5 ? 1 : 0;
    });
    state.bluePool = 0;
  }

  state.deck = buildDeck();
  state.deckIndex = 0;
  state.roundNumber = 1;
  state.mediatorIndex = 0;

  elSetup.hidden = true;
  elGame.hidden = false;
  elBtnNewGame.hidden = false;
  elMobileTabs.hidden = false;
  saveSetupPrefs();
  if (preview) { preview.destroy(); preview = null; }
  if (board) board.destroy();
  board = createBoard(elBoardCanvas, false);
  wireBoardControls();

  startRound();
});

elBtnNewGame.addEventListener('click', () => {
  clearSavedGameState();
  clearTurnTimer();
  clearInterval(revealTimer);
  revealThen = null;
  state.reveal = null;
  const rd = document.getElementById('dialog-reveal');
  if (rd.open) rd.close();
  elGame.hidden = true;
  elSetup.hidden = false;
  elBtnNewGame.hidden = true;
  elMobileTabs.hidden = true;
  if (board) { board.destroy(); board = null; }
  syncPreview();
  elTopbarStatus.textContent = 'Mesa digital pronta para jogar';
});

function nextEligibleGuesser(fromIndex) {
  const n = state.players.length;
  for (let step = 1; step <= n; step++) {
    const idx = (fromIndex + step) % n;
    if (state.mode === 'human' && idx === state.mediatorIndex) continue;
    if (!state.eliminated.has(idx)) return idx;
  }
  return -1;
}

function startRound() {
  state.revealedClues.clear();
  state.eliminated.clear();
  state.hasPickedClueThisTurn = false;
  state.roundClues = shuffle(currentCard().clues);
  state.lastClue = null;
  clearTurnTimer();
  state.secretVisible = false;
  state.roundEnded = false;
  state.blueReq = null;
  state.winner = null;

  if (state.mode === 'human') {
    state.turnIndex = (state.mediatorIndex + 1) % state.players.length;
  } else {
    state.turnIndex = (state.roundNumber - 1) % state.players.length;
  }

  const card = currentCard();
  elSecretBox.hidden = true;
  elBtnToggleSecret.textContent = 'Espiar a resposta';
  elBtnToggleSecret.setAttribute('aria-expanded', 'false');
  elGuessInput.value = '';
  setBanner(`${state.players[state.turnIndex].name}, escolha um número de 1 a 20 para abrir a rodada.`);
  state.spinUntil = Date.now() + spinCategory(card.category);
  renderAll();
}

// ---------- roleta da categoria (curtinha, no começo de cada carta) ----------
let spinTimers = [];
function spinCategory(target, root = document.body) {
  spinTimers.forEach(clearTimeout); spinTimers = [];
  const old = root.querySelector(':scope > .cat-spin'); if (old) old.remove();
  const cats = (window.ESCASQUETEI_CATEGORIES || [target]).slice();
  const box = document.createElement('div');
  box.className = 'cat-spin';
  box.setAttribute('role', 'status'); box.setAttribute('aria-live', 'polite');
  const card = document.createElement('div'); card.className = 'cat-spin-card';
  const kicker = document.createElement('p'); kicker.className = 'cat-spin-kicker'; kicker.textContent = 'Sorteando a categoria';
  const win = document.createElement('div'); win.className = 'cat-spin-window';
  const word = document.createElement('div'); word.className = 'cat-spin-word';
  const dots = document.createElement('div'); dots.className = 'cat-spin-dots';
  const dotEls = cats.map((c) => { const d = document.createElement('span'); d.className = 'cat-spin-dot'; d.title = c; dots.appendChild(d); return d; });
  win.appendChild(word); card.append(kicker, win, dots); box.appendChild(card); root.appendChild(box);
  const show = (i, final) => {
    word.textContent = cats[i];
    word.classList.remove('cat-spin-tick', 'cat-spin-land'); void word.offsetWidth;
    word.classList.add(final ? 'cat-spin-land' : 'cat-spin-tick');
    dotEls.forEach((d, k) => d.classList.toggle('cat-spin-dot--on', k === i));
  };
  const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const delays = reduce ? [] : [70, 70, 75, 85, 95, 110, 130, 155, 185, 225];
  const end = Math.max(0, cats.indexOf(target));
  let i = (end - delays.length % cats.length + cats.length * 3) % cats.length, t = 0;
  delays.forEach((d) => { const k = i; spinTimers.push(setTimeout(() => show(k, false), t)); t += d; i = (i + 1) % cats.length; });
  spinTimers.push(setTimeout(() => { show(end, true); kicker.textContent = 'Categoria'; }, t));
  const total = t + 900;
  spinTimers.push(setTimeout(() => { box.classList.add('cat-spin--out'); }, total - 200));
  spinTimers.push(setTimeout(() => { box.remove(); }, total));
  box.addEventListener('click', () => { spinTimers.forEach(clearTimeout); box.remove(); state.spinUntil = 0; });
  return total;
}
window.spinCategory = spinCategory;

function advancePlayerPosition(playerIdx, delta, fromNormalScoring = false, deferBonus = false) {
  const p = state.players[playerIdx];
  const nextPos = Math.max(0, Math.min(TOTAL_CELLS, p.pos + delta));
  p.pos = nextPos;

  if (nextPos >= TOTAL_CELLS) {
    renderBoard();
    renderScoreboard();
    showVictory(p);
    return 'victory';
  }

  if (fromNormalScoring && BLUE_CELLS.has(nextPos) && state.bluePool > 0) {
    p.blueChips += 1;
    state.bluePool -= 1;
    setBanner(`${p.name} caiu na casa Azul e ganhou +1 Ficha Azul!`, 'ok');
  }

  if (fromNormalScoring && BONUS_CELLS.has(nextPos)) {
    if (!deferBonus) openBonusDialog(playerIdx);
    return 'bonus';
  }

  return 'ok';
}

function onCluePick(num) {
  if (state.roundEnded || state.revealedClues.has(num) || state.bonus || state.blueReq != null || state.reveal) return;
  if (state.spinUntil && Date.now() < state.spinUntil) return;
  if (state.mode === 'auto' && state.hasPickedClueThisTurn) {
    setBanner(`${state.players[state.turnIndex].name}, dê seu palpite ou passe a vez antes de abrir outra dica.`, 'warn');
    return;
  }
  const text = state.roundClues[num - 1] || 'Dica indisponível';
  const special = isSpecialClue(text);
  state.revealedClues.set(num, { text, special });
  state.lastClue = { num, text, special: !!special };
  const activePlayer = state.players[state.turnIndex];

  if (special) {
    if (special.type === 'skip') {
      showToast(`${activePlayer.name} tirou "Perca a vez"!`, 'warn');
      passTurnToNext(`${activePlayer.name} tirou "${text}" e perdeu a vez.`, 'warn');
      return;
    }
    if (special.type === 'move') {
      const res = advancePlayerPosition(state.turnIndex, special.delta, false);
      setBanner(`${activePlayer.name} tirou "${text}"! Agora dê seu palpite.`, 'warn');
      if (res === 'victory') return;
      state.hasPickedClueThisTurn = true;
      armTurnTimer();
    }
  } else {
    state.hasPickedClueThisTurn = true;
    armTurnTimer();
    setBanner(`${activePlayer.name}, dê seu palpite! Você tem ${fmtTime(TURN_SECONDS)}.`);
  }
  renderAll();
}

// A carta só acaba quando alguém acerta ou quando as 20 dicas foram abertas.
function passTurnToNext(msg, tone) {
  clearTurnTimer();
  state.hasPickedClueThisTurn = false;
  const next = nextEligibleGuesser(state.turnIndex);
  if (next === -1 || state.revealedClues.size >= 20) {
    endRoundNoWinner(msg);
    return;
  }
  state.turnIndex = next;
  setBanner(`${msg ? msg + ' ' : ''}Vez de ${state.players[next].name} escolher um número de 1 a 20.`, tone || 'neutral');
  renderAll();
}

function endRoundNoWinner(msg) {
  const card = currentCard();
  state.roundEnded = true;
  clearTurnTimer();
  setBanner(`${msg ? msg + ' ' : ''}Acabaram as dicas e ninguém acertou. A resposta era "${card.answer}".`, 'err');
  renderAll();
  showReveal({
    tone: 'err',
    kicker: 'Ninguém acertou! A palavra era',
    word: card.answer,
    detail: `Acabaram as 20 dicas. Categoria: ${card.category}.`,
    then: nextRound
  });
}

function handleWinRound(winnerIdx, guessText) {
  const k = state.revealedClues.size;
  const guesserPoints = Math.max(1, 20 - k);
  const winner = state.players[winnerIdx];
  const card = currentCard();
  state.roundEnded = true;
  clearTurnTimer();

  let statusMsg = `${winner.name} acertou "${card.answer}" e avançou ${guesserPoints} casas!`;
  let detail = `${winner.name} avança ${guesserPoints} casas com ${k} dica${k === 1 ? '' : 's'} aberta${k === 1 ? '' : 's'}.`;
  if (guessText && normalizeText(guessText) !== normalizeText(card.answer)) detail += ` Palpite aceito: "${guessText.trim()}".`;
  if (state.mode === 'human') {
    const mediator = state.players[state.mediatorIndex];
    if (k > 0) {
      const medRes = advancePlayerPosition(state.mediatorIndex, k, false);
      statusMsg += ` ${mediator.name} (mediador) avançou ${k}.`;
      detail += ` ${mediator.name} (mediador) avança ${k}.`;
      if (medRes === 'victory') return;
    }
  }

  const res = advancePlayerPosition(winnerIdx, guesserPoints, true, true);
  if (res === 'victory') return;
  setBanner(statusMsg, 'ok');
  renderAll();
  showReveal({
    tone: 'ok',
    kicker: `${winner.name} acertou!`,
    word: card.answer,
    detail,
    then: res === 'bonus' ? () => openBonusDialog(winnerIdx) : nextRound
  });
}

function nextRound() {
  state.roundNumber += 1;
  state.deckIndex += 1;
  if (state.mode === 'human') {
    state.mediatorIndex = (state.mediatorIndex + 1) % state.players.length;
  }
  startRound();
}

// ---------- quem joga onde ----------
// Um assento é remoto quando o celular dele está conectado; se a conexão cai, o assento volta a jogar neste aparelho.
function isRemote(seat) { return !!(window.REDE && window.REDE.mesa.ligada(seat)); }
function mediatorRemote() { return state.mode === 'human' && isRemote(state.mediatorIndex); }

function isCorrect(card, raw) {
  return matchesAnswer(card, raw);
}

// Palpite do jogador da vez (modo automático)
function submitGuess(raw, local) {
  if (state.roundEnded || state.mode !== 'auto' || state.bonus || state.blueReq != null || state.reveal) return;
  if (!state.hasPickedClueThisTurn) return;
  if (!normalizeText(raw)) {
    if (local) {
      elGuessInput.setAttribute('aria-invalid', 'true');
      setBanner('Digite um palpite antes de enviar.', 'err');
      elGuessInput.focus();
    }
    return;
  }
  elGuessInput.removeAttribute('aria-invalid');
  if (isCorrect(currentCard(), raw)) {
    handleWinRound(state.turnIndex, raw);
  } else {
    const who = state.players[state.turnIndex].name;
    elGuessInput.value = '';
    showToast(`${who} errou: "${String(raw).trim().slice(0, 40)}"`, 'err');
    passTurnToNext(`${who} errou ("${String(raw).trim().slice(0, 40)}").`, 'err');
  }
}

function passAction() {
  if (state.roundEnded || state.mode !== 'auto' || state.bonus || state.blueReq != null) return;
  elGuessInput.value = '';
  passTurnToNext(`${state.players[state.turnIndex].name} passou a vez.`);
}

elGuessForm.addEventListener('submit', (e) => {
  e.preventDefault();
  if (isRemote(state.turnIndex)) return;
  submitGuess(elGuessInput.value, true);
});
elBtnPassTurn.addEventListener('click', () => { if (!isRemote(state.turnIndex)) passAction(); });

// Mediador humano: o veredito vale para o bônus, para a Ficha Azul pendente ou para o palpite da vez
function judgeContext() {
  if (state.bonus && !state.bonus.finished) return { can: true, kind: 'bonus', who: state.players[state.bonus.playerIdx] };
  if (state.blueReq != null) return { can: true, kind: 'blue', who: state.players[state.blueReq] };
  return { can: !state.roundEnded && !state.reveal && state.revealedClues.size > 0, kind: 'turn', who: state.players[state.turnIndex] };
}

function applyVerdict(hit) {
  if (state.mode !== 'human') return;
  const ctx = judgeContext();
  if (!ctx.can) return;
  if (ctx.kind === 'bonus') { finishBonus(hit); return; }
  if (ctx.kind === 'blue') {
    const pid = state.blueReq;
    state.blueReq = null;
    consumeBlueChip(pid);
    if (hit) { handleWinRound(pid); return; }
    showToast(`${state.players[pid].name} errou o palpite da Ficha Azul.`, 'err');
    passTurnAfterBlue(`${state.players[pid].name} usou a Ficha Azul e errou. A ficha voltou para a mesa.`);
    return;
  }
  if (hit) handleWinRound(state.turnIndex);
  else {
    const who = state.players[state.turnIndex].name;
    showToast(`${who} errou!`, 'err');
    passTurnToNext(`${who} errou.`, 'err');
  }
}

function skipCard() {
  if (state.roundEnded) return;
  const card = currentCard();
  state.roundEnded = true;
  state.blueReq = null;
  clearTurnTimer();
  setBanner(`Carta pulada. A resposta era "${card.answer}".`, 'warn');
  renderAll();
  showReveal({ tone: 'warn', kicker: 'Carta pulada. A palavra era', word: card.answer, detail: `Categoria: ${card.category}.`, then: nextRound });
}

elBtnToggleSecret.addEventListener('click', () => {
  state.secretVisible = !state.secretVisible;
  elSecretBox.hidden = !state.secretVisible;
  elBtnToggleSecret.textContent = state.secretVisible ? 'Esconder a resposta' : 'Espiar a resposta';
  elBtnToggleSecret.setAttribute('aria-expanded', String(state.secretVisible));
});
elBtnMedCorrect.addEventListener('click', () => applyVerdict(true));
elBtnMedWrong.addEventListener('click', () => applyVerdict(false));
document.getElementById('btn-skip-card').addEventListener('click', skipCard);

// Ficha Azul
function openBlueDialog() {
  if (state.roundEnded || state.bonus || state.blueReq != null || state.reveal) return;
  const candidates = state.players.filter(
    (p) => p.blueChips > 0 && !isRemote(p.id) && !(state.mode === 'human' && p.id === state.mediatorIndex)
  );
  if (!candidates.length) {
    setBanner('Nenhum jogador deste aparelho tem Ficha Azul. Quem joga no celular usa a ficha pelo próprio celular.', 'warn');
    renderAll();
    return;
  }
  const sel = document.getElementById('blue-player-select');
  sel.innerHTML = '';
  candidates.forEach((p) => {
    const opt = document.createElement('option');
    opt.value = String(p.id);
    opt.textContent = `${p.name} (${p.blueChips} ficha)`;
    sel.appendChild(opt);
  });
  const isAuto = state.mode === 'auto';
  document.getElementById('blue-guess-wrap').hidden = !isAuto;
  document.getElementById('blue-auto-actions').hidden = !isAuto;
  document.getElementById('blue-human-actions').hidden = isAuto;
  document.getElementById('blue-guess-input').value = '';
  document.getElementById('dialog-blue').showModal();
}
elBtnBlueChip.addEventListener('click', openBlueDialog);
elBtnBlueChipHuman.addEventListener('click', openBlueDialog);

function consumeBlueChip(playerId) {
  const p = state.players[playerId];
  if (p.blueChips > 0) {
    p.blueChips -= 1;
    state.bluePool = Math.min(5, state.bluePool + 1);
  }
}

// Ficha Azul errada: quem estava na vez não joga de novo, a vez segue para o próximo
function passTurnAfterBlue(msg) {
  const who = state.players[state.turnIndex];
  passTurnToNext(`${msg} ${who.name} perdeu a vez.`, 'err');
}

function blueGuessAuto(pid, raw) {
  const p = state.players[pid];
  if (!p || p.blueChips < 1 || state.roundEnded || state.bonus || state.blueReq != null || state.reveal || state.mode !== 'auto') return false;
  if (!normalizeText(raw)) return false;
  consumeBlueChip(pid);
  if (isCorrect(currentCard(), raw)) handleWinRound(pid, raw);
  else {
    showToast(`${p.name} errou com a Ficha Azul: "${String(raw).trim().slice(0, 40)}"`, 'err');
    passTurnAfterBlue(`${p.name} gastou a Ficha Azul e errou ("${String(raw).trim().slice(0, 40)}").`);
  }
  return true;
}

function requestBlue(pid) {
  const p = state.players[pid];
  if (!p || p.blueChips < 1 || state.roundEnded || state.bonus || state.blueReq != null || state.reveal || state.mode !== 'human') return false;
  if (pid === state.mediatorIndex) return false;
  state.blueReq = pid;
  setBanner(`${p.name} usou a Ficha Azul e vai palpitar. O mediador julga.`, 'warn');
  renderAll();
  return true;
}

document.getElementById('btn-confirm-blue-auto').addEventListener('click', () => {
  const pid = Number(document.getElementById('blue-player-select').value);
  const raw = document.getElementById('blue-guess-input').value;
  if (!normalizeText(raw)) return;
  document.getElementById('dialog-blue').close();
  blueGuessAuto(pid, raw);
});
document.getElementById('btn-blue-human-use').addEventListener('click', () => {
  const pid = Number(document.getElementById('blue-player-select').value);
  document.getElementById('dialog-blue').close();
  requestBlue(pid);
});

// Bonus Card (?)
function openBonusDialog(playerIdx) {
  state.deckIndex += 1;
  const bonusCard = currentCard();
  state.bonus = { playerIdx, card: bonusCard, clues: shuffle(bonusCard.clues), cluesDrawn: [], finished: false };
  const p = state.players[playerIdx];
  document.getElementById('bonus-intro').textContent =
    `${p.name} parou em uma casa ?! Peça até 5 dicas e dê apenas 1 palpite único.`;
  document.getElementById('bonus-cat').textContent = bonusCard.category;
  document.getElementById('bonus-input').value = '';
  document.getElementById('bonus-secret-line').hidden = true;
  document.getElementById('bonus-secret-line').textContent = '';
  drawNextBonusClue();
  document.getElementById('dialog-bonus').showModal();
}

function drawNextBonusClue() {
  if (!state.bonus || state.bonus.finished) return;
  if (state.bonus.cluesDrawn.length >= 5) return;
  const idx = state.bonus.cluesDrawn.length;
  const text = state.bonus.clues[idx] || 'Dica extra';
  state.bonus.cluesDrawn.push(text);
  if (normalizeText(text).includes('perca')) {
    state.bonus.finished = true;
    const answer = state.bonus.card.answer;
    setBanner('Perca a vez na cartela-bônus! Bônus cancelado.', 'err');
    renderBonusDialog();
    setTimeout(() => {
      document.getElementById('dialog-bonus').close();
      state.bonus = null;
      showReveal({ tone: 'err', kicker: 'Bônus cancelado. A palavra era', word: answer, detail: 'Saiu "Perca a vez" na cartela-bônus.', then: nextRound });
    }, 1300);
    return;
  }
  renderBonusDialog();
}

function renderBonusDialog() {
  if (!state.bonus) return;
  const count = state.bonus.cluesDrawn.length;
  const isAuto = state.mode === 'auto';
  const playerLocal = !isRemote(state.bonus.playerIdx);
  const medLocal = !mediatorRemote();
  document.getElementById('bonus-used').textContent = `${count} / 5`;
  document.getElementById('bonus-prize').textContent = String(BONUS_REWARDS[count - 1] || 2);
  const canDraw = playerLocal || (!isAuto && medLocal);
  const drawBtn = document.getElementById('btn-bonus-draw');
  drawBtn.hidden = !canDraw;
  drawBtn.disabled = count >= 5 || state.bonus.finished;
  document.getElementById('bonus-auto-guess').hidden = !isAuto || !playerLocal;
  document.getElementById('bonus-human-actions').hidden = isAuto || !medLocal;
  const wait = document.getElementById('bonus-remote');
  const who = state.players[state.bonus.playerIdx].name;
  wait.hidden = (isAuto ? playerLocal : medLocal) || state.bonus.finished;
  wait.textContent = isAuto ? `${who} responde no celular.` : 'O mediador julga no celular dele.';
  const box = document.getElementById('bonus-clues');
  box.innerHTML = '';
  state.bonus.cluesDrawn.forEach((txt, i) => {
    const item = document.createElement('div');
    item.className = 'clue-item' + (i === count - 1 ? ' clue-item--latest' : '');
    const badge = document.createElement('span');
    badge.className = 'clue-badge';
    badge.textContent = String(i + 1);
    const t = document.createElement('span');
    t.textContent = txt;
    item.append(badge, t);
    box.appendChild(item);
  });
  if (typeof pushViews === 'function') pushViews();
}
document.getElementById('btn-bonus-draw').addEventListener('click', drawNextBonusClue);

function finishBonus(hit) {
  if (!state.bonus) return;
  const { playerIdx, cluesDrawn, card } = state.bonus;
  const p = state.players[playerIdx];
  const reward = BONUS_REWARDS[cluesDrawn.length - 1] || 2;
  document.getElementById('dialog-bonus').close();
  state.bonus = null;
  if (hit) {
    const res = advancePlayerPosition(playerIdx, reward, false);
    setBanner(`${p.name} acertou o bônus "${card.answer}" e avançou +${reward} casas!`, 'ok');
    renderAll();
    if (res === 'victory') return;
    showReveal({ tone: 'ok', kicker: `${p.name} acertou o bônus!`, word: card.answer, detail: `Avança mais ${reward} casas.`, then: nextRound });
  } else {
    setBanner(`${p.name} errou a cartela-bônus ("${card.answer}").`, 'err');
    renderAll();
    showReveal({ tone: 'err', kicker: `${p.name} errou o bônus. A palavra era`, word: card.answer, detail: '', then: nextRound });
  }
}

function bonusGuessAuto(raw) {
  if (!state.bonus || state.bonus.finished || state.mode !== 'auto' || !normalizeText(raw)) return false;
  finishBonus(isCorrect(state.bonus.card, raw));
  return true;
}
document.getElementById('btn-bonus-submit').addEventListener('click', () => {
  bonusGuessAuto(document.getElementById('bonus-input').value);
});
document.getElementById('btn-bonus-peek').addEventListener('click', () => {
  const el = document.getElementById('bonus-secret-line');
  el.hidden = !el.hidden;
  el.textContent = el.hidden || !state.bonus ? '' : `Resposta: ${state.bonus.card.answer}`;
});
document.getElementById('btn-bonus-hit').addEventListener('click', () => finishBonus(true));
document.getElementById('btn-bonus-miss').addEventListener('click', () => finishBonus(false));

// Victory
function showVictory(winner) {
  state.winner = { name: winner.name, pos: winner.pos, round: state.roundNumber };
  clearSavedGameState();
  document.getElementById('victory-winner').textContent = `${winner.name} venceu!`;
  clearTurnTimer();
  const card = state.deck.length ? currentCard() : null;
  document.getElementById('victory-summary').textContent =
    `Chegou à casa ${winner.pos} em ${state.roundNumber} rodadas.` + (card ? ` Última palavra: ${card.answer}.` : '');
  document.getElementById('dialog-victory').showModal();
  if (typeof pushViews === 'function') pushViews();
}

document.getElementById('btn-play-again').addEventListener('click', () => {
  document.getElementById('dialog-victory').close();
  elBtnNewGame.click();
});

// Renderers
function createBoard(canvas, autoSpin) {
  return new window.Board3D(canvas, {
    bonus: BONUS_CELLS,
    blue: BLUE_CELLS,
    total: TOTAL_CELLS,
    autoSpin,
    onFollowChange: (on) => {
      const b = document.getElementById('cam-follow');
      if (b) b.setAttribute('aria-pressed', String(on));
    },
    onViewChange: (name) => {
      document.querySelectorAll('[data-view]').forEach((btn) =>
        btn.setAttribute('aria-pressed', String(btn.dataset.view === name))
      );
    }
  });
}

let boardControlsWired = false;
function wireBoardControls() {
  if (boardControlsWired) return;
  boardControlsWired = true;
  document.querySelectorAll('[data-view]').forEach((btn) => {
    btn.addEventListener('click', () => board && board.setView(btn.dataset.view));
  });
  document.getElementById('cam-left').addEventListener('click', () => board && board.rotate(-45));
  document.getElementById('cam-right').addEventListener('click', () => board && board.rotate(45));
  document.getElementById('cam-in').addEventListener('click', () => board && board.zoomBy(1.3));
  document.getElementById('cam-out').addEventListener('click', () => board && board.zoomBy(1 / 1.3));
  document.getElementById('cam-fit').addEventListener('click', () => board && board.fit(false));
  document.getElementById('cam-follow').addEventListener('click', () => board && board.setFollow(true));
}

// Prévia girando na tela de configuração, com os peões na casa 0
function syncPreview() {
  if (!elPreviewCanvas || !elGame.hidden) return;
  if (!preview) preview = createBoard(elPreviewCanvas, true);
  const list = [];
  for (let i = 0; i < state.playerCount; i++) list.push({ id: i, name: `Jogador ${i + 1}`, pos: 0, colorIdx: i });
  preview.setPlayers(list, 0);
}

function renderBoard() {
  if (!board) return;
  const activePlayer = state.players[state.turnIndex];
  board.setPlayers(
    state.players.map((p) => ({ id: p.id, name: p.name, pos: p.pos, colorIdx: p.colorIdx })),
    activePlayer ? activePlayer.id : null
  );
}

function renderScoreboard() {
  elScoreboard.innerHTML = '';
  state.players.forEach((p, idx) => {
    const pill = document.createElement('div');
    pill.className = 'score-pill';
    if (idx === state.turnIndex && !state.roundEnded) pill.classList.add('score-pill--turn');
    if (state.eliminated.has(idx)) pill.classList.add('score-pill--eliminated');

    const meta = document.createElement('div');
    meta.className = 'score-meta';

    const dot = document.createElement('span');
    dot.className = 'pawn-dot';
    styleDot(dot, p.colorIdx);

    const name = document.createElement('span');
    name.className = 'score-name';
    const roleTag = state.mode === 'human' && idx === state.mediatorIndex ? ' (Med.)' : '';
    name.textContent = `${p.name}${roleTag}`;

    meta.append(dot, name);

    const right = document.createElement('div');
    right.className = 'score-right';

    const blues = document.createElement('span');
    blues.className = 'blue-badges';
    for (let b = 0; b < p.blueChips; b++) {
      const bd = document.createElement('span');
      bd.className = 'blue-dot';
      bd.title = 'Ficha Azul';
      blues.appendChild(bd);
    }

    const pos = document.createElement('span');
    pos.className = 'score-pos';
    pos.textContent = String(p.pos);

    right.append(blues, pos);
    pill.append(meta, right);
    elScoreboard.appendChild(pill);
  });
}

function renderRoundPanel() {
  const card = currentCard();
  elRoundHeading.textContent = `Rodada ${state.roundNumber}`;
  elDeckCounter.textContent = `${card.community ? 'Carta da comunidade' : 'Carta'} ${(state.deckIndex % state.deck.length) + 1} de ${state.deck.length}`;

  const activePlayer = state.players[state.turnIndex];
  if (board) board.setCategory(card.category);
  elTopbarStatus.textContent = activePlayer
    ? `Rodada ${state.roundNumber}, vez de ${activePlayer.name}`
    : 'Partida em andamento';

  // Category Yellow Chip
  elCatStrip.innerHTML = '';
  CATEGORIES.forEach((cat) => {
    const slot = document.createElement('div');
    slot.className = 'cat-slot' + (cat === card.category ? ' cat-slot--active' : '');
    slot.textContent = cat;
    elCatStrip.appendChild(slot);
  });

  // Telemetry
  const used = state.revealedClues.size;
  elStatUsed.textContent = String(used);
  elStatReward.textContent = String(Math.max(1, 20 - used));
  elStatBlue.textContent = String(state.bluePool);

  // Mediator panel
  const isHuman = state.mode === 'human';
  const medRemote = mediatorRemote();
  const remoteTurn = isRemote(state.turnIndex);
  const ctx = judgeContext();
  elMediatorPanel.hidden = !isHuman || medRemote;
  elGuessForm.hidden = isHuman;
  elHumanExtra.hidden = !isHuman;
  elGuessRow.hidden = remoteTurn;
  elBtnPassTurn.hidden = remoteTurn;
  const notes = [];
  if (remoteTurn && !state.roundEnded && activePlayer) notes.push(`${activePlayer.name} joga no celular.`);
  if (medRemote) notes.push(`${state.players[state.mediatorIndex].name} vê a resposta e julga no celular.`);
  elRemoteWait.hidden = !notes.length;
  elRemoteWait.textContent = notes.join(' ');
  if (isHuman && !medRemote) {
    elMediatorLabel.textContent = `Mediador: ${state.players[state.mediatorIndex].name}`;
    elSecretAnswer.textContent = card.answer;
    const who = ctx.who ? ctx.who.name : 'o jogador';
    elJudgeQ.textContent = ctx.kind === 'blue' ? `Ficha Azul de ${who}` : ctx.kind === 'bonus' ? `Bônus de ${who}` : `Palpite de ${who}`;
    elJudgeHint.textContent = state.roundEnded
      ? 'Rodada encerrada.'
      : ctx.can
        ? `Confira com a resposta secreta e marque: ${who} acertou ou errou?`
        : 'Abra pelo menos uma dica antes de julgar um palpite.';
    elBtnMedCorrect.disabled = !ctx.can;
    elBtnMedWrong.disabled = !ctx.can;
  } else if (!isHuman && activePlayer) {
    elGuessLabel.textContent = `Palpite de ${activePlayer.name}`;
  }

  // 1-20 Grid
  elClueGrid.innerHTML = '';
  for (let n = 1; n <= 20; n++) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'clue-num';
    btn.textContent = String(n);

    const revealed = state.revealedClues.get(n);
    if (revealed) {
      btn.classList.add(revealed.special ? 'clue-num--special' : 'clue-num--used');
      btn.disabled = true;
      btn.setAttribute('aria-label', `Dica ${n} já usada`);
    } else {
      btn.disabled = state.roundEnded || remoteTurn || state.blueReq != null || !!state.reveal || (state.mode === 'auto' && state.hasPickedClueThisTurn);
      btn.addEventListener('click', () => onCluePick(n));
    }

    elClueGrid.appendChild(btn);
  }

  // Dica escolhida em destaque
  if (state.lastClue && !state.roundEnded) {
    const key = String(state.lastClue.num) + '|' + state.roundNumber;
    elSpotlight.hidden = false;
    elSpotlight.classList.toggle('spotlight--special', state.lastClue.special);
    elSpotNum.textContent = `Dica ${state.lastClue.num}`;
    elSpotText.textContent = state.lastClue.text;
    if (elSpotlight.dataset.key !== key) {
      elSpotlight.dataset.key = key;
      elSpotlight.classList.remove('spotlight--pop'); void elSpotlight.offsetWidth; elSpotlight.classList.add('spotlight--pop');
    }
  } else {
    elSpotlight.hidden = true;
    elSpotlight.dataset.key = '';
  }
  updateTimerUI();

  // Revealed clues feed (newest first)
  elClueFeed.innerHTML = '';
  const entries = [...state.revealedClues.entries()].reverse();
  entries.forEach(([num, info], idx) => {
    const row = document.createElement('div');
    row.className = 'clue-item' + (idx === 0 ? ' clue-item--latest' : '');
    const badge = document.createElement('span');
    badge.className = 'clue-badge';
    badge.textContent = String(num);
    const txt = document.createElement('span');
    txt.textContent = info.text;
    row.append(badge, txt);
    elClueFeed.appendChild(row);
  });
}

function renderMobileTabs() {
  const isMobile = window.matchMedia('(max-width: 60rem)').matches;
  if (!isMobile || elGame.hidden) {
    elPanelBoard.classList.remove('tab-hidden-mobile');
    elPanelRound.classList.remove('tab-hidden-mobile');
    return;
  }
  elPanelRound.classList.toggle('tab-hidden-mobile', state.mobileTab !== 'round');
  elPanelBoard.classList.toggle('tab-hidden-mobile', state.mobileTab !== 'board');
}

function renderAll() {
  renderBoard();
  renderScoreboard();
  renderRoundPanel();
  renderMobileTabs();
  saveGameState();
  if (typeof pushViews === 'function') pushViews();
}

// Mobile tab switching
document.querySelectorAll('.mobile-tab').forEach((tab) => {
  tab.addEventListener('click', () => {
    const target = tab.dataset.tab;
    if (target === 'rules') {
      document.getElementById('dialog-rules').showModal();
      return;
    }
    state.mobileTab = target;
    document.querySelectorAll('.mobile-tab').forEach((t) =>
      t.setAttribute('aria-selected', String(t === tab))
    );
    renderMobileTabs();
  });
});

window.addEventListener('resize', renderMobileTabs);

// Dialogs: Rules & Community Cards
document.getElementById('btn-rules').addEventListener('click', () => {
  document.getElementById('dialog-rules').showModal();
});

document.getElementById('btn-community').addEventListener('click', () => {
  renderCommunityList();
  document.getElementById('dialog-community').showModal();
});

document.querySelectorAll('[data-close-dialog]').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.getElementById(btn.dataset.closeDialog).close();
  });
});

function renderCommunityList() {
  const list = document.getElementById('comm-list');
  const cards = loadCommunityCards();
  if (!cards.length) {
    list.innerHTML = '<p class="brand-sub">Nenhuma carta personalizada salva ainda.</p>';
    return;
  }
  list.innerHTML = `<strong>${cards.length} carta(s) salva(s):</strong>`;
  cards.forEach((c) => {
    const p = document.createElement('p');
    p.className = 'brand-sub mt-sm';
    p.textContent = `• [${c.category}] ${c.answer} (${c.clues.length} dicas)`;
    list.appendChild(p);
  });
}

document.getElementById('community-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const category = document.getElementById('comm-cat').value;
  const answer = document.getElementById('comm-answer').value.trim();
  const rawLines = document
    .getElementById('comm-clues')
    .value.split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  if (!answer || !rawLines.length) return;
  const clues = [];
  for (let i = 0; i < 20; i++) {
    clues.push(rawLines[i % rawLines.length]);
  }

  const cards = loadCommunityCards();
  cards.push({
    id: `comm-${Date.now()}`,
    category,
    answer,
    aliases: [answer],
    community: true,
    clues
  });
  saveCommunityCards(cards);
  document.getElementById('community-form').reset();
  renderCommunityList();
});

// ---------- salvar e retomar partida (Web + APK) ----------
function saveSetupPrefs() {
  try {
    const names = [...elSetupPlayers.querySelectorAll('input')].map((inp) => inp.value.trim());
    storageSet(SETUP_KEY, JSON.stringify({
      mode: state.mode,
      playerCount: state.playerCount,
      names
    }));
  } catch {
    // Ignore
  }
}

function loadSetupPrefs() {
  try {
    const raw = storageGetSync(SETUP_KEY);
    if (!raw) return;
    const data = JSON.parse(raw);
    if (data.mode === 'auto' || data.mode === 'human') {
      state.mode = data.mode;
      document.querySelectorAll('[data-mode]').forEach((b) =>
        b.setAttribute('aria-pressed', String(b.dataset.mode === state.mode))
      );
      document.getElementById('mode-desc').textContent =
        state.mode === 'auto'
          ? 'Todos os jogadores dão palpites na tela; o sistema lê as dicas e valida as respostas.'
          : 'Um jogador por rodada é o Mediador, vê a resposta secreta na cortina e julga os palpites da mesa.';
    }
    if (Number.isInteger(data.playerCount) && data.playerCount >= 2 && data.playerCount <= 6) {
      state.playerCount = data.playerCount;
      document.querySelectorAll('[data-count]').forEach((b) =>
        b.setAttribute('aria-pressed', String(Number(b.dataset.count) === state.playerCount))
      );
    }
    renderSetupPlayers();
    if (Array.isArray(data.names)) {
      const inputs = [...elSetupPlayers.querySelectorAll('input')];
      inputs.forEach((inp, idx) => {
        if (typeof data.names[idx] === 'string' && data.names[idx].trim()) {
          inp.value = data.names[idx];
        }
      });
    }
    syncPreview();
  } catch {
    // Ignore
  }
}

function buildSavedGamePayload() {
  if (elGame.hidden || !state.players.length || state.winner) return null;
  return {
    v: 1,
    mode: state.mode,
    playerCount: state.playerCount,
    players: state.players.map((p) => ({
      id: p.id,
      name: p.name,
      color: p.color,
      colorIdx: p.colorIdx,
      pos: p.pos,
      blueChips: p.blueChips
    })),
    deckKeys: state.deck.map(cardKey),
    deckIndex: state.deckIndex,
    roundNumber: state.roundNumber,
    mediatorIndex: state.mediatorIndex,
    turnIndex: state.turnIndex,
    revealedClues: [...state.revealedClues.entries()],
    eliminated: [...state.eliminated],
    hasPickedClueThisTurn: state.hasPickedClueThisTurn,
    roundClues: state.roundClues,
    lastClue: state.lastClue,
    remainingTurnMs: state.deadline != null ? Math.max(5000, state.deadline - Date.now()) : null,
    bluePool: state.bluePool,
    roundEnded: state.roundEnded,
    blueReq: state.blueReq,
    bonus: state.bonus && !state.bonus.finished ? {
      playerIdx: state.bonus.playerIdx,
      cardKey: cardKey(state.bonus.card),
      clues: state.bonus.clues,
      cluesDrawn: state.bonus.cluesDrawn
    } : null,
    banner: state.banner,
    mobileTab: state.mobileTab,
    savedAt: Date.now()
  };
}

function saveGameState() {
  const payload = buildSavedGamePayload();
  if (!payload) return;
  storageSet(GAME_STATE_KEY, JSON.stringify(payload));
}

function clearSavedGameState() {
  storageRemove(GAME_STATE_KEY);
}

function restoreGameState(raw) {
  try {
    const data = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (!data || data.v !== 1 || !Array.isArray(data.players) || !data.players.length) return false;

    const allCards = [...BASE_DECK, ...loadCommunityCards()];
    const byKey = new Map(allCards.map((c) => [cardKey(c), c]));
    let restoredDeck = Array.isArray(data.deckKeys)
      ? data.deckKeys.map((k) => byKey.get(k)).filter(Boolean)
      : [];
    if (!restoredDeck.length) {
      restoredDeck = buildDeck();
    } else {
      const present = new Set(restoredDeck.map(cardKey));
      for (const c of allCards) {
        if (!present.has(cardKey(c))) restoredDeck.push(c);
      }
    }

    state.mode = data.mode === 'human' ? 'human' : 'auto';
    state.playerCount = data.players.length;
    state.players = data.players.map((p, idx) => ({
      id: typeof p.id === 'number' ? p.id : idx,
      name: String(p.name || `Jogador ${idx + 1}`),
      color: p.color || PAWN_COLORS[idx % PAWN_COLORS.length],
      colorIdx: typeof p.colorIdx === 'number' ? p.colorIdx : idx,
      pos: Number(p.pos) || 0,
      blueChips: Number(p.blueChips) || 0
    }));
    state.deck = restoredDeck;
    state.deckIndex = Math.max(0, Number(data.deckIndex) || 0);
    state.roundNumber = Math.max(1, Number(data.roundNumber) || 1);
    state.mediatorIndex = Math.max(0, Math.min(state.players.length - 1, Number(data.mediatorIndex) || 0));
    state.turnIndex = Math.max(0, Math.min(state.players.length - 1, Number(data.turnIndex) || 0));
    state.revealedClues = new Map(Array.isArray(data.revealedClues) ? data.revealedClues : []);
    state.eliminated = new Set(Array.isArray(data.eliminated) ? data.eliminated : []);
    state.hasPickedClueThisTurn = Boolean(data.hasPickedClueThisTurn);
    state.roundClues = Array.isArray(data.roundClues) && data.roundClues.length
      ? data.roundClues
      : shuffle(currentCard().clues);
    state.lastClue = data.lastClue || null;
    state.bluePool = Math.max(0, Number(data.bluePool) || 0);
    state.secretVisible = false;
    state.roundEnded = Boolean(data.roundEnded);
    state.blueReq = data.blueReq != null ? Number(data.blueReq) : null;
    state.winner = null;
    state.mobileTab = data.mobileTab === 'board' ? 'board' : 'round';
    state.bonus = null;

    if (data.bonus && typeof data.bonus.playerIdx === 'number') {
      const bonusCard = byKey.get(data.bonus.cardKey) || currentCard();
      state.bonus = {
        playerIdx: data.bonus.playerIdx,
        card: bonusCard,
        clues: Array.isArray(data.bonus.clues) ? data.bonus.clues : shuffle(bonusCard.clues),
        cluesDrawn: Array.isArray(data.bonus.cluesDrawn) ? data.bonus.cluesDrawn : [],
        finished: false
      };
    }

    elSetup.hidden = true;
    elGame.hidden = false;
    elBtnNewGame.hidden = false;
    elMobileTabs.hidden = false;
    if (preview) { preview.destroy(); preview = null; }
    if (board) board.destroy();
    board = createBoard(elBoardCanvas, false);
    wireBoardControls();

    elSecretBox.hidden = true;
    elBtnToggleSecret.textContent = 'Espiar a resposta';
    elBtnToggleSecret.setAttribute('aria-expanded', 'false');
    elGuessInput.value = '';

    if (state.roundEnded) {
      nextRound();
      return true;
    }

    if (data.banner && data.banner.m) {
      setBanner(data.banner.m, data.banner.t || 'neutral');
    } else {
      setBanner(`Partida retomada na rodada ${state.roundNumber}. Vez de ${state.players[state.turnIndex].name}.`);
    }

    if (!state.roundEnded && state.hasPickedClueThisTurn && typeof data.remainingTurnMs === 'number') {
      armTurnTimer(Math.max(5000, data.remainingTurnMs));
    } else {
      clearTurnTimer();
    }

    renderAll();

    if (state.bonus) {
      const p = state.players[state.bonus.playerIdx];
      document.getElementById('bonus-intro').textContent =
        `${p.name} parou em uma casa ?! Peça até 5 dicas e dê apenas 1 palpite único.`;
      document.getElementById('bonus-cat').textContent = state.bonus.card.category;
      document.getElementById('bonus-input').value = '';
      document.getElementById('bonus-secret-line').hidden = true;
      document.getElementById('bonus-secret-line').textContent = '';
      renderBonusDialog();
      const bonusDlg = document.getElementById('dialog-bonus');
      if (!bonusDlg.open) bonusDlg.showModal();
    }
    return true;
  } catch {
    return false;
  }
}

async function hydrateFromNativePrefs() {
  const prefs = getNativePrefs();
  if (!prefs) return;
  try {
    for (const key of [COMMUNITY_KEY, SEEN_KEY, SETUP_KEY]) {
      if (!storageGetSync(key)) {
        const res = await prefs.get({ key });
        if (res && res.value) {
          try { localStorage.setItem(key, res.value); } catch { /* ignore */ }
        }
      }
    }
    if (elGame.hidden && !storageGetSync(GAME_STATE_KEY)) {
      const res = await prefs.get({ key: GAME_STATE_KEY });
      if (res && res.value) {
        try { localStorage.setItem(GAME_STATE_KEY, res.value); } catch { /* ignore */ }
        restoreGameState(res.value);
      }
    }
  } catch {
    // Ignore native storage errors
  }
}

// Salvar automaticamente quando o app vai para segundo plano ou fecha (crucial no APK Android)
document.addEventListener('visibilitychange', () => {
  if (document.hidden) saveGameState();
});
window.addEventListener('pagehide', saveGameState);
window.addEventListener('beforeunload', saveGameState);
document.addEventListener('pause', saveGameState);
if (window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.App && window.Capacitor.Plugins.App.addListener) {
  window.Capacitor.Plugins.App.addListener('appStateChange', ({ isActive }) => {
    if (!isActive) saveGameState();
  });
}

// Register PWA Service Worker
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}

// Initial render
renderSetupPlayers();
loadSetupPrefs();
syncPreview();
const savedRaw = storageGetSync(GAME_STATE_KEY);
if (!savedRaw || !restoreGameState(savedRaw)) {
  hydrateFromNativePrefs();
}
