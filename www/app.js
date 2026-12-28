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
const COMMUNITY_KEY = 'escasquetei_community_cards_v1';
const LEGACY_COMMUNITY_KEY = 'perfil8_community_cards_v1';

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

function shuffle(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function loadCommunityCards() {
  try {
    let raw = localStorage.getItem(COMMUNITY_KEY);
    if (!raw) {
      // cartas salvas antes da troca de nome: leva para a chave nova
      raw = localStorage.getItem(LEGACY_COMMUNITY_KEY);
      if (raw) localStorage.setItem(COMMUNITY_KEY, raw);
    }
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function saveCommunityCards(cards) {
  try {
    localStorage.setItem(COMMUNITY_KEY, JSON.stringify(cards));
  } catch {
    // Ignore storage quota errors
  }
}

function buildDeck() {
  const combined = [...BASE_DECK, ...loadCommunityCards()];
  return shuffle(combined);
}

function currentCard() {
  return state.deck[state.deckIndex % state.deck.length];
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
  if (preview) { preview.destroy(); preview = null; }
  if (board) board.destroy();
  board = createBoard(elBoardCanvas, false);
  wireBoardControls();

  startRound();
});

elBtnNewGame.addEventListener('click', () => {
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
  renderAll();
}

function advancePlayerPosition(playerIdx, delta, fromNormalScoring = false) {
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
    openBonusDialog(playerIdx);
    return 'bonus';
  }

  return 'ok';
}

function onCluePick(num) {
  if (state.roundEnded || state.revealedClues.has(num) || state.bonus || state.blueReq != null) return;
  if (state.mode === 'auto' && state.hasPickedClueThisTurn) {
    setBanner(`${state.players[state.turnIndex].name}, dê seu palpite ou passe a vez antes de abrir outra dica.`, 'warn');
    return;
  }

  const card = currentCard();
  const text = card.clues[num - 1] || 'Dica indisponível';
  const special = isSpecialClue(text);

  state.revealedClues.set(num, { text, special });
  const activePlayer = state.players[state.turnIndex];

  if (special) {
    if (special.type === 'skip') {
      setBanner(`${activePlayer.name} tirou "${text}" e perdeu a vez nesta jogada!`, 'warn');
      state.hasPickedClueThisTurn = false;
      passTurnToNext(false);
    } else if (special.type === 'move') {
      const res = advancePlayerPosition(state.turnIndex, special.delta, false);
      setBanner(`${activePlayer.name} tirou "${text}"!`, 'warn');
      if (res === 'victory') return;
      state.hasPickedClueThisTurn = true;
    }
  } else {
    state.hasPickedClueThisTurn = true;
    setBanner(`Dica ${num}: "${text}" — ${activePlayer.name}, dê seu palpite!`);
  }

  renderAll();
}

function passTurnToNext(eliminateCurrent, verdict) {
  if (eliminateCurrent) {
    state.eliminated.add(state.turnIndex);
  }
  state.hasPickedClueThisTurn = false;
  const next = nextEligibleGuesser(state.turnIndex);

  if (next === -1 || state.revealedClues.size >= 20) {
    const card = currentCard();
    state.roundEnded = true;
    setBanner(`${verdict ? verdict + ' ' : ''}Ninguém acertou! A resposta era "${card.answer}". Iniciando próxima carta...`, 'err');
    renderAll();
    setTimeout(() => {
      nextRound();
    }, 2200);
    return;
  }

  state.turnIndex = next;
  if (eliminateCurrent) {
    const next = state.players[state.turnIndex].name;
    setBanner(`${verdict ? verdict + ' ' : ''}Vez de ${next} escolher um número de 1 a 20.`, verdict ? 'err' : 'neutral');
  }
  renderAll();
}

function handleWinRound(winnerIdx) {
  const k = state.revealedClues.size;
  const guesserPoints = Math.max(1, 20 - k);
  const winner = state.players[winnerIdx];
  const card = currentCard();

  state.roundEnded = true;
  let statusMsg = `${winner.name} acertou "${card.answer}" e avançou ${guesserPoints} casas!`;

  if (state.mode === 'human') {
    const mediator = state.players[state.mediatorIndex];
    if (k > 0) {
      const medRes = advancePlayerPosition(state.mediatorIndex, k, false);
      statusMsg += ` ${mediator.name} (mediador) avançou ${k}.`;
      if (medRes === 'victory') return;
    }
  }

  const res = advancePlayerPosition(winnerIdx, guesserPoints, true);
  setBanner(statusMsg, 'ok');
  renderAll();

  if (res === 'ok') {
    setTimeout(() => {
      nextRound();
    }, 2000);
  }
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
  const guess = normalizeText(raw);
  return !!guess && [card.answer, ...(card.aliases || [])].map(normalizeText).includes(guess);
}

// Palpite do jogador da vez (modo automático)
function submitGuess(raw, local) {
  if (state.roundEnded || state.mode !== 'auto' || state.bonus || state.blueReq != null) return;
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
    handleWinRound(state.turnIndex);
  } else {
    elGuessInput.value = '';
    passTurnToNext(true, `${state.players[state.turnIndex].name} errou o palpite e saiu desta rodada.`);
  }
}

function passAction() {
  if (state.roundEnded || state.mode !== 'auto' || state.bonus || state.blueReq != null) return;
  elGuessInput.value = '';
  setBanner(`${state.players[state.turnIndex].name} passou a vez sem palpitar.`);
  passTurnToNext(false);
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
  return { can: !state.roundEnded && state.revealedClues.size > 0, kind: 'turn', who: state.players[state.turnIndex] };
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
    setBanner(`${state.players[pid].name} usou a Ficha Azul e errou. A ficha voltou para a mesa.`, 'warn');
    renderAll();
    return;
  }
  if (hit) handleWinRound(state.turnIndex);
  else passTurnToNext(true, `${state.players[state.turnIndex].name} errou e saiu desta rodada.`);
}

function skipCard() {
  if (state.roundEnded) return;
  const card = currentCard();
  state.roundEnded = true;
  state.blueReq = null;
  setBanner(`Carta pulada. A resposta era "${card.answer}".`, 'warn');
  renderAll();
  setTimeout(() => nextRound(), 1600);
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
  if (state.roundEnded || state.bonus || state.blueReq != null) return;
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

function blueGuessAuto(pid, raw) {
  const p = state.players[pid];
  if (!p || p.blueChips < 1 || state.roundEnded || state.bonus || state.blueReq != null || state.mode !== 'auto') return false;
  if (!normalizeText(raw)) return false;
  consumeBlueChip(pid);
  if (isCorrect(currentCard(), raw)) handleWinRound(pid);
  else {
    setBanner(`${p.name} gastou a Ficha Azul, mas errou! O turno normal continua.`, 'err');
    renderAll();
  }
  return true;
}

function requestBlue(pid) {
  const p = state.players[pid];
  if (!p || p.blueChips < 1 || state.roundEnded || state.bonus || state.blueReq != null || state.mode !== 'human') return false;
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
  state.bonus = { playerIdx, card: bonusCard, cluesDrawn: [], finished: false };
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
  const text = state.bonus.card.clues[idx] || 'Dica extra';
  state.bonus.cluesDrawn.push(text);
  if (normalizeText(text).includes('perca')) {
    state.bonus.finished = true;
    setBanner('Perca a vez na cartela-bônus! Bônus cancelado.', 'err');
    renderBonusDialog();
    setTimeout(() => {
      document.getElementById('dialog-bonus').close();
      state.bonus = null;
      nextRound();
    }, 1500);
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
  } else {
    setBanner(`${p.name} errou a cartela-bônus ("${card.answer}").`, 'err');
    renderAll();
  }
  setTimeout(() => nextRound(), 1600);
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
  document.getElementById('victory-winner').textContent = `${winner.name} venceu!`;
  document.getElementById('victory-summary').textContent =
    `Chegou à casa ${winner.pos} em ${state.roundNumber} rodadas.`;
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
      btn.disabled = state.roundEnded || remoteTurn || state.blueReq != null || (state.mode === 'auto' && state.hasPickedClueThisTurn);
      btn.addEventListener('click', () => onCluePick(n));
    }

    elClueGrid.appendChild(btn);
  }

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

// Register PWA Service Worker
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}

// Initial render
renderSetupPlayers();
syncPreview();
