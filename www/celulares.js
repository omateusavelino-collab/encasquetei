/* Mesa com celulares.
   A mesa (aparelho com o tabuleiro) guarda o estado do jogo e manda a cada celular só o que ele pode ver.
   O celular manda pedidos curtos ("abri a dica 7", "palpite: X"); a mesa confere assento, vez e tamanho antes de aceitar.
   Lê as globais de app.js (state, elGame, renderAll, ...) e de rede.js, qr.js e leitor.js. */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var R = window.REDE;
  var PERMITIDOS = { pick: 1, guess: 1, pass: 1, blue: 1, verdict: 1, skip: 1, bonusDraw: 1, bonusGuess: 1 };
  var modoCelular = false;

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  function oklchRgb(txt) {
    var m = /oklch\(\s*([\d.]+)(%?)\s+([\d.]+)\s+([\d.]+)/.exec(txt || '');
    if (!m) return null;
    var L = parseFloat(m[1]) / (m[2] ? 100 : 1), C = parseFloat(m[3]), h = parseFloat(m[4]) * Math.PI / 180;
    var a = C * Math.cos(h), b = C * Math.sin(h);
    var l_ = L + 0.3963377774 * a + 0.2158037573 * b, m_ = L - 0.1055613458 * a - 0.0638541728 * b, s_ = L - 0.0894841775 * a - 1.291485548 * b;
    var l = l_ * l_ * l_, mm = m_ * m_ * m_, ss = s_ * s_ * s_;
    var lin = [4.0767416621 * l - 3.3077115913 * mm + 0.2309699292 * ss, -1.2684380046 * l + 2.6097574011 * mm - 0.3413193965 * ss, -0.0041960863 * l - 0.7034186147 * mm + 1.707614701 * ss];
    var c = lin.map(function (x) { x = Math.min(1, Math.max(0, x)); return Math.round((x <= 0.0031308 ? 12.92 * x : 1.055 * Math.pow(x, 1 / 2.4) - 0.055) * 255); });
    return 'rgb(' + c.join(',') + ')';
  }
  function cssCor(token) {
    return oklchRgb(getComputedStyle(document.documentElement).getPropertyValue(token)) || getComputedStyle(document.body).color;
  }
  function pinta(canvas, dados) {
    return window.QR.desenha(canvas, dados, { escuro: cssCor('--color-qr-ink'), claro: cssCor('--color-qr-paper') });
  }
  function aviso(p, msg, tom) {
    p.hidden = !msg; p.textContent = msg || '';
    p.className = 'status-banner' + (tom ? ' status-banner--' + tom : '');
  }
  function copia(texto, area) {
    if (navigator.clipboard && window.isSecureContext) { navigator.clipboard.writeText(texto).catch(function () { area.select(); }); }
    else { area.focus(); area.select(); }
  }
  // Colar da área de transferência; onde o navegador nega a leitura, o campo fica focado para colar à mão
  async function cola(area, aoColar, painel) {
    try {
      var t = await navigator.clipboard.readText();
      if (!t || !t.trim()) { aviso(painel, 'A área de transferência está vazia. Copie o código antes.', 'warn'); return; }
      area.value = t.trim();
      if (aoColar) aoColar(area.value);
    } catch (e) {
      area.focus();
      aviso(painel, 'Toque e segure dentro do campo e escolha Colar.', 'warn');
    }
  }
  function compartilha(texto, titulo) {
    if (navigator.share) navigator.share({ title: titulo, text: texto }).catch(function () { /* cancelado */ });
  }
  // cola direto no campo: se já parece um código inteiro, segue sem exigir o botão
  function aoColarNoCampo(area, aoColar) {
    area.addEventListener('paste', function () {
      setTimeout(function () { var v = area.value.trim(); if (v.length >= 40) aoColar(v); }, 0);
    });
  }
  function travaPasso2(aberto) {
    $('join-step2').classList.toggle('step-open', aberto);
    $('join-step2').setAttribute('aria-disabled', String(!aberto));
    $('join-step2-body').hidden = !aberto;
    $('join-step2-hint').hidden = aberto;
  }
  // Ponte automática: com internet, o celular devolve o código dele para a mesa por um canal público (ntfy.sh)
  // num tópico aleatório criado a cada pareamento. Assim o jogador só lê UM QR. Sem internet, cai no passo 2 manual.
  var PONTE = 'https://ntfy.sh/';
  function novoTopico() {
    var a = new Uint8Array(12);
    (window.crypto || window.msCrypto).getRandomValues(a);
    return 'esq-' + R.b64u(a);
  }
  function topicoDe(texto) {
    var m = /[#&?]r=([A-Za-z0-9_-]{8,64})/.exec(String(texto || ''));
    return m ? m[1] : null;
  }
  function urlDoCodigo(cod, topico) {
    var extra = topico ? '&r=' + topico : '';
    return /^https?:$/.test(location.protocol) ? location.origin + location.pathname + '#j=' + cod + extra : '#j=' + cod + extra;
  }
  // envia com até 4 tentativas (CORS normal para saber se chegou; no-cors como último recurso)
  async function enviaPonte(topico, cod) {
    try { var r = await fetch(PONTE + topico, { method: 'POST', body: cod, cache: 'no-store' }); if (r.ok) return true; } catch (e) { /* tenta sem CORS */ }
    await fetch(PONTE + topico, { method: 'POST', body: cod, mode: 'no-cors', cache: 'no-store' });
    return true;
  }
  var ouvinte = null, sondagem = 0, vistos = {};
  function fechaPonte() {
    if (ouvinte) { try { ouvinte.close(); } catch (e) { /* já fechado */ } ouvinte = null; }
    clearInterval(sondagem); sondagem = 0;
  }
  // escuta por dois caminhos ao mesmo tempo: SSE (rápido) e consulta a cada 2 s (funciona mesmo se o SSE for bloqueado)
  function ouvePonte(topico, aoChegar, aoFalhar) {
    fechaPonte(); vistos = {};
    if (!navigator.onLine) { aoFalhar(); return; }
    var entregue = false, falhas = 0;
    function recebe(d) {
      if (entregue || !d || d.event !== 'message' || !d.message || vistos[d.id]) return;
      vistos[d.id] = 1; entregue = true; aoChegar(String(d.message));
          }
    if (typeof EventSource !== 'undefined') {
      try {
        var es = new EventSource(PONTE + topico + '/sse?since=10m');
        ouvinte = es;
        es.onmessage = function (e) { try { recebe(JSON.parse(e.data)); } catch (x) { /* ignora */ } };
        es.addEventListener('message', function () { /* coberto por onmessage */ });
      } catch (e) { /* segue com a consulta */ }
    }
    var t0 = Math.floor(Date.now() / 1000) - 60;
    sondagem = setInterval(async function () {
      try {
        var r = await fetch(PONTE + topico + '/json?poll=1&since=' + t0, { cache: 'no-store' });
        if (!r.ok) throw new Error(r.status);
        falhas = 0;
        (await r.text()).split('\n').forEach(function (l) { if (l.trim()) { try { recebe(JSON.parse(l)); } catch (x) { /* linha ruim */ } } });
      } catch (e) {
        if (++falhas === 4 && !ouvinte) aoFalhar();
      }
    }, 2000);
  }

  /* ---------- assentos ---------- */
  function assentos() {
    if (!elGame.hidden && state.players.length) return state.players.map(function (p) { return { id: p.id, nome: p.name, ci: p.colorIdx }; });
    return Array.prototype.map.call(elSetupPlayers.querySelectorAll('input'), function (inp, i) { return { id: i, nome: inp.value.trim() || 'Jogador ' + (i + 1), ci: i }; });
  }

  /* ---------- visão de cada celular ---------- */
  function buildView(seat) {
    if (elGame.hidden || !state.players.length) return { ph: 'lobby', seat: seat, nome: (assentos()[seat] || {}).nome || '' };
    var p = state.players[seat];
    if (!p) return { ph: 'fora' };
    var card = currentCard(), human = state.mode === 'human', isMed = human && seat === state.mediatorIndex;
    var turn = state.players[state.turnIndex], used = state.revealedClues.size;
    var bonus = state.bonus && !state.bonus.finished ? state.bonus : null;
    var grid = [];
    for (var n = 1; n <= 20; n++) { var r = state.revealedClues.get(n); grid.push(r ? (r.special ? 2 : 1) : 0); }
    var v = {
      ph: state.winner ? 'fim' : 'jogo', seat: seat, nome: p.name, ci: p.colorIdx,
      rodada: state.roundNumber, cat: card.category, modo: state.mode,
      vez: state.turnIndex, vezNome: turn ? turn.name : '',
      med: isMed, minhaVez: seat === state.turnIndex && !state.roundEnded && !isMed,
      abriu: state.hasPickedClueThisTurn, fimRod: state.roundEnded,
      usadas: used, premio: Math.max(1, 20 - used), azuisMesa: state.bluePool, minhasAzuis: p.blueChips,
      grade: grid,
      feed: Array.from(state.revealedClues.entries()).reverse().map(function (e) { return [e[0], e[1].text]; }),
      banner: state.banner,
      pl: state.players.map(function (q, i) { return { n: q.name, p: q.pos, c: q.colorIdx, b: q.blueChips, e: state.eliminated.has(i) ? 1 : 0, t: i === state.turnIndex ? 1 : 0, m: human && i === state.mediatorIndex ? 1 : 0 }; }),
        vencedor: state.winner,
        ultima: state.lastClue && !state.roundEnded ? [state.lastClue.num, state.lastClue.text, state.lastClue.special ? 1 : 0] : null,
        tempo: state.deadline != null && !state.roundEnded ? Math.max(0, Math.round((state.deadline - Date.now()) / 1000)) : null,
        revela: state.reveal ? { t: state.reveal.tone, k: state.reveal.kicker, w: state.reveal.word, d: state.reveal.detail } : null
      };
    if (isMed) { var c = judgeContext(); v.segredo = card.answer; v.juiz = { pode: c.can, tipo: c.kind, quem: c.who ? c.who.name : '' }; }
    if (bonus) {
      var cnt = bonus.cluesDrawn.length;
      v.bonus = { quem: state.players[bonus.playerIdx].name, meu: bonus.playerIdx === seat, cat: bonus.card.category, dicas: bonus.cluesDrawn.slice(), premio: BONUS_REWARDS[cnt - 1] || 2, pode: cnt < 5 && !bonus.finished };
      if (isMed) v.bonus.segredo = bonus.card.answer;
    }
    if (state.blueReq != null) v.azul = { quem: state.players[state.blueReq].name, meu: state.blueReq === seat };
    return v;
  }

  var fila = false;
  window.pushViews = function () {
    if (fila || !R) return;
    fila = true;
    setTimeout(function () {
      fila = false;
      Object.keys(R.mesa.salas).forEach(function (k) { var s = +k; if (R.mesa.ligada(s)) R.mesa.envia(s, { k: 'v', v: buildView(s) }); });
    }, 30);
  };

  /* ---------- pedidos que chegam dos celulares ---------- */
  function texto(t) { return typeof t === 'string' ? t.slice(0, 80) : ''; }
  function remoto(seat, m) {
    if (!m || !PERMITIDOS[m.a] || elGame.hidden || !state.players[seat]) return;
    var human = state.mode === 'human', isMed = human && seat === state.mediatorIndex;
      var livre = !state.bonus && state.blueReq == null && !state.roundEnded && !state.reveal;
    switch (m.a) {
      case 'pick':
        if (livre && seat === state.turnIndex && !isMed && Number.isInteger(m.n) && m.n >= 1 && m.n <= 20 && (human || !state.hasPickedClueThisTurn)) onCluePick(m.n);
        break;
      case 'guess':
        if (livre && !human && seat === state.turnIndex && state.hasPickedClueThisTurn) submitGuess(texto(m.t), false);
        break;
      case 'pass':
        if (livre && !human && seat === state.turnIndex) passAction();
        break;
        case 'blue':
          if (isMed || state.reveal) break;
        if (human) requestBlue(seat); else blueGuessAuto(seat, texto(m.t));
        break;
      case 'verdict':
        if (isMed) applyVerdict(m.v === 1 || m.v === true);
        break;
      case 'skip':
        if (isMed) skipCard();
        break;
      case 'bonusDraw':
        if (state.bonus && (state.bonus.playerIdx === seat || isMed)) drawNextBonusClue();
        break;
      case 'bonusGuess':
        if (state.bonus && !human && state.bonus.playerIdx === seat) bonusGuessAuto(texto(m.t));
        break;
    }
  }

  /* ---------- câmera: um controlador para a mesa e outro para o celular ---------- */
  // tipo: 0 = código da mesa (oferta), 1 = código do celular (resposta). Ler o QR do tipo errado não fecha a câmera.
  function leitorDe(o) {
    var cam = null, abrindo = false, rotuloAbrir = o.botao.textContent;
    function rotulo() { o.botao.textContent = cam ? 'Fechar câmera' : rotuloAbrir; o.botao.setAttribute('aria-pressed', String(!!cam)); }
    function fecha() {
      if (cam) { cam.para(); cam = null; }
      o.video.hidden = true; rotulo();
    }
    async function abre(automatico) {
      if (cam || abrindo) return;
      var m = window.LEITOR.motivo();
      if (m) { aviso(o.painel, m, 'warn'); return; }
      abrindo = true; o.video.hidden = false;
      aviso(o.painel, 'Abrindo a câmera…', 'warn');
      var lido = false;
      try {
        var c = await window.LEITOR.camera(o.video, function (t) {
          try { if (!(o.tipo === 0 && R.leRapido(t))) R.leCodigo(t, o.tipo); } catch (e) { aviso(o.painel, e.message + '. Continue apontando para o QR certo.', 'warn'); return false; }
          lido = true; cam = null; o.video.hidden = true; rotulo();
          aviso(o.painel, 'QR lido.', 'ok');
          o.aoLer(t);
          return true;
        });
        if (!lido) { cam = c; aviso(o.painel, o.dica, 'warn'); }
      } catch (e) {
        cam = null; o.video.hidden = true;
        aviso(o.painel, window.LEITOR.erro(e), automatico ? 'warn' : 'err');
      }
      abrindo = false; rotulo();
    }
    o.botao.addEventListener('click', function () { if (cam) { fecha(); aviso(o.painel, ''); } else abre(false); });
    return { abre: abre, fecha: fecha, ativo: function () { return !!cam; } };
  }

  /* ---------- lista de celulares e pareamento (mesa) ---------- */
  var seatEmPareamento = null;
  var ROT = { fora: 'Neste aparelho', pareando: 'Conectando', ligada: 'Celular conectado', caiu: 'Caiu, joga neste aparelho' };

  function renderDevices() {
    var box = $('seat-list'); box.innerHTML = '';
    assentos().forEach(function (a) {
      var est = R.mesa.estado(a.id), row = el('div', 'seat-row');
      var dot = el('span', 'pawn-dot'); styleDot(dot, a.ci);
      var nome = el('span', 'seat-name', a.nome), st = el('span', 'seat-state' + (est === 'ligada' ? ' seat-state--on' : ''), ROT[est] || ROT.fora);
      var bt = el('button', 'btn btn--sm ' + (est === 'ligada' ? 'btn--ghost' : 'btn--yellow'), est === 'ligada' ? 'Desconectar' : est === 'caiu' ? 'Reconectar' : 'Conectar celular');
      bt.type = 'button';
      bt.addEventListener('click', function () { if (est === 'ligada') { R.mesa.solta(a.id); } else abrePar(a); });
      row.append(dot, nome, st, bt); box.appendChild(row);
    });
    $('devices-help').textContent = R.suportada ? '' : 'Este navegador não tem WebRTC, então a conexão entre celulares não está disponível.';
  }
  function abreDevices() { renderDevices(); $('dialog-devices').showModal(); }

  function paraCamera() { leitorMesa.fecha(); }
  var reservaMesa = 0;
  function manualMesa(aberto, abreCam) {
    clearTimeout(reservaMesa);
    $('pair-step2-body').hidden = !aberto;
    $('pair-manual-row').hidden = aberto;
    if (aberto && abreCam) leitorMesa.abre(true);
  }
  $('pair-manual').addEventListener('click', function () { if (assentoAtual) abreParManual(assentoAtual, ''); });

  var assentoAtual = null;
  function urlRapida(t) { return (/^https?:$/.test(location.protocol) ? location.origin + location.pathname : '') + '#p=' + t; }
  function preparaJanela(a) {
    seatEmPareamento = a.id; assentoAtual = a;
    $('pair-title').textContent = 'Conectar o celular de ' + a.nome;
    $('pair-offer').value = ''; $('pair-answer').value = ''; $('pair-offer-state').textContent = 'Preparando o código…';
    aviso($('pair-status'), '');
    $('pair-share').hidden = !navigator.share;
    $('pair-video').hidden = true;
    paraCamera();
    var qr = $('pair-qr'); qr.getContext('2d').clearRect(0, 0, qr.width, qr.height);
    if (!$('dialog-pair').open) $('dialog-pair').showModal();
    return qr;
  }
  function fechaQuandoLigar(id) {
    var s = R.mesa.salas[id]; if (!s) return;
    // espera ligar mesmo depois de tentativas que caíram (o celular tenta até 3 vezes)
    var off = s.aoEstado(function (e) {
      if (e !== 'ligada') return;
      off();
      if (seatEmPareamento !== id) return;
      aviso($('pair-status'), 'Celular conectado.', 'ok'); paraCamera();
      setTimeout(function () { if ($('dialog-pair').open) $('dialog-pair').close(); renderDevices(); if (!$('dialog-devices').open) $('dialog-devices').showModal(); }, 700);
    });
  }

  // Caminho principal: um QR só, pelo relé na internet (funciona em qualquer rede). Sem internet, cai no pareamento manual de dois códigos.
  async function abrePar(a) {
    var qr = preparaJanela(a);
    manualMesa(false);
    if (!R.rapidaDisponivel()) { abreParManual(a, 'Sem internet: use o pareamento manual (dois QRs, mesmo Wi-Fi).'); return; }
    try {
      var t;
      try { t = await R.mesa.pareiaRapido(a.id); }
      catch (e1) { $('pair-offer-state').textContent = 'Tentando de novo o servidor de conexão…'; t = await R.mesa.pareiaRapido(a.id); }
      var alvo = urlRapida(t);
      if (seatEmPareamento !== a.id) return;
      pinta(qr, alvo); $('pair-offer').value = alvo;
      $('pair-offer-state').textContent = 'Pronto. No celular, toque em Entrar como celular e leia este QR (ou abra pela câmera do celular). Conecta sozinho.';
      fechaQuandoLigar(a.id);
    } catch (e) {
      abreParManual(a, e.message + '. Usando o pareamento manual (dois QRs, só funciona em algumas redes Wi-Fi).');
    }
  }
  async function abreParManual(a, msg) {
    var qr = preparaJanela(a);
    manualMesa(true, false);
    if (msg) aviso($('pair-status'), msg, 'warn');
    try {
      var cod = await R.mesa.pareia(a.id), alvo = urlDoCodigo(cod, null);
      if (seatEmPareamento !== a.id) return;
      pinta(qr, alvo); $('pair-offer').value = alvo;
      $('pair-offer-state').textContent = 'Modo manual: o celular lê este QR e depois mostra um QR que você lê no passo 2.';
      leitorMesa.abre(true);
    } catch (e) {
      $('pair-offer-state').textContent = '';
      aviso($('pair-status'), 'Não deu para gerar o código: ' + e.message, 'err');
    }
  }
    var conectando = false;
    async function conecta(texto) {
      var id = seatEmPareamento;
      if (id == null || conectando || R.mesa.estado(id) === 'ligada') return false;
      conectando = true;
      try { return await conectaJa(id, texto); } finally { conectando = false; }
    }
    async function conectaJa(id, texto) {
    try {
      await R.mesa.conclui(id, texto);
      aviso($('pair-status'), 'Código aceito. Conectando…', 'warn');
      var ok = await R.mesa.salas[id].espera(25000);
        if (ok) { aviso($('pair-status'), 'Celular conectado.', 'ok'); paraCamera(); fechaPonte(); setTimeout(function () { $('dialog-pair').close(); renderDevices(); if (!$('dialog-devices').open) $('dialog-devices').showModal(); }, 700); return true; }
      novoQr('O modo manual não conectou com este celular (a rede bloqueia a conexão direta). Gerei um QR novo de conexão pela internet: no celular toque em Voltar, Entrar como celular e leia de novo.');
    } catch (e) { novoQr(e.message + ' Gerei um QR novo: leia de novo no celular.'); }
    return false;
  }
  // tentativa que falhou não serve mais: troca por um QR novo para não travar o pareamento
  function novoQr(msg) {
    var a = assentoAtual;
    if (!a || seatEmPareamento !== a.id || !$('dialog-pair').open) { aviso($('pair-status'), msg, 'err'); return; }
    (R.rapidaDisponivel() ? abrePar(a) : abreParManual(a)).then(function () { aviso($('pair-status'), msg, 'err'); });
  }
  $('pair-connect').addEventListener('click', function () { conecta($('pair-answer').value); });
  $('pair-copy').addEventListener('click', function () { copia($('pair-offer').value, $('pair-offer')); aviso($('pair-status'), 'Código copiado. Cole no celular, no passo 1 de Entrar como celular.', 'ok'); });
  $('pair-share').addEventListener('click', function () { compartilha($('pair-offer').value, 'Código da mesa'); });
  $('pair-paste').addEventListener('click', function () { cola($('pair-answer'), conecta, $('pair-status')); });
  aoColarNoCampo($('pair-answer'), conecta);
  $('pair-close').addEventListener('click', function () { $('dialog-pair').close(); });
    $('dialog-pair').addEventListener('close', function () { paraCamera(); fechaPonte(); clearTimeout(reservaMesa); var id = seatEmPareamento; seatEmPareamento = null; if (id != null && R.mesa.estado(id) === 'pareando') R.mesa.solta(id); renderDevices(); });
  var leitorMesa = leitorDe({ video: $('pair-video'), botao: $('pair-cam'), painel: $('pair-cam-status'), tipo: 1,
    dica: 'Câmera aberta. Aponte para o QR que aparece no celular.', aoLer: conecta });
  $('btn-devices').addEventListener('click', abreDevices);
  $('btn-open-devices').addEventListener('click', abreDevices);

  if (R) {
    R.mesa.aoAcao = remoto;
    R.mesa.aoMudar = function (seat, est) {
      if ($('dialog-devices').open) renderDevices();
      if (est === 'ligada' || est === 'caiu' || est === 'fora') { if (!elGame.hidden) renderAll(); window.pushViews(); }
    };
  }

  /* ---------- tela inicial: um aparelho ou mesa com celulares ---------- */
  document.querySelectorAll('[data-device]').forEach(function (b) {
    b.addEventListener('click', function () {
      document.querySelectorAll('[data-device]').forEach(function (x) { x.setAttribute('aria-pressed', String(x === b)); });
      var multi = b.dataset.device === 'multi';
      $('device-actions').hidden = !multi;
      $('device-desc').textContent = multi
        ? 'Este aparelho fica com o tabuleiro. Cada jogador entra pelo próprio celular; quem não conectar joga aqui.'
        : 'Todo mundo joga neste aparelho.';
    });
  });

  /* ---------- celular de jogador ---------- */
  function entraModoCelular() {
    modoCelular = true;
    if (typeof preview !== 'undefined' && preview) { preview.destroy(); preview = null; }
    elSetup.hidden = true; $('screen-join').hidden = false;
    $('btn-devices').hidden = true; $('btn-community').hidden = true;
    travaPasso2(false);
    elTopbarStatus.textContent = 'Celular de jogador';
    if (!/^#[jp]=/.test(location.hash)) leitorCel.abre(true);
  }
  function saiModoCelular() {
    modoCelular = false; parouDeTentar(); jaLigou = false;
    leitorCel.fecha();
    R.celular.sai();
    $('screen-join').hidden = true; $('screen-remote').hidden = true; elSetup.hidden = false;
    $('btn-devices').hidden = false; $('btn-community').hidden = false;
    elTopbarStatus.textContent = 'Mesa digital pronta para jogar';
    syncPreview();
  }
    var reserva = 0;
    function mostraPasso2(msg) {
      travaPasso2(true);
      aviso($('join-status'), msg, 'warn');
      $('join-step2').scrollIntoView({ block: 'nearest' });
    }
    async function aceita(texto) {
      clearTimeout(reserva);
      if (R.leRapido(texto)) {
        leitorCel.fecha(); travaPasso2(false);
        jaLigou = false; parouDeTentar();
        var passo = function (m) { aviso($('join-status'), m, 'warn'); };
        passo('Conectando à mesa…');
        var erro = null;
        for (var tentativa = 1; tentativa <= 2; tentativa++) {
          try { await R.celular.entraRapido(texto, tentativa > 1, passo); erro = null; break; }
          catch (e) {
            erro = e;
            if (/não está esperando/.test(e.message)) break;
            if (tentativa < 2) passo('Tentando de novo…');
          }
        }
        if (!erro) aviso($('join-status'), 'Conectado! Aguardando a mesa…', 'ok');
        else { aviso($('join-status'), erro.message + ' Depois leia o QR da mesa de novo.', 'err'); leitorCel.abre(true); }
        return;
      }
      aviso($('join-status'), 'Lendo o código da mesa…', 'warn');
      var topico = topicoDe(texto);
      try {
        var cod = await R.celular.entra(texto);
        leitorCel.fecha();
        $('join-share').hidden = !navigator.share;
        pinta($('join-qr'), cod); $('join-answer').value = cod;
        if (!topico) { mostraPasso2('Pronto. Agora leve o código deste celular para a mesa, no passo 2.'); return; }
        travaPasso2(false);
        aviso($('join-status'), 'Conectando à mesa…', 'warn');
        enviaPonte(topico, cod).catch(function () { mostraPasso2('Sem internet para conectar sozinho. Mostre o QR abaixo para a mesa.'); });
        // se em alguns segundos a mesa não mandar nada, libera o caminho manual
        reserva = setTimeout(function () {
          if (modoCelular && !$('screen-join').hidden) mostraPasso2('Ainda tentando conectar sozinho… Se demorar, mostre o QR abaixo para a mesa (passo 2).');
        }, 20000);
      } catch (e) { aviso($('join-status'), e.message, 'err'); }
    }
  $('btn-join-mode').addEventListener('click', entraModoCelular);
  $('join-back').addEventListener('click', saiModoCelular);
  $('join-accept').addEventListener('click', function () { aceita($('join-offer').value); });
  $('join-copy').addEventListener('click', function () { copia($('join-answer').value, $('join-answer')); aviso($('join-status'), 'Código copiado. Cole na mesa, no passo 2 da janela Conectar celular.', 'ok'); });
  $('join-share').addEventListener('click', function () { compartilha($('join-answer').value, 'Código do celular'); });
  $('join-paste').addEventListener('click', function () { cola($('join-offer'), aceita, $('join-status')); });
  aoColarNoCampo($('join-offer'), aceita);
  var leitorCel = leitorDe({ video: $('join-video'), botao: $('join-cam'), painel: $('join-cam-status'), tipo: 0,
    dica: 'Câmera aberta. Aponte para o QR que aparece na tela da mesa.', aoLer: aceita });

  var ultima = null, rodadaVista = null;
  R.celular.aoVisao = function (v) {
    var cartaNova = v.ph === 'jogo' && v.rodada != null && rodadaVista !== null && v.rodada !== rodadaVista && !v.revela;
    if (v.ph === 'lobby') rodadaVista = 0; else if (v.rodada != null) rodadaVista = v.rodada;
    ultima = v;
    if (cartaNova && typeof window.spinCategory === 'function') window.spinCategory(v.cat);
    if (!modoCelular) return;
    $('screen-join').hidden = true; $('screen-remote').hidden = false;
    elTopbarStatus.textContent = v.nome ? 'Celular de ' + v.nome : 'Celular de jogador';
    desenhaControle(v);
  };
  // Se a ligação cair depois de conectada (tela apagou, Wi-Fi oscilou), o celular volta sozinho para o mesmo assento.
  var jaLigou = false, religando = false, religaT = 0;
  function parouDeTentar() { religando = false; clearTimeout(religaT); }
  function telaCaiu(titulo, texto, tentando) {
    $('screen-remote').hidden = false; $('screen-join').hidden = true;
    var root = $('remote-root'); root.innerHTML = '';
    var c = el('div', 'cell'); c.append(el('h2', null, titulo));
    var p = el('p', 'lead', texto); p.setAttribute('aria-live', 'polite'); c.append(p);
    var b = el('button', 'btn ' + (tentando ? 'btn--ghost' : 'btn--primary'), 'Ler o QR da mesa de novo'); b.type = 'button';
    b.addEventListener('click', function () { parouDeTentar(); R.celular.sai(); $('screen-remote').hidden = true; $('screen-join').hidden = false; travaPasso2(false); $('join-offer').value = ''; $('join-answer').value = ''; aviso($('join-status'), ''); leitorCel.abre(true); });
    c.append(b); root.append(c);
    return p;
  }
  function religa(n) {
    if (!modoCelular || !religando) return;
    var p = telaCaiu('Reconectando…', 'A conexão com a mesa caiu. Tentando voltar sozinho (tentativa ' + n + ').', true);
    R.celular.reconecta(function (m) { if (religando) p.textContent = m + ' (tentativa ' + n + ')'; }).then(function () {
      religando = false;
    }, function (e) {
      if (!religando) return;
      if (/não está esperando/.test(e.message) || n >= 30) { religando = false; telaCaiu('Conexão perdida', 'Não deu para voltar sozinho. ' + e.message, false); return; }
      religaT = setTimeout(function () { religa(n + 1); }, 2000);
    });
  }
  R.celular.aoEstado = function (est) {
    if (!modoCelular) return;
    if (est === 'ligada') { jaLigou = true; return; }
    if (est !== 'caiu' || !jaLigou || religando) return;
    var s = R.celular.sala;
    if (s && s.motivoX) { telaCaiu('Desconectado pela mesa', 'A mesa desligou este celular. Para voltar, leia o QR da mesa de novo.', false); return; }
    if (R.celular.ultimo) { religando = true; religa(1); return; }
    telaCaiu('Conexão perdida', 'Este celular saiu da conversa com a mesa. Leia o QR da mesa de novo.', false);
  };

    function envia(a) { R.celular.acao(a); }
    var prazoCel = null, ultimaDica = null, ultimaRevelada = null;
    function fmtCel(sec) { var x = Math.max(0, Math.ceil(sec)); return Math.floor(x / 60) + ':' + ('0' + (x % 60)).slice(-2); }
    function tickCel() {
      var val = $('r-timer-val'); if (!val || prazoCel == null) return;
      var rest = Math.max(0, (prazoCel - Date.now()) / 1000);
      val.textContent = fmtCel(rest);
      var t = $('r-timer'); if (t) t.classList.toggle('turn-timer--low', rest <= 15);
      var bar = $('r-timer-bar'); if (bar) bar.style.transform = 'scaleX(' + Math.min(1, rest / 60) + ')';
    }
    setInterval(tickCel, 250);

  function desenhaControle(v) {
    var root = $('remote-root');
    var foco = document.activeElement, idFoco = foco && foco.id, valFoco = foco && foco.value, aberto = !!document.querySelector('#remote-root details[open]');
    root.innerHTML = '';
    var topo = el('div', 'cell r-head'), dot = el('span', 'pawn-dot'); styleDot(dot, v.ci || 0);
    var nm = el('div'); nm.append(el('div', 'r-name', v.nome || 'Jogador'), el('div', 'brand-sub', v.ph === 'jogo' ? 'Rodada ' + v.rodada + ', categoria ' + v.cat : 'Conectado à mesa'));
    topo.append(dot, nm); root.append(topo);

    if (v.ph === 'lobby') { var c0 = el('div', 'cell'); c0.append(el('h2', null, 'Pronto'), el('p', 'lead', 'Este celular está conectado. Aguarde a mesa começar a partida.')); root.append(c0); return; }
    if (v.ph === 'fora') { var c1 = el('div', 'cell'); c1.append(el('h2', null, 'Fora da partida'), el('p', 'lead', 'A mesa começou com menos jogadores. Este celular não tem assento.')); root.append(c1); return; }
    if (v.ph === 'fim') { var w = el('div', 'victory'); w.append(el('h3', null, v.vencedor.nome + ' venceu!'), el('p', null, 'Chegou à casa ' + v.vencedor.pos + ' em ' + v.vencedor.round + ' rodadas.')); root.append(w); }

      if (v.revela) {
        var rv = el('div', 'r-reveal r-reveal--' + v.revela.t);
        var novo = ultimaRevelada !== v.revela.w;
        var rw = el('div', 'reveal-word' + (novo ? ' reveal-pop' : ''), v.revela.w);
        ultimaRevelada = v.revela.w;
        if (novo) setTimeout(function () { rv.scrollIntoView({ block: 'center', behavior: 'smooth' }); }, 30);
        rv.append(el('p', 'reveal-kicker', v.revela.k), rw);
        if (v.revela.d) rv.append(el('p', 'reveal-detail', v.revela.d));
        root.append(rv);
      } else ultimaRevelada = null;
      if (v.banner && v.banner.m) root.append(el('p', 'status-banner' + (v.banner.t && v.banner.t !== 'neutral' ? ' status-banner--' + v.banner.t : ''), v.banner.m));
      // dica escolhida em destaque, com o tempo para responder
      prazoCel = v.tempo != null ? Date.now() + v.tempo * 1000 : null;
      if (v.ultima && v.ph === 'jogo' && !v.revela) {
        var sp = el('div', 'spotlight' + (v.ultima[2] ? ' spotlight--special' : '') + (ultimaDica !== v.ultima[0] + '|' + v.rodada ? ' spotlight--pop' : ''));
        ultimaDica = v.ultima[0] + '|' + v.rodada;
        var sh = el('div', 'spotlight-head');
        sh.append(el('span', 'spotlight-num', 'Dica ' + v.ultima[0]));
        if (prazoCel != null) {
          var tm = el('div', 'turn-timer'); tm.id = 'r-timer';
          var tv = el('strong', 'turn-timer-val num', fmtCel(v.tempo)); tv.id = 'r-timer-val';
          tm.append(el('span', 'turn-timer-label', 'Tempo'), tv); sh.append(tm);
        }
        sp.append(sh, el('p', 'spotlight-text', v.ultima[1]));
        if (prazoCel != null) { var tt = el('div', 'timer-track'), tf = el('span', 'timer-fill'); tf.id = 'r-timer-bar'; tt.append(tf); sp.append(tt); }
        root.append(sp);
        tickCel();
      }

    // quem joga agora
    var vez = el('div', 'cell r-turn');
    var titulo = v.med ? 'Você é o mediador' : v.minhaVez ? 'Sua vez' : 'Vez de ' + v.vezNome;
    vez.append(el('h2', null, titulo));
    var dica = v.med ? 'Só você vê a resposta. Julgue os palpites.' : v.minhaVez ? (v.modo === 'human' ? 'Abra uma dica e fale o palpite em voz alta.' : (v.abriu ? 'Digite o palpite ou passe a vez.' : 'Escolha um número de 1 a 20.')) : 'Acompanhe as dicas e espere a sua vez.';
    vez.append(el('p', 'brand-sub', dica));
    var mb = el('div', 'math-bar mt-sm');
    [[v.usadas, 'Fichas vermelhas'], [v.premio, 'Casas ao acertar'], [v.minhasAzuis, 'Suas fichas azuis']].forEach(function (x) {
      var cel = el('div', 'math-cell'); cel.append(el('div', 'math-val num', String(x[0])), el('div', 'math-label', x[1])); mb.append(cel);
    });
    vez.append(mb); root.append(vez);

    // mediador: resposta e veredito
    if (v.med) {
      var m = el('div', 'cell r-stack');
      var sec = el('div', 'secret-box'); var tg = el('button', 'btn btn--sm btn--ghost', 'Espiar a resposta'); tg.type = 'button'; tg.setAttribute('aria-expanded', 'false');
      var resp = el('div', 'secret-answer', v.bonus && v.bonus.segredo ? v.bonus.segredo : v.segredo); resp.hidden = true;
      tg.addEventListener('click', function () { resp.hidden = !resp.hidden; tg.textContent = resp.hidden ? 'Espiar a resposta' : 'Esconder a resposta'; tg.setAttribute('aria-expanded', String(!resp.hidden)); });
      sec.append(el('div', 'brand-sub', 'Resposta secreta, só para você'), resp); m.append(tg, sec);
      var j = el('div', 'judge');
      var quem = v.juiz && v.juiz.quem ? v.juiz.quem : 'o jogador';
      j.append(el('p', 'judge-q', v.juiz && v.juiz.tipo === 'blue' ? 'Ficha Azul de ' + quem : v.juiz && v.juiz.tipo === 'bonus' ? 'Bônus de ' + quem : 'Palpite de ' + quem),
        el('p', 'judge-hint', v.juiz && v.juiz.pode ? 'Confira com a resposta e marque.' : 'Espere abrirem uma dica para julgar.'));
      var jr = el('div', 'judge-row');
      var ok = el('button', 'btn btn--ok btn--lg', 'Acertou'), no = el('button', 'btn btn--no btn--lg', 'Errou');
      ok.type = no.type = 'button'; ok.disabled = no.disabled = !(v.juiz && v.juiz.pode);
      ok.addEventListener('click', function () { envia({ a: 'verdict', v: 1 }); }); no.addEventListener('click', function () { envia({ a: 'verdict', v: 0 }); });
      jr.append(ok, no); j.append(jr); m.append(j);
      var sk = el('button', 'btn btn--sm btn--ghost mt-sm', 'Pular carta sem vencedor'); sk.type = 'button'; sk.addEventListener('click', function () { envia({ a: 'skip' }); });
      m.append(sk); root.append(m);
    }

    // bônus
    if (v.bonus) {
      var bc = el('div', 'cell');
      bc.append(el('h2', null, 'Bônus de ' + v.bonus.quem), el('p', 'brand-sub', 'Categoria ' + v.bonus.cat + '. Vale ' + v.bonus.premio + ' casas agora.'));
      v.bonus.dicas.forEach(function (t, i) { var it = el('div', 'clue-item' + (i === v.bonus.dicas.length - 1 ? ' clue-item--latest' : '')); it.append(el('span', 'clue-badge', String(i + 1)), el('span', null, t)); bc.append(it); });
      if ((v.bonus.meu || v.med) && v.bonus.pode) { var bd = el('button', 'btn btn--yellow mt-sm', 'Pedir próxima dica'); bd.type = 'button'; bd.addEventListener('click', function () { envia({ a: 'bonusDraw' }); }); bc.append(bd); }
      if (v.bonus.meu && v.modo === 'auto') {
        var fb = el('form', 'guess-row mt-sm'), inb = el('input', 'input'); inb.id = 'r-bonus'; inb.placeholder = 'Seu palpite único'; inb.autocomplete = 'off'; inb.maxLength = 80;
        var sb = el('button', 'btn btn--primary', 'Responder'); sb.type = 'submit';
        fb.addEventListener('submit', function (e) { e.preventDefault(); if (inb.value.trim()) envia({ a: 'bonusGuess', t: inb.value }); });
        fb.append(inb, sb); bc.append(fb);
      } else if (v.bonus.meu) bc.append(el('p', 'brand-sub mt-sm', 'Diga o palpite em voz alta. O mediador julga.'));
      root.append(bc);
    }

    // grade de dicas e palpite
    if (!v.med && v.ph === 'jogo') {
        var livre = !v.bonus && !v.azul && !v.fimRod && !v.revela;
      var podeAbrir = livre && v.minhaVez && (v.modo === 'human' || !v.abriu);
      var g = el('div', 'clue-grid', null); g.setAttribute('role', 'group'); g.setAttribute('aria-label', 'Números das dicas');
      v.grade.forEach(function (st, i) {
        var b = el('button', 'clue-num' + (st === 1 ? ' clue-num--used' : st === 2 ? ' clue-num--special' : ''), String(i + 1)); b.type = 'button';
        b.disabled = st !== 0 || !podeAbrir;
        if (st === 0) b.addEventListener('click', function () { envia({ a: 'pick', n: i + 1 }); });
        g.append(b);
      });
      var cg = el('div', 'cell'); cg.append(g);
      if (v.minhaVez && v.modo === 'auto' && livre) {
        var f = el('form', 'well'), lb = el('label', 'field-label', 'Seu palpite'); lb.setAttribute('for', 'r-guess');
        var gr = el('div', 'guess-row'), ing = el('input', 'input'); ing.id = 'r-guess'; ing.placeholder = v.abriu ? 'Digite sua resposta' : 'Abra uma dica'; ing.autocomplete = 'off'; ing.maxLength = 80; ing.disabled = !v.abriu;
        var sg = el('button', 'btn btn--primary', 'Arriscar'); sg.type = 'submit'; sg.disabled = !v.abriu;
        f.addEventListener('submit', function (e) { e.preventDefault(); if (ing.value.trim()) { envia({ a: 'guess', t: ing.value }); ing.value = ''; } });
        gr.append(ing, sg); f.append(lb, gr);
        var ps = el('button', 'btn btn--sm btn--ghost mt-sm', 'Passar sem palpitar'); ps.type = 'button'; ps.addEventListener('click', function () { envia({ a: 'pass' }); });
        f.append(ps); cg.append(f);
      }
        if (v.minhasAzuis > 0 && !v.bonus && !v.azul && !v.fimRod && !v.revela) {
          var bc2 = el('div', 'blue-card mt-md');
          var bh = el('h2'); bh.append(el('span', 'chip-icon'), el('span', null, 'Ficha Azul × ' + v.minhasAzuis));
          bc2.append(bh, el('p', 'brand-sub', 'Palpite a qualquer hora, mesmo fora da sua vez.'));
          var chipBtn = function (txt, tipo) { var b = el('button', 'btn btn--blue btn--chip'); b.type = tipo; b.append(el('span', 'chip-icon'), el('span', null, txt)); return b; };
          if (v.modo === 'auto') {
            var fa = el('form', 'r-stack'), ia = el('input', 'input'); ia.id = 'r-blue'; ia.placeholder = 'Seu palpite com a Ficha Azul'; ia.autocomplete = 'off'; ia.maxLength = 80;
            var sa = chipBtn('Gastar Ficha Azul', 'submit');
            fa.addEventListener('submit', function (e) { e.preventDefault(); if (ia.value.trim()) { envia({ a: 'blue', t: ia.value }); ia.value = ''; } });
            fa.append(ia, sa); bc2.append(fa);
          } else {
            var ub = chipBtn('Usar a Ficha Azul e palpitar', 'button'); ub.addEventListener('click', function () { envia({ a: 'blue' }); });
            bc2.append(ub, el('p', 'brand-sub', 'Fale o palpite em voz alta. O mediador julga.'));
          }
          cg.append(bc2);
        }
      if (v.azul) cg.append(el('p', 'status-banner status-banner--warn mt-sm', (v.azul.meu ? 'Você usou' : v.azul.quem + ' usou') + ' a Ficha Azul. Aguarde o palpite.'));
      root.append(cg);
    }

    // dicas já reveladas
    if (v.feed && v.feed.length) {
      var fd = el('div', 'cell'); fd.append(el('h2', null, 'Dicas abertas'));
      var lista = el('div', 'clue-feed');
      v.feed.forEach(function (e, i) { var it = el('div', 'clue-item' + (i === 0 ? ' clue-item--latest' : '')); it.append(el('span', 'clue-badge', String(e[0])), el('span', null, e[1])); lista.append(it); });
      fd.append(lista); root.append(fd);
    }

    // posições
    if (v.pl) {
      var pc = el('div', 'cell'); pc.append(el('h2', null, 'Posições'));
      v.pl.forEach(function (q) {
        var lin = el('div', 'pos-row' + (q.e ? ' pos-row--out' : '') + (q.t ? ' pos-row--turn' : ''));
        var d = el('span', 'pawn-dot'); styleDot(d, q.c);
        var barra = el('span', 'pos-bar'), fill = el('span', 'pos-fill'); fill.style.transform = 'scaleX(' + Math.min(1, q.p / 130) + ')'; barra.append(fill);
        lin.append(d, el('span', 'pos-name', q.n + (q.m ? ' (Med.)' : '')), barra, el('span', 'pos-num num', String(q.p)));
        pc.append(lin);
      });
      root.append(pc);
    }

    if (idFoco && $(idFoco)) { var e2 = $(idFoco); if (valFoco && e2.value !== undefined) e2.value = valFoco; e2.focus(); }
      if (aberto) { var d0 = root.querySelector('details'); if (d0) d0.open = true; }
  }

  // link direto: a mesa mostra um QR com #j=código, que a câmera comum do celular abre
  if (/^#[jp]=/.test(location.hash)) {
    entraModoCelular();
    $('join-offer').value = location.hash;
    aceita(location.hash);
  }
})();
