/* Gerador de QR Code próprio: modo bytes, correção L, versões 1 a 14 (até 331 bytes).
   QR.matriz(texto | Uint8Array) devolve { n, m } onde m[linha][coluna] é true para módulo escuro.
   QR.desenha(canvas, dados, { escuro, claro }) pinta a matriz com margem de 4 módulos. */
(function () {
  'use strict';
  // [codewords totais, EC por bloco, blocos do grupo 1, dados g1, blocos do grupo 2, dados g2]
  var TAB = [null, [26, 7, 1, 19, 0, 0], [44, 10, 1, 34, 0, 0], [70, 15, 1, 55, 0, 0], [100, 20, 1, 80, 0, 0], [134, 26, 1, 108, 0, 0],
    [172, 18, 2, 68, 0, 0], [196, 20, 2, 78, 0, 0], [242, 24, 2, 97, 0, 0], [292, 30, 2, 116, 0, 0], [346, 18, 2, 68, 2, 69],
    [404, 20, 4, 81, 0, 0], [466, 24, 2, 92, 2, 93], [532, 26, 4, 107, 0, 0], [581, 30, 3, 115, 1, 116]];
  var ALIN = [null, [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50], [6, 30, 54], [6, 32, 58], [6, 34, 62], [6, 26, 46, 66]];
  var EXP = new Array(512), LOG = new Array(256);
  (function () { var x = 1; for (var i = 0; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x & 256) x ^= 0x11d; } for (i = 255; i < 512; i++) EXP[i] = EXP[i - 255]; })();
  function gmul(a, b) { return a && b ? EXP[LOG[a] + LOG[b]] : 0; }
  function gerador(n) {
    var p = [1];
    for (var i = 0; i < n; i++) {
      var q = new Array(p.length + 1).fill(0);
      for (var j = 0; j < p.length; j++) { q[j] ^= p[j]; q[j + 1] ^= gmul(p[j], EXP[i]); }
      p = q;
    }
    return p;
  }
  function resto(dados, n) {
    var g = gerador(n), r = dados.concat(new Array(n).fill(0));
    for (var i = 0; i < dados.length; i++) {
      var c = r[i];
      if (c) for (var j = 0; j < g.length; j++) r[i + j] ^= gmul(g[j], c);
    }
    return r.slice(dados.length);
  }
  function bch(dado, gen, bits) {
    var dig = function (x) { var d = 0; while (x) { d++; x >>>= 1; } return d; };
    var d = dado << bits;
    while (dig(d) - dig(gen) >= 0) d ^= gen << (dig(d) - dig(gen));
    return d;
  }
  var MASC = [
    function (i, j) { return (i + j) % 2 === 0; }, function (i) { return i % 2 === 0; }, function (i, j) { return j % 3 === 0; },
    function (i, j) { return (i + j) % 3 === 0; }, function (i, j) { return (Math.floor(i / 2) + Math.floor(j / 3)) % 2 === 0; },
    function (i, j) { return (i * j) % 2 + (i * j) % 3 === 0; }, function (i, j) { return ((i * j) % 2 + (i * j) % 3) % 2 === 0; },
    function (i, j) { return ((i * j) % 3 + (i + j) % 2) % 2 === 0; }];

  function bytes(t) {
    if (typeof t !== 'string') return Array.prototype.slice.call(t);
    return Array.prototype.slice.call(new TextEncoder().encode(t));
  }

  function codewords(dados, v) {
    var t = TAB[v], cap = t[2] * t[3] + t[4] * t[5], bits = [];
    var put = function (val, n) { for (var i = n - 1; i >= 0; i--) bits.push((val >> i) & 1); };
    put(4, 4); put(dados.length, v < 10 ? 8 : 16);
    dados.forEach(function (b) { put(b, 8); });
    for (var k = 0; k < 4 && bits.length < cap * 8; k++) bits.push(0);
    while (bits.length % 8) bits.push(0);
    var cw = [];
    for (var i = 0; i < bits.length; i += 8) { var x = 0; for (var j = 0; j < 8; j++) x = (x << 1) | bits[i + j]; cw.push(x); }
    for (var pad = 0; cw.length < cap; pad++) cw.push(pad % 2 ? 0x11 : 0xec);
    var blocos = [], ecs = [], pos = 0;
    for (var g = 0; g < 2; g++) {
      for (var b = 0; b < t[2 + g * 2]; b++) {
        var d = cw.slice(pos, pos + t[3 + g * 2]); pos += d.length;
        blocos.push(d); ecs.push(resto(d, t[1]));
      }
    }
    var out = [], maxD = Math.max(t[3], t[5]);
    for (i = 0; i < maxD; i++) blocos.forEach(function (d) { if (i < d.length) out.push(d[i]); });
    for (i = 0; i < t[1]; i++) ecs.forEach(function (e) { out.push(e[i]); });
    return out;
  }

  function base(v) {
    var n = 17 + 4 * v, m = [], i, j;
    for (i = 0; i < n; i++) m.push(new Array(n).fill(null));
    var loc = function (r, c) {
      for (var a = -1; a <= 7; a++) for (var b = -1; b <= 7; b++) {
        var y = r + a, x = c + b;
        if (y < 0 || x < 0 || y >= n || x >= n) continue;
        m[y][x] = (a >= 0 && a <= 6 && (b === 0 || b === 6)) || (b >= 0 && b <= 6 && (a === 0 || a === 6)) || (a >= 2 && a <= 4 && b >= 2 && b <= 4);
      }
    };
    loc(0, 0); loc(n - 7, 0); loc(0, n - 7);
    var al = ALIN[v];
    al.forEach(function (r) { al.forEach(function (c) {
      if (m[r][c] !== null) return;
      for (var a = -2; a <= 2; a++) for (var b = -2; b <= 2; b++) m[r + a][c + b] = Math.max(Math.abs(a), Math.abs(b)) !== 1;
    }); });
    for (i = 8; i < n - 8; i++) { if (m[i][6] === null) m[i][6] = i % 2 === 0; if (m[6][i] === null) m[6][i] = i % 2 === 0; }
    return m;
  }

  function monta(v, cw, mask) {
    var m = base(v), n = m.length, i, j;
    var funcao = m.map(function (r) { return r.map(function (x) { return x !== null; }); });
    var fmt = ((1 << 3) | mask);
    fmt = ((fmt << 10) | bch(fmt, 0x537, 10)) ^ 0x5412;
    for (i = 0; i < 15; i++) {
      var bit = ((fmt >> i) & 1) === 1;
      if (i < 6) m[i][8] = bit; else if (i < 8) m[i + 1][8] = bit; else m[n - 15 + i][8] = bit;
      if (i < 8) m[8][n - i - 1] = bit; else if (i < 9) m[8][15 - i] = bit; else m[8][14 - i] = bit;
    }
    m[n - 8][8] = true;
    if (v >= 7) {
      var vi = (v << 12) | bch(v, 0x1f25, 12);
      for (i = 0; i < 18; i++) {
        var b2 = ((vi >> i) & 1) === 1;
        m[Math.floor(i / 3)][i % 3 + n - 11] = b2;
        m[i % 3 + n - 11][Math.floor(i / 3)] = b2;
      }
    }
    for (i = 0; i < n; i++) for (j = 0; j < n; j++) if (m[i][j] !== null) funcao[i][j] = true;
    var inc = -1, row = n - 1, bi = 7, by = 0;
    for (var col = n - 1; col > 0; col -= 2) {
      if (col === 6) col--;
      for (;;) {
        for (var c = 0; c < 2; c++) {
          if (m[row][col - c] === null) {
            var dark = false;
            if (by < cw.length) dark = ((cw[by] >> bi) & 1) === 1;
            if (MASC[mask](row, col - c)) dark = !dark;
            m[row][col - c] = dark;
            if (--bi < 0) { by++; bi = 7; }
          }
        }
        row += inc;
        if (row < 0 || row >= n) { row -= inc; inc = -inc; break; }
      }
    }
    return m;
  }

  function penal(m) {
    var n = m.length, p = 0, i, j, k, dark = 0;
    for (i = 0; i < n; i++) for (j = 0; j < n; j++) if (m[i][j]) dark++;
    for (var dir = 0; dir < 2; dir++) {
      for (i = 0; i < n; i++) {
        var run = 1, linha = [];
        for (j = 0; j < n; j++) linha.push(dir ? m[j][i] : m[i][j]);
        for (j = 1; j < n; j++) {
          if (linha[j] === linha[j - 1]) { run++; if (j === n - 1 && run >= 5) p += 3 + run - 5; }
          else { if (run >= 5) p += 3 + run - 5; run = 1; }
        }
        var s = linha.map(function (x) { return x ? 1 : 0; }).join('');
        k = -1; while ((k = s.indexOf('10111010000', k + 1)) !== -1) p += 40;
        k = -1; while ((k = s.indexOf('00001011101', k + 1)) !== -1) p += 40;
      }
    }
    for (i = 0; i < n - 1; i++) for (j = 0; j < n - 1; j++) {
      var a = m[i][j]; if (a === m[i][j + 1] && a === m[i + 1][j] && a === m[i + 1][j + 1]) p += 3;
    }
    return p + 10 * Math.floor(Math.abs(dark * 100 / (n * n) - 50) / 5);
  }

  function matriz(texto) {
    var dados = bytes(texto), v = 1;
    for (; v < TAB.length; v++) { var t = TAB[v]; if (dados.length + (v < 10 ? 2 : 3) <= t[2] * t[3] + t[4] * t[5]) break; }
    if (v >= TAB.length) throw new Error('Código grande demais para o QR (' + dados.length + ' bytes)');
    var cw = codewords(dados, v), melhor = null, pm = 1e9;
    for (var k = 0; k < 8; k++) { var m = monta(v, cw, k), pp = penal(m); if (pp < pm) { pm = pp; melhor = m; } }
    return { n: melhor.length, v: v, m: melhor };
  }

  function desenha(canvas, dados, cores) {
    var q = matriz(dados), tam = q.n + 8, px = Math.max(3, Math.floor(Math.min(canvas.clientWidth || 280, 360) / tam));
    var ctx = canvas.getContext('2d');
    canvas.width = canvas.height = tam * px;
    ctx.fillStyle = cores.claro; ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = cores.escuro;
    for (var i = 0; i < q.n; i++) for (var j = 0; j < q.n; j++) if (q.m[i][j]) ctx.fillRect((j + 4) * px, (i + 4) * px, px, px);
    return q;
  }

  window.QR = { matriz: matriz, desenha: desenha };
})();
