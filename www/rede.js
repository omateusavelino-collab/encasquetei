/* Conexão direta entre celulares, sem servidor: WebRTC com canal de dados, pareado por QR ou por texto colado.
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
    this.pc = new RTCPeerConnection({ iceServers: [], bundlePolicy: 'max-bundle' });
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
    var o = leCodigo(texto, 1);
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
    solta: function (seat) { var s = this.salas[seat]; if (s) { s.fecha(); delete this.salas[seat]; this.aoMudar(seat, 'fora'); } },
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
    acao: function (a) { return !!this.sala && this.sala.envia(Object.assign({ k: 'a' }, a)); },
    sai: function () { if (this.sala) this.sala.fecha(); this.sala = null; }
  };

  window.REDE = { Sala: Sala, mesa: mesa, celular: celular, leCodigo: leCodigo, limpa: limpa, b64u: b64u,
    suportada: typeof RTCPeerConnection !== 'undefined' };
})();
