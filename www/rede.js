/* Conexão entre a mesa e os celulares.
   Caminho principal (um QR só): relé MQTT na internet, que funciona em qualquer rede.
   Caminho manual (sem internet): WebRTC direto com canal de dados, pareado por dois QRs ou texto colado.
   O pareamento troca dois códigos curtos (oferta e resposta) em vez de um SDP inteiro.
   Só candidatos "host" em UDP viajam no código; o resto do SDP é reconstruído de um modelo fixo.
   REDE.Sala     : uma ligação entre dois aparelhos.
   REDE.mesa     : lado da mesa, uma Sala por assento.
   REDE.celular  : lado do celular de jogador, uma Sala só. */
(function () {
  'use strict';
  var TXT = new TextEncoder(), DEC = new TextDecoder();

  /* ---------- código curto ---------- */
  function b64u(u8) {
    var s = ''; for (var i = 0; i < u8.length; i++) s += String.fromCharCode(u8[i]);
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function unb64u(t) {
    t = String(t).replace(/-/g, '+').replace(/_/g, '/'); while (t.length % 4) t += '=';
    var s = atob(t), u = new Uint8Array(s.length); for (var i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u;
  }
  function hex2(u8) { return Array.prototype.map.call(u8, function (b) { return ('0' + b.toString(16)).slice(-2).toUpperCase(); }).join(':'); }

  function sinalCodifica(tipo, sdp) {
    var uf = (/a=ice-ufrag:(\S+)/.exec(sdp) || [])[1], pw = (/a=ice-pwd:(\S+)/.exec(sdp) || [])[1];
    var fp = (/a=fingerprint:sha-256 (\S+)/i.exec(sdp) || [])[1];
    if (!uf || !pw || !fp) throw new Error('SDP sem credenciais');
    var cand = [], re = /a=candidate:\S+ 1 udp \d+ (\S+) (\d+) typ host/g, m;
    while ((m = re.exec(sdp)) && cand.length < 6) cand.push([m[1], +m[2]]);
    if (!cand.length) throw new Error('Nenhum endereço de rede encontrado');
    var o = [0x10 | tipo], u = TXT.encode(uf), p = TXT.encode(pw);
    o.push(u.length); u.forEach(function (b) { o.push(b); });
    o.push(p.length); p.forEach(function (b) { o.push(b); });
    fp.split(':').forEach(function (h) { o.push(parseInt(h, 16)); });
    o.push(cand.length);
    cand.forEach(function (c) {
      var a = c[0], v4 = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(a), mdns = /^([0-9a-f]{8})-([0-9a-f]{4})-([0-9a-f]{4})-([0-9a-f]{4})-([0-9a-f]{12})\.local$/i.exec(a);
      if (v4) { o.push(0, +v4[1], +v4[2], +v4[3], +v4[4]); }
      else if (mdns) { o.push(1); var h = mdns.slice(1).join(''); for (var i = 0; i < 32; i += 2) o.push(parseInt(h.substr(i, 2), 16)); }
      else { var t = TXT.encode(a); o.push(2, t.length); t.forEach(function (b) { o.push(b); }); }
      o.push((c[1] >> 8) & 255, c[1] & 255);
    });
    return new Uint8Array(o);
  }

  function sinalDecodifica(u8, tipoEsperado) {
    var i = 0, rd = function () { if (i >= u8.length) throw new Error('Código incompleto'); return u8[i++]; };
    var h = rd();
    if ((h & 0xf0) !== 0x10) throw new Error('Isto não é um código do jogo');
    if ((h & 15) !== tipoEsperado) throw new Error(tipoEsperado === 0 ? 'Este é o código de resposta, falta o da mesa' : 'Este é o código da mesa, falta o de resposta');
    var str = function (n) { var s = DEC.decode(u8.slice(i, i + n)); if (i + n > u8.length) throw new Error('Código incompleto'); i += n; return s; };
    var uf = str(rd()), pw = str(rd()), fp = [];
    for (var k = 0; k < 32; k++) fp.push(rd());
    var n = rd(), cand = [];
    for (k = 0; k < n; k++) {
      var t = rd(), a;
      if (t === 0) a = rd() + '.' + rd() + '.' + rd() + '.' + rd();
      else if (t === 1) { var hx = ''; for (var q = 0; q < 16; q++) hx += ('0' + rd().toString(16)).slice(-2); a = [hx.substr(0, 8), hx.substr(8, 4), hx.substr(12, 4), hx.substr(16, 4), hx.substr(20)].join('-') + '.local'; }
      else if (t === 2) a = str(rd());
      else throw new Error('Código inválido');
      cand.push([a, (rd() << 8) | rd()]);
    }
    return { tipo: h & 15, uf: uf, pw: pw, fp: hex2(fp), cand: cand };
  }

  function sinalSdp(s, ativo) {
    var L = ['v=0', 'o=- ' + Math.floor(Math.random() * 9e15 + 1e15) + ' 2 IN IP4 127.0.0.1', 's=-', 't=0 0', 'a=group:BUNDLE 0', 'a=extmap-allow-mixed', 'a=msid-semantic: WMS',
      'm=application 9 UDP/DTLS/SCTP webrtc-datachannel', 'c=IN IP4 0.0.0.0', 'a=ice-ufrag:' + s.uf, 'a=ice-pwd:' + s.pw, 'a=ice-options:trickle',
      'a=fingerprint:sha-256 ' + s.fp, 'a=setup:' + (ativo ? 'active' : 'actpass'), 'a=mid:0', 'a=sctp-port:5000', 'a=max-message-size:262144'];
    s.cand.forEach(function (c, n) { L.push('a=candidate:' + (n + 1) + ' 1 udp ' + (2122260223 - n * 256) + ' ' + c[0] + ' ' + c[1] + ' typ host generation 0'); });
    L.push('a=end-of-candidates');
    return L.join('\r\n') + '\r\n';
  }

  /* Aceita o código cru, a URL com #j=código ou texto com espaços. */
  function limpa(texto) {
    var t = String(texto || '').trim(), m = /[#&?]j=([A-Za-z0-9_-]+)/.exec(t);
    if (m) t = m[1];
    return t.replace(/\s+/g, '');
  }
  function leCodigo(texto, tipo) {
    var c = limpa(texto);
    if (!/^[A-Za-z0-9_-]{40,}$/.test(c)) throw new Error('Código não reconhecido');
    return sinalDecodifica(unb64u(c), tipo);
  }

  /* ---------- uma ligação ---------- */
  function Sala() {
    this.pc = null; this.dc = null; this.estado = 'fora'; this.motivo = '';
    this.ls = []; this.es = []; this.ultimo = 0; this.timer = 0;
  }
  Sala.prototype._muda = function (e, motivo) {
    if (this.estado === e) return;
    this.estado = e; this.motivo = motivo || '';
    var self = this; this.es.slice().forEach(function (f) { f(e, self.motivo); });
  };
  Sala.prototype._novaConexao = function () {
    var self = this;
    this.pc = new RTCPeerConnection({ iceServers: [], bundlePolicy: 'max-bundle' }); this.resposta = null;
    this.pc.onconnectionstatechange = function () {
      var s = self.pc && self.pc.connectionState;
      if (s === 'failed' || s === 'closed') self._muda('caiu', 'conexao');
    };
    this._muda('pareando');
  };
  Sala.prototype._liga = function (dc) {
    var self = this; this.dc = dc;
    dc.onopen = function () {
      self.ultimo = Date.now(); self._muda('ligada');
      clearInterval(self.timer);
      self.timer = setInterval(function () {
        if (self.estado !== 'ligada') return;
        self.envia({ k: 'p' });
        if (Date.now() - self.ultimo > 9000) { self._muda('caiu', 'silencio'); clearInterval(self.timer); }
      }, 2000);
    };
    dc.onclose = function () { clearInterval(self.timer); if (self.estado !== 'fora') self._muda('caiu', 'fechou'); };
    dc.onmessage = function (e) {
      self.ultimo = Date.now();
      if (typeof e.data !== 'string' || e.data.length > 65536) return;
      var o; try { o = JSON.parse(e.data); } catch (x) { return; }
      if (!o || typeof o !== 'object' || o.k === 'p') return;
      self.ls.slice().forEach(function (f) { f(o); });
    };
  };
  Sala.prototype._espera = function () {
    var pc = this.pc;
    return new Promise(function (ok) {
      var primeiro = 0, fim = Date.now() + 8000;
      var t = setInterval(function () {
        var n = ((pc.localDescription && pc.localDescription.sdp) || '').split('typ host').length - 1;
        if (n && !primeiro) primeiro = Date.now();
        if (pc.iceGatheringState === 'complete' || (primeiro && Date.now() - primeiro > 700) || Date.now() > fim) { clearInterval(t); ok(); }
      }, 100);
    });
  };
  /* Mesa: cria a oferta. Devolve os bytes do código. */
  Sala.prototype.criar = async function () {
    this._novaConexao();
    this._liga(this.pc.createDataChannel('jogo', { ordered: true }));
    await this.pc.setLocalDescription(await this.pc.createOffer());
    await this._espera();
    return sinalCodifica(0, this.pc.localDescription.sdp);
  };
  /* Celular: recebe a oferta, devolve os bytes da resposta. */
  Sala.prototype.aceita = async function (texto) {
    var o = leCodigo(texto, 0), self = this;
    this._novaConexao();
    this.pc.ondatachannel = function (e) { self._liga(e.channel); };
    await this.pc.setRemoteDescription({ type: 'offer', sdp: sinalSdp(o, false) });
    await this.pc.setLocalDescription(await this.pc.createAnswer());
    await this._espera();
    return sinalCodifica(1, this.pc.localDescription.sdp);
  };
  /* Mesa: recebe a resposta. O canal abre sozinho. */
  Sala.prototype.conclui = async function (texto) {
    var o = leCodigo(texto, 1), cod = limpa(texto);
    if (!this.pc || this.estado === 'caiu') throw new Error('Esta tentativa expirou. Gere um novo QR na mesa.');
    // a mesma resposta chegando de novo (automático + QR manual) não pode quebrar a conexão
    if (this.pc.signalingState !== 'have-local-offer') {
      if (this.resposta === cod) return;
      throw new Error('Este código é de outra tentativa. Gere um novo QR na mesa e leia de novo no celular.');
    }
    this.resposta = cod;
    await this.pc.setRemoteDescription({ type: 'answer', sdp: sinalSdp(o, true) });
  };
  Sala.prototype.espera = function (ms) {
    var self = this;
    return new Promise(function (ok) {
      if (self.estado === 'ligada') return ok(true);
      var t = setTimeout(function () { off(); ok(false); }, ms || 30000);
      var off = self.aoEstado(function (e) { if (e === 'ligada') { clearTimeout(t); off(); ok(true); } else if (e === 'caiu') { clearTimeout(t); off(); ok(false); } });
    });
  };
  Sala.prototype.envia = function (obj) {
    if (!this.dc || this.dc.readyState !== 'open') return false;
    try { this.dc.send(JSON.stringify(obj)); return true; } catch (x) { return false; }
  };
  Sala.prototype.ouve = function (f) { this.ls.push(f); var s = this; return function () { s.ls = s.ls.filter(function (x) { return x !== f; }); }; };
  Sala.prototype.aoEstado = function (f) { this.es.push(f); var s = this; return function () { s.es = s.es.filter(function (x) { return x !== f; }); }; };
  Sala.prototype.fecha = function () {
    clearInterval(this.timer);
    var e = this.estado; this.estado = 'fora';
    try { if (this.dc) this.dc.close(); } catch (x) { /* já fechado */ }
    try { if (this.pc) this.pc.close(); } catch (x) { /* já fechado */ }
    if (e !== 'fora') { var s = this; this.es.slice().forEach(function (f) { f('fora', ''); }); }
  };

  /* ---------- conexão rápida: um QR só, por relé na internet ---------- */
  // Nada de conexão direta entre aparelhos: mesa e celular falam por um servidor público MQTT sobre WebSocket seguro (wss, mesma
  // porta de sites). Funciona em qualquer rede com internet, inclusive Wi-Fi que isola aparelhos, 4G e roteadores que barram WebRTC.
  // Quatro servidores ao mesmo tempo; vale o primeiro que responder.
  var PONTES = window.ESCASQUETEI_PONTES || [
    'wss://broker.emqx.io:8084/mqtt',
    'wss://broker.hivemq.com:8884/mqtt',
    'wss://mqtt.eclipseprojects.io:443/mqtt',
    'wss://test.mosquitto.org:8081/mqtt'
  ];
  var RAIZ = 'escasquetei/v9/';
  function aleatorio(n) { var a = new Uint8Array(n); crypto.getRandomValues(a); return b64u(a).replace(/[-_]/g, 'x'); }

  /* cliente MQTT 3.1.1 mínimo: CONNECT, SUBSCRIBE, PUBLISH QoS 0, PING */
  function strB(t) { var u = TXT.encode(t); return [u.length >> 8, u.length & 255].concat(Array.prototype.slice.call(u)); }
  function pacote(cab, corpo) {
    var n = corpo.length, v = [];
    do { var d = n % 128; n = Math.floor(n / 128); if (n > 0) d |= 128; v.push(d); } while (n > 0);
    var o = new Uint8Array(1 + v.length + corpo.length); o[0] = cab; o.set(v, 1); o.set(corpo, 1 + v.length); return o;
  }
  function Mqtt(url) { this.url = url; this.ws = null; this.buf = new Uint8Array(0); this.pid = 0; this.subs = {}; this.aoMsg = null; this.aoFim = null; this.vivo = false; this.ping = 0; this.visto = 0; }
  Mqtt.prototype.conecta = function (ms) {
    var self = this;
    return new Promise(function (ok, falha) {
      var feito = false, fim = function (e) { if (feito) return; feito = true; clearTimeout(t); if (e) { self.fecha(); falha(e); } else ok(self); };
      var t = setTimeout(function () { fim(new Error('tempo esgotado')); }, ms || 8000);
      try { self.ws = new WebSocket(self.url, ['mqtt']); } catch (e) { fim(e); return; }
      self.ws.binaryType = 'arraybuffer';
      self.ws.onopen = function () {
        var id = 'esq' + aleatorio(12).slice(0, 16);
        self._manda(pacote(0x10, strB('MQTT').concat([4, 2, 0, 60], strB(id))));
      };
      self._conack = function (rc) { if (rc === 0) { self.vivo = true; self._batida(); fim(); } else fim(new Error('recusado ' + rc)); };
      self.ws.onmessage = function (e) { self._chega(new Uint8Array(e.data)); };
      self.ws.onerror = function () { fim(new Error('falha de rede')); };
      self.ws.onclose = function () { var era = self.vivo; self.vivo = false; clearInterval(self.ping); fim(new Error('fechou')); if (era && self.aoFim) self.aoFim(); };
    });
  };
  Mqtt.prototype._batida = function () {
    var self = this; this.visto = Date.now(); clearInterval(this.ping);
    this.ping = setInterval(function () {
      if (!self.vivo) return;
      if (Date.now() - self.visto > 50000) { self.fecha(); return; }
      self._manda(new Uint8Array([0xC0, 0]));
    }, 20000);
  };
  Mqtt.prototype._manda = function (u8) { try { if (this.ws && this.ws.readyState === 1) { this.ws.send(u8); return true; } } catch (e) { /* caiu */ } return false; };
  Mqtt.prototype._chega = function (u8) {
    this.visto = Date.now();
    var b = new Uint8Array(this.buf.length + u8.length); b.set(this.buf); b.set(u8, this.buf.length); this.buf = b;
    while (this.buf.length >= 2) {
      var mult = 1, n = 0, i = 1, d;
      do { if (i >= this.buf.length) return; d = this.buf[i++]; n += (d & 127) * mult; mult *= 128; } while ((d & 128) && i < 5);
      if (this.buf.length < i + n) return;
      var cab = this.buf[0], c = this.buf.subarray(i, i + n); this.buf = this.buf.slice(i + n);
      var tipo = cab >> 4;
      if (tipo === 2 && this._conack) this._conack(c[1]);
      else if (tipo === 9) { var s = this.subs[(c[0] << 8) | c[1]]; if (s) { delete this.subs[(c[0] << 8) | c[1]]; s(c[2] !== 0x80); } }
      else if (tipo === 3) {
        var tl = (c[0] << 8) | c[1], top = DEC.decode(c.subarray(2, 2 + tl)), q = (cab >> 1) & 3, ini = 2 + tl + (q ? 2 : 0);
        if (q === 1) this._manda(new Uint8Array([0x40, 2, c[2 + tl], c[3 + tl]]));
        if (this.aoMsg) { try { this.aoMsg(top, DEC.decode(c.subarray(ini))); } catch (e) { /* mensagem ruim */ } }
      }
    }
  };
  Mqtt.prototype.assina = function (topico) {
    var self = this, id = (this.pid = this.pid % 65000 + 1);
    return new Promise(function (ok, falha) {
      var t = setTimeout(function () { delete self.subs[id]; falha(new Error('sem resposta')); }, 8000);
      self.subs[id] = function (bom) { clearTimeout(t); if (bom) ok(); else falha(new Error('recusado')); };
      if (!self._manda(pacote(0x82, [id >> 8, id & 255].concat(strB(topico), [0])))) { clearTimeout(t); falha(new Error('fechado')); }
    });
  };
  Mqtt.prototype.publica = function (topico, obj) {
    var corpo = strB(topico).concat(Array.prototype.slice.call(TXT.encode(JSON.stringify(obj))));
    return this._manda(pacote(0x30, corpo));
  };
  Mqtt.prototype.fecha = function () {
    this.aoFim = null; this.vivo = false; clearInterval(this.ping);
    this._manda(new Uint8Array([0xE0, 0]));
    try { if (this.ws) this.ws.close(); } catch (e) { /* ok */ }
  };
  function primeiro(lista) {
    return new Promise(function (ok, falha) {
      var n = lista.length, erros = [];
      if (!n) { falha(new Error('nenhum servidor')); return; }
      lista.forEach(function (p) { p.then(ok, function (e) { erros.push(e); if (erros.length === n) falha(erros[0]); }); });
    });
  }

  // Liga a Sala a um canal genérico (relé). Devolve funções para entregar mensagens e avisar fim.
  Sala.prototype._ligaCanal = function (envia, fecha) {
    var fake = { readyState: 'connecting', send: envia, close: fecha };
    this._liga(fake);
    fake.readyState = 'open'; fake.onopen();
    var self = this;
    return {
      entrega: function (t) { if (self.dc === fake && fake.onmessage) fake.onmessage({ data: t }); },
      fim: function () { if (self.dc !== fake || fake.readyState === 'closed') return; fake.readyState = 'closed'; if (fake.onclose) fake.onclose(); }
    };
  };
  function rapidaDisponivel() { return typeof WebSocket === 'function' && navigator.onLine !== false; }
  /* Lê "#p=IDDAMESA.SENHA" de uma URL ou texto lido do QR. */
  function leRapido(texto) {
    var m = /[#&?]p=([A-Za-z0-9-]{6,80})\.([A-Za-z0-9]{4,40})/.exec(String(texto || ''));
    return m ? { id: m[1], n: m[2] } : null;
  }

  /* ---------- lado da mesa ---------- */
  var mesa = {
    salas: {}, aoAcao: function () {}, aoMudar: function () {},
    ligada: function (seat) { var s = this.salas[seat]; return !!s && s.estado === 'ligada'; },
    estado: function (seat) { var s = this.salas[seat]; return s ? s.estado : 'fora'; },
    pareia: async function (seat) {
      this.solta(seat);
      var s = new Sala(), self = this; this.salas[seat] = s;
      s.ouve(function (m) { if (m.k === 'a') self.aoAcao(seat, m); });
      s.aoEstado(function (e) { self.aoMudar(seat, e); });
      return b64u(await s.criar());
    },
    conclui: async function (seat, texto) { await this.salas[seat].conclui(texto); },
    id: null, pontes: [], pendentes: {}, cids: {}, _abrindo: null,
    _base: function () { return RAIZ + this.id; },
    // abre um relé; se cair ou não abrir, tenta de novo sozinho
    _tentando: {},
    _abreUm: function (url) {
      var self = this;
      var ja = this.pontes.filter(function (x) { return x.url === url && x.vivo; })[0];
      if (ja) return Promise.resolve(ja);
      if (this._tentando[url]) return this._tentando[url];
      var cli = new Mqtt(url), topico = this._base() + '/m';
      cli.aoMsg = function (t, txt) { self._chega(cli, txt); };
      var p = this._tentando[url] = cli.conecta(9000).then(function () { return cli.assina(topico); }).then(function () {
        delete self._tentando[url];
        self.pontes.push(cli);
        cli.aoFim = function () {
          self.pontes = self.pontes.filter(function (x) { return x !== cli; });
          Object.keys(self.salas).forEach(function (k) { var s = self.salas[k]; if (s.ponte && s.ponte.cli === cli) s.ponte.fim(); });
          setTimeout(function () { self._abreUm(url).catch(function () { /* nova tentativa já agendada */ }); }, 3000);
        };
        return cli;
      }, function (e) {
        delete self._tentando[url];
        cli.fecha();
        setTimeout(function () { if (!self.pontes.some(function (x) { return x.url === url; })) self._abreUm(url).catch(function () { /* idem */ }); }, 20000);
        throw e;
      });
      return p;
    },
    // garante os relés; resolve quando o primeiro estiver pronto
    _relés: function () {
      if (!this.id) this.id = aleatorio(9);
      if (this.pontes.some(function (c) { return c.vivo; })) return Promise.resolve();
      if (this._abrindo) return this._abrindo;
      var self = this;
      this._abrindo = primeiro(PONTES.map(function (url) { return self._abreUm(url); }))
        .then(function () { self._abrindo = null; }, function () { self._abrindo = null; throw new Error('Sem acesso aos servidores de conexão. Confira a internet deste aparelho'); });
      return this._abrindo;
    },
    _chega: function (cli, txt) {
      var o; try { o = JSON.parse(txt); } catch (e) { return; }
      if (!o || typeof o.c !== 'string' || !/^[A-Za-z0-9]{6,40}$/.test(o.c)) return;
      var self = this, volta = this._base() + '/c/' + o.c;
      if (o.t === 'oi') {
        var seat = this.pendentes[o.n];
        if (seat == null) seat = this.cids[o.c];
        if (seat == null || !this.salas[seat]) { cli.publica(volta, { t: 'nao' }); return; }
        // novo celular neste assento: esquece os anteriores
        Object.keys(this.cids).forEach(function (k) { if (self.cids[k] === seat && k !== o.c) delete self.cids[k]; });
        this.cids[o.c] = seat;
        cli.publica(volta, { t: 'ok' });
      } else if (o.t === 'go') {
        var st = this.cids[o.c], s = st == null ? null : this.salas[st];
        if (!s) { cli.publica(volta, { t: 'nao' }); return; }
        // mesmo celular confirmando de novo (ou voltando pelo mesmo servidor): só reenvia a tela dele
        if (s.ponte && s.ponte.cid === o.c && s.ponte.cli === cli && s.estado === 'ligada') { this.aoMudar(st, 'ligada'); return; }
        var velha = s.ponte; s.ponte = null; if (velha) velha.fim();
        var canal = s._ligaCanal(function (t) { if (!cli.publica(volta, { t: 'd', d: t })) throw new Error('relé fechado'); },
          function () { cli.publica(volta, { t: 'x' }); });
        canal.cli = cli; canal.cid = o.c; s.ponte = canal;
        Object.keys(this.pendentes).forEach(function (k) { if (self.pendentes[k] === st) delete self.pendentes[k]; });
      } else if (o.t === 'd' && typeof o.d === 'string') {
        var s2 = this.salas[this.cids[o.c]];
        if (s2 && s2.ponte && s2.ponte.cid === o.c && s2.ponte.cli === cli) s2.ponte.entrega(o.d);
      } else if (o.t === 'x') {
        var s3 = this.salas[this.cids[o.c]];
        if (s3 && s3.ponte && s3.ponte.cid === o.c) s3.ponte.fim();
      }
    },
    /* devolve o texto do QR (ID.SENHA) para este assento */
    pareiaRapido: async function (seat) {
      this.solta(seat);
      await this._relés();
      var s = new Sala(), self = this, n = aleatorio(6); this.salas[seat] = s;
      s.ouve(function (m) { if (m.k === 'a') self.aoAcao(seat, m); });
      s.aoEstado(function (e) { self.aoMudar(seat, e); });
      s._muda('pareando');
      Object.keys(this.pendentes).forEach(function (k) { if (self.pendentes[k] === seat) delete self.pendentes[k]; });
      this.pendentes[n] = seat;
      return this.id + '.' + n;
    },
    solta: function (seat) {
      var self = this;
      Object.keys(this.cids).forEach(function (k) { if (self.cids[k] === seat) delete self.cids[k]; });
      Object.keys(this.pendentes).forEach(function (k) { if (self.pendentes[k] === seat) delete self.pendentes[k]; });
      var s = this.salas[seat]; if (s) { s.fecha(); delete this.salas[seat]; this.aoMudar(seat, 'fora'); }
    },
    envia: function (seat, obj) { var s = this.salas[seat]; return !!s && s.envia(obj); }
  };

  /* ---------- lado do celular ---------- */
  var celular = {
    sala: null, aoVisao: function () {}, aoEstado: function () {},
    entra: async function (texto) {
      if (this.sala) this.sala.fecha();
      var s = new Sala(), self = this; this.sala = s;
      s.ouve(function (m) { if (m.k === 'v') self.aoVisao(m.v); });
      s.aoEstado(function (e, motivo) { self.aoEstado(e, motivo); });
      return b64u(await s.aceita(texto));
    },
    pontes: [], ultimo: null,
    _limpa: function () { this.pontes.forEach(function (c) { c.fecha(); }); this.pontes = []; },
    /* Lê o QR da mesa e conecta pelo relé. "denovo" reaproveita a identidade para voltar ao mesmo assento. */
    entraRapido: async function (texto, denovo, aoPasso) {
      var r = leRapido(texto); if (!r) throw new Error('QR da mesa não reconhecido');
      if (this.sala) this.sala.fecha();
      this._limpa();
      var cid = denovo && this.ultimo && this.ultimo.id === r.id ? this.ultimo.cid : aleatorio(10);
      this.ultimo = { texto: texto, id: r.id, cid: cid };
      var s = new Sala(), self = this; this.sala = s;
      s.ouve(function (m) { if (m.k === 'v') self.aoVisao(m.v); });
      s.aoEstado(function (e, motivo) { self.aoEstado(e, motivo); });
      s._muda('pareando');
      var base = RAIZ + r.id, minha = base + '/c/' + cid, mesaT = base + '/m';
      var escolhido = null, recusas = 0, alcancados = 0, falhos = 0, recebeu = false, repete = 0;
      if (aoPasso) aoPasso('Procurando o servidor de conexão…');
      var resultado = new Promise(function (ok, falha) {
        var fimT = setTimeout(function () { acaba(); }, 20000);
        function acaba(bom) {
          clearTimeout(fimT); clearInterval(repete);
          if (bom) { ok(true); return; }
          if (escolhido) return;
          self._limpa(); s._muda('caiu', 'conexao');
          if (recusas) falha(new Error('A mesa não está esperando este QR. Gere um novo na mesa.'));
          else if (!alcancados) falha(new Error('Este celular não alcançou nenhum servidor de conexão (' + falhos + ' de ' + PONTES.length + ' falharam). Confira se a internet do celular está funcionando.'));
          else falha(new Error('A mesa não respondeu. Confira se a janela Conectar celular está aberta na mesa e se ela tem internet.'));
        }
        PONTES.forEach(function (url) {
          var cli = new Mqtt(url);
          cli.aoMsg = function (t, txt) {
            var o; try { o = JSON.parse(txt); } catch (e) { return; }
            if (!o) return;
            if (o.t === 'ok' && !escolhido) {
              escolhido = cli;
              self.pontes.filter(function (x) { return x !== cli; }).forEach(function (x) { x.fecha(); });
              self.pontes = [cli];
              var canal = s._ligaCanal(function (t2) { if (!cli.publica(mesaT, { t: 'd', c: cid, d: t2 })) throw new Error('relé fechado'); },
                function () { cli.publica(mesaT, { t: 'x', c: cid }); });
              canal.cli = cli; s.ponte = canal;
              cli.aoFim = function () { canal.fim(); };
              // confirma até a mesa começar a mandar dados
              var vai = function () { if (!recebeu && s.ponte === canal && s.estado === 'ligada') cli.publica(mesaT, { t: 'go', c: cid }); };
              vai(); var g = setInterval(function () { if (recebeu || s.ponte !== canal || s.estado !== 'ligada') { clearInterval(g); return; } vai(); }, 1500);
              acaba(true);
            } else if (o.t === 'nao' && cli !== escolhido) {
              recusas++; if (!escolhido && recusas >= alcancados) acaba();
            } else if (o.t === 'd' && typeof o.d === 'string' && s.ponte && s.ponte.cli === cli) {
              recebeu = true; s.ponte.entrega(o.d);
            } else if (o.t === 'x' && s.ponte && s.ponte.cli === cli) {
              s.motivoX = true; s.ponte.fim();
            }
          };
          self.pontes.push(cli);
          cli.conecta(9000).then(function () { return cli.assina(minha); }).then(function () {
            if (escolhido || !self.pontes.includes(cli)) { if (cli !== escolhido) cli.fecha(); return; }
            alcancados++;
            if (aoPasso && alcancados === 1) aoPasso('Falando com a mesa…');
            cli.publica(mesaT, { t: 'oi', n: r.n, c: cid });
          }, function () { falhos++; if (falhos === PONTES.length) acaba(); });
        });
        // repete o "oi" enquanto ninguém responder (mensagens podem se perder)
        repete = setInterval(function () {
          if (escolhido) { clearInterval(repete); return; }
          self.pontes.forEach(function (c) { if (c.vivo) c.publica(mesaT, { t: 'oi', n: r.n, c: cid }); });
        }, 2000);
      });
      return resultado;
    },
    reconecta: function (aoPasso) { if (!this.ultimo) return Promise.reject(new Error('sem QR')); return this.entraRapido(this.ultimo.texto, true, aoPasso); },
    acao: function (a) { return !!this.sala && this.sala.envia(Object.assign({ k: 'a' }, a)); },
    sai: function () { if (this.sala) this.sala.fecha(); this.sala = null; this._limpa(); this.ultimo = null; }
  };

  window.REDE = { PONTES: PONTES, Mqtt: Mqtt, leRapido: leRapido, rapidaDisponivel: rapidaDisponivel, Sala: Sala, mesa: mesa, celular: celular, leCodigo: leCodigo, limpa: limpa, b64u: b64u,
    suportada: typeof RTCPeerConnection !== 'undefined' };
})();
