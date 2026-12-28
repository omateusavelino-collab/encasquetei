/* Leitor de QR Code do jogo, sem biblioteca e sem rede.
   Lê os QRs que o próprio jogo gera (qr.js): modo bytes, correção L, versões 1 a 14.
   Funciona em qualquer navegador com câmera, inclusive Chrome e Edge de computador, que não têm BarcodeDetector.

   LEITOR.motivo()                 texto explicando por que a câmera não abre aqui, ou '' se dá para abrir
   LEITOR.camera(video, aoLer)     abre a câmera; aoLer(texto) devolve false para continuar procurando. Devolve { para() }
   LEITOR.decodifica(imagem)       imagem = { data (RGBA), width, height }; devolve o texto ou null
   LEITOR.decodificaMatriz(m, v)   m[linha][coluna] booleano, versão v; devolve o texto ou null (usado nos testes) */
(function () {
  'use strict';

  /* ---------- tabelas (as mesmas de qr.js) ---------- */
  // [codewords totais, EC por bloco, blocos do grupo 1, dados g1, blocos do grupo 2, dados g2]
  var TAB = [null, [26, 7, 1, 19, 0, 0], [44, 10, 1, 34, 0, 0], [70, 15, 1, 55, 0, 0], [100, 20, 1, 80, 0, 0], [134, 26, 1, 108, 0, 0],
    [172, 18, 2, 68, 0, 0], [196, 20, 2, 78, 0, 0], [242, 24, 2, 97, 0, 0], [292, 30, 2, 116, 0, 0], [346, 18, 2, 68, 2, 69],
    [404, 20, 4, 81, 0, 0], [466, 24, 2, 92, 2, 93], [532, 26, 4, 107, 0, 0], [581, 30, 3, 115, 1, 116]];
  var ALIN = [null, [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50], [6, 30, 54], [6, 32, 58], [6, 34, 62], [6, 26, 46, 66]];
  var MAXV = 14;

  var EXP = new Array(512), LOG = new Array(256);
  (function () { var x = 1; for (var i = 0; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x & 256) x ^= 0x11d; } for (i = 255; i < 512; i++) EXP[i] = EXP[i - 255]; })();
  function gmul(a, b) { return a && b ? EXP[LOG[a] + LOG[b]] : 0; }
  function gdiv(a, b) { return a ? EXP[(LOG[a] - LOG[b] + 255) % 255] : 0; }
  function gpow(x, k) { return k === 0 ? 1 : (x ? EXP[(LOG[x] * k) % 255] : 0); }

  var MASC = [
    function (i, j) { return (i + j) % 2 === 0; }, function (i) { return i % 2 === 0; }, function (i, j) { return j % 3 === 0; },
    function (i, j) { return (i + j) % 3 === 0; }, function (i, j) { return (Math.floor(i / 2) + Math.floor(j / 3)) % 2 === 0; },
    function (i, j) { return (i * j) % 2 + (i * j) % 3 === 0; }, function (i, j) { return ((i * j) % 2 + (i * j) % 3) % 2 === 0; },
    function (i, j) { return ((i * j) % 3 + (i + j) % 2) % 2 === 0; }];

  /* ---------- da matriz de módulos ao texto ---------- */
  function bch(dado, gen, bits) {
    var dig = function (x) { var d = 0; while (x) { d++; x >>>= 1; } return d; };
    var d = dado << bits;
    while (dig(d) - dig(gen) >= 0) d ^= gen << (dig(d) - dig(gen));
    return d;
  }
  var FORMATOS = [];
  for (var fd = 0; fd < 32; fd++) FORMATOS.push(((fd << 10) | bch(fd, 0x537, 10)) ^ 0x5412);
  function pesoBits(x) { var c = 0; while (x) { c += x & 1; x >>>= 1; } return c; }

  function mascaraFuncao(v) {
    var n = 17 + 4 * v, f = new Uint8Array(n * n), r, c;
    for (r = 0; r < 9; r++) for (c = 0; c < 9; c++) f[r * n + c] = 1;
    for (r = 0; r < 9; r++) for (c = n - 8; c < n; c++) f[r * n + c] = 1;
    for (r = n - 8; r < n; r++) for (c = 0; c < 9; c++) f[r * n + c] = 1;
    for (var i = 0; i < n; i++) { f[6 * n + i] = 1; f[i * n + 6] = 1; }
    var al = ALIN[v];
    al.forEach(function (ar) { al.forEach(function (ac) {
      if ((ar <= 7 && ac <= 7) || (ar <= 7 && ac >= n - 8) || (ar >= n - 8 && ac <= 7)) return;
      for (var a = -2; a <= 2; a++) for (var b = -2; b <= 2; b++) f[(ar + a) * n + ac + b] = 1;
    }); });
    if (v >= 7) {
      for (r = 0; r < 6; r++) for (c = n - 11; c < n - 8; c++) { f[r * n + c] = 1; f[c * n + r] = 1; }
    }
    return f;
  }

  // Reed-Solomon: corrige cw (dados + EC) no lugar; false se não der
  function rsCorrige(cw, nec) {
    var n = cw.length, S = new Array(nec), limpo = true, i, q, j, k;
    var sind = function () {
      var zero = true;
      for (j = 0; j < nec; j++) { var s = 0; for (k = 0; k < n; k++) s = gmul(s, EXP[j]) ^ cw[k]; S[j] = s; if (s) zero = false; }
      return zero;
    };
    if (sind()) return true;
    var C = [1], B = [1], L = 0, m = 1, b = 1;
    for (i = 0; i < nec; i++) {
      var d = S[i];
      for (q = 1; q <= L; q++) d ^= gmul(C[q] || 0, S[i - q]);
      if (d === 0) { m++; continue; }
      var T = C.slice(), coef = gdiv(d, b);
      while (C.length < B.length + m) C.push(0);
      for (q = 0; q < B.length; q++) C[q + m] ^= gmul(coef, B[q]);
      if (2 * L <= i) { L = i + 1 - L; B = T; b = d; m = 1; } else m++;
    }
    if (L * 2 > nec) return false;
    C.length = L + 1;
    var pos = [];
    for (var p = 0; p < n; p++) {
      var x = EXP[(255 - p) % 255], v = 0;
      for (q = C.length - 1; q >= 0; q--) v = gmul(v, x) ^ C[q];
      if (v === 0) pos.push(p);
    }
    if (pos.length !== L) return false;
    var om = new Array(nec).fill(0);
    for (i = 0; i < nec; i++) for (q = 0; q < C.length && q <= i; q++) om[i] ^= gmul(S[i - q], C[q]);
    for (var t = 0; t < pos.length; t++) {
      var pp = pos[t], xi = EXP[(255 - pp) % 255], X = EXP[pp % 255], ov = 0, dv = 0;
      for (q = nec - 1; q >= 0; q--) ov = gmul(ov, xi) ^ om[q];
      for (q = 1; q < C.length; q += 2) dv ^= gmul(C[q], gpow(xi, q - 1));
      if (!dv) return false;
      cw[n - 1 - pp] ^= gmul(X, gdiv(ov, dv));
    }
    return sind();
  }

  function decodificaMatriz(m, v) {
    var n = 17 + 4 * v, i, r, c;
    // formato: duas cópias, corrige até 3 bits
    var f1 = 0, f2 = 0;
    for (i = 0; i < 15; i++) {
      var r1 = i < 6 ? i : i < 8 ? i + 1 : n - 15 + i, c2 = i < 8 ? n - i - 1 : i < 9 ? 15 - i : 14 - i;
      if (m[r1][8]) f1 |= 1 << i;
      if (m[8][c2]) f2 |= 1 << i;
    }
    var melhor = -1, dist = 99;
    for (i = 0; i < 32; i++) {
      var d = Math.min(pesoBits(f1 ^ FORMATOS[i]), pesoBits(f2 ^ FORMATOS[i]));
      if (d < dist) { dist = d; melhor = i; }
    }
    if (dist > 3 || (melhor >> 3) !== 1) return null; // só correção L, como o gerador
    var mask = melhor & 7, func = mascaraFuncao(v), t = TAB[v];
    var bits = [], inc = -1, row = n - 1;
    for (var col = n - 1; col > 0; col -= 2) {
      if (col === 6) col--;
      for (;;) {
        for (var k = 0; k < 2; k++) {
          var cc = col - k;
          if (!func[row * n + cc]) bits.push((m[row][cc] ? 1 : 0) ^ (MASC[mask](row, cc) ? 1 : 0));
        }
        row += inc;
        if (row < 0 || row >= n) { row -= inc; inc = -inc; break; }
      }
    }
    var total = t[0], cw = [];
    if (bits.length < total * 8) return null;
    for (i = 0; i < total; i++) { var x = 0; for (var j = 0; j < 8; j++) x = (x << 1) | bits[i * 8 + j]; cw.push(x); }
    // desfaz o entrelaçamento
    var nb = t[2] + t[4], blocos = [], tam = [], b;
    for (b = 0; b < nb; b++) { tam.push(b < t[2] ? t[3] : t[5]); blocos.push([]); }
    var pos = 0, maxD = Math.max(t[3], t[5]);
    for (i = 0; i < maxD; i++) for (b = 0; b < nb; b++) if (i < tam[b]) blocos[b].push(cw[pos++]);
    for (i = 0; i < t[1]; i++) for (b = 0; b < nb; b++) blocos[b].push(cw[pos++]);
    var dados = [];
    for (b = 0; b < nb; b++) {
      if (!rsCorrige(blocos[b], t[1])) return null;
      for (i = 0; i < tam[b]; i++) dados.push(blocos[b][i]);
    }
    // modo bytes
    var bs = [];
    dados.forEach(function (byte) { for (var q = 7; q >= 0; q--) bs.push((byte >> q) & 1); });
    var ler = function (a, len) { var z = 0; for (var q = 0; q < len; q++) z = (z << 1) | bs[a + q]; return z; };
    if (ler(0, 4) !== 4) return null;
    var lb = v < 10 ? 8 : 16, tamTxt = ler(4, lb), ini = 4 + lb;
    if (ini + tamTxt * 8 > bs.length) return null;
    var out = new Uint8Array(tamTxt);
    for (i = 0; i < tamTxt; i++) out[i] = ler(ini + i * 8, 8);
    try { return new TextDecoder('utf-8', { fatal: true }).decode(out); } catch (e) { return null; }
  }

  /* ---------- da imagem aos módulos ---------- */
  function binariza(img) {
    var w = img.width, h = img.height, d = img.data, n = w * h, g = new Uint8Array(n), i;
    for (i = 0; i < n; i++) g[i] = (77 * d[i * 4] + 150 * d[i * 4 + 1] + 29 * d[i * 4 + 2]) >> 8;
    // média local por imagem integral: dá conta de reflexo e de luz desigual
    var W = w + 1, I = new Int32Array(W * (h + 1)), x, y;
    for (y = 0; y < h; y++) { var lin = 0; for (x = 0; x < w; x++) { lin += g[y * w + x]; I[(y + 1) * W + x + 1] = I[y * W + x + 1] + lin; } }
    var R = Math.max(12, Math.round(Math.max(w, h) / 12)), bin = new Uint8Array(n);
    for (y = 0; y < h; y++) {
      var y0 = Math.max(0, y - R), y1 = Math.min(h, y + R + 1);
      for (x = 0; x < w; x++) {
        var x0 = Math.max(0, x - R), x1 = Math.min(w, x + R + 1);
        var s = I[y1 * W + x1] - I[y0 * W + x1] - I[y1 * W + x0] + I[y0 * W + x0];
        var media = s / ((x1 - x0) * (y1 - y0));
        bin[y * w + x] = g[y * w + x] < media * 0.9 - 2 ? 1 : 0;
      }
    }
    return bin;
  }

  function razaoOk(c, folga) {
    var tot = c[0] + c[1] + c[2] + c[3] + c[4];
    if (tot < 7) return 0;
    var m = tot / 7, tol = m * folga;
    if (Math.abs(c[0] - m) < tol && Math.abs(c[1] - m) < tol && Math.abs(c[2] - 3 * m) < 3 * tol && Math.abs(c[3] - m) < tol && Math.abs(c[4] - m) < tol) return m;
    return 0;
  }

  // conta as cinco faixas 1:1:3:1:1 cruzando (x0,y0), que deve ser escuro
  function cruza(bin, w, h, x0, y0, dx, dy) {
    var lim = function (x, y) { return x >= 0 && y >= 0 && x < w && y < h; };
    var v = function (x, y) { return bin[y * w + x]; };
    var b0 = 0, b1 = 0, b2 = 0, f0 = 0, f1 = 0, f2 = 0, x, y;
    x = x0; y = y0;
    while (lim(x, y) && v(x, y) === 1) { b0++; x -= dx; y -= dy; }
    if (!lim(x, y)) return null;
    while (lim(x, y) && v(x, y) === 0) { b1++; x -= dx; y -= dy; }
    if (!lim(x, y) || !b1) return null;
    while (lim(x, y) && v(x, y) === 1) { b2++; x -= dx; y -= dy; }
    x = x0 + dx; y = y0 + dy;
    while (lim(x, y) && v(x, y) === 1) { f0++; x += dx; y += dy; }
    if (!lim(x, y)) return null;
    while (lim(x, y) && v(x, y) === 0) { f1++; x += dx; y += dy; }
    if (!lim(x, y) || !f1) return null;
    while (lim(x, y) && v(x, y) === 1) { f2++; x += dx; y += dy; }
    // centro contínuo da faixa central = coordenada de (x0,y0) + meio (o pixel n ocupa [n, n+1))
    return { c: [b2, b1, b0 + f0, f1, f2], meio: (f0 - b0 + 2) / 2 };
  }

  function achaFinders(bin, w, h) {
    var cands = [], y, x;
    for (y = 0; y < h; y++) {
      var runs = [], ini = [], cor = bin[y * w], inicio = 0;
      for (x = 1; x <= w; x++) {
        if (x === w || bin[y * w + x] !== cor) { runs.push(x - inicio); ini.push(inicio); inicio = x; cor = x < w ? bin[y * w + x] : 0; }
      }
      var primeira = bin[y * w];
      for (var i = 0; i + 4 < runs.length; i++) {
        var escura = ((i % 2 === 0) ? primeira : 1 - primeira) === 1;
        if (!escura) continue;
        var c = [runs[i], runs[i + 1], runs[i + 2], runs[i + 3], runs[i + 4]];
        if (!razaoOk(c, 0.7)) continue;
        var cx = ini[i + 2] + runs[i + 2] / 2;
        var xi = Math.floor(cx);
        var vert = cruza(bin, w, h, xi, y, 0, 1);
        if (!vert || !razaoOk(vert.c, 0.7)) continue;
        var cy = y + vert.meio;
        var yi = Math.min(h - 1, Math.max(0, Math.floor(cy)));
        var hor = cruza(bin, w, h, xi, yi, 1, 0);
        if (!hor || !razaoOk(hor.c, 0.7)) continue;
        var cx2 = xi + hor.meio;
        var mh = (hor.c[0] + hor.c[1] + hor.c[2] + hor.c[3] + hor.c[4]) / 7, mv = (vert.c[0] + vert.c[1] + vert.c[2] + vert.c[3] + vert.c[4]) / 7;
        if (mh / mv > 2 || mv / mh > 2) continue;
        var ms = (mh + mv) / 2, ach = false;
        for (var k = 0; k < cands.length; k++) {
          var q = cands[k];
          if (Math.abs(q.x - cx2) < ms * 1.5 && Math.abs(q.y - cy) < ms * 1.5 && Math.abs(q.m - ms) < ms) {
            q.x = (q.x * q.n + cx2) / (q.n + 1); q.y = (q.y * q.n + cy) / (q.n + 1); q.m = (q.m * q.n + ms) / (q.n + 1); q.n++; ach = true; break;
          }
        }
        if (!ach) cands.push({ x: cx2, y: cy, m: ms, n: 1 });
      }
    }
    return cands.filter(function (q) { return q.n >= 2; }).sort(function (a, b) { return b.n - a.n; }).slice(0, 10);
  }

  function homografia(src, dst) {
    var A = [], i, j, k;
    for (i = 0; i < 4; i++) {
      var u = src[i][0], v = src[i][1], x = dst[i][0], y = dst[i][1];
      A.push([u, v, 1, 0, 0, 0, -u * x, -v * x, x]);
      A.push([0, 0, 0, u, v, 1, -u * y, -v * y, y]);
    }
    for (i = 0; i < 8; i++) {
      var p = i;
      for (j = i + 1; j < 8; j++) if (Math.abs(A[j][i]) > Math.abs(A[p][i])) p = j;
      var tmp = A[i]; A[i] = A[p]; A[p] = tmp;
      if (Math.abs(A[i][i]) < 1e-12) return null;
      for (j = i + 1; j < 8; j++) { var f = A[j][i] / A[i][i]; for (k = i; k < 9; k++) A[j][k] -= f * A[i][k]; }
    }
    var h = new Array(8);
    for (i = 7; i >= 0; i--) { var s = A[i][8]; for (j = i + 1; j < 8; j++) s -= A[i][j] * h[j]; h[i] = s / A[i][i]; }
    return function (u, v) { var z = h[6] * u + h[7] * v + 1; return [(h[0] * u + h[1] * v + h[2]) / z, (h[3] * u + h[4] * v + h[5]) / z]; };
  }

  // quanto a grade hipotética concorda com o que todo QR tem de fixo: sincronismo e padrões de alinhamento
  function concordancia(bin, w, h, v, n, H) {
    var frac = function (u, vv) {
      var t = 0, off = [[0, 0], [-0.25, 0], [0.25, 0], [0, -0.25], [0, 0.25]];
      for (var q = 0; q < 5; q++) {
        var p = H(u + off[q][0], vv + off[q][1]), xi = Math.floor(p[0]), yi = Math.floor(p[1]);
        t += (xi >= 0 && yi >= 0 && xi < w && yi < h) ? bin[yi * w + xi] : 0;
      }
      return t / 5;
    };
    var sc = 0, i;
    for (i = 8; i < n - 8; i++) {
      var f1 = frac(i + 0.5, 6.5), f2 = frac(6.5, i + 0.5);
      sc += (i % 2 === 0) ? f1 + f2 : 2 - f1 - f2;
    }
    var al = ALIN[v];
    al.forEach(function (ar) { al.forEach(function (ac) {
      if ((ar <= 7 && ac <= 7) || (ar <= 7 && ac >= n - 8) || (ar >= n - 8 && ac <= 7)) return;
      for (var a = -2; a <= 2; a++) for (var b = -2; b <= 2; b++) {
        var f = frac(ac + b + 0.5, ar + a + 0.5);
        sc += Math.max(Math.abs(a), Math.abs(b)) !== 1 ? f : 1 - f;
      }
    }); });
    return sc;
  }

  // ajusta o canto inferior direito (padrão de alinhamento) subindo a concordância, em passos que diminuem
  function refinaCanto(bin, w, h, v, n, TL, TR, BL, brMod, ini, mod) {
    var make = function (p) { return homografia([[3.5, 3.5], [n - 3.5, 3.5], [3.5, n - 3.5], brMod], [[TL.x, TL.y], [TR.x, TR.y], [BL.x, BL.y], p]); };
    var cur = ini, H0 = make(cur);
    if (!H0) return ini;
    var sc = concordancia(bin, w, h, v, n, H0), passo = mod * 1.5, it = 0;
    var dirs = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
    while (passo > mod * 0.08 && it++ < 70) {
      var melhorou = false;
      for (var d = 0; d < dirs.length; d++) {
        var p = [cur[0] + dirs[d][0] * passo, cur[1] + dirs[d][1] * passo], H = make(p);
        if (!H) continue;
        var s2 = concordancia(bin, w, h, v, n, H);
        if (s2 > sc + 1e-9) { sc = s2; cur = p; melhorou = true; break; }
      }
      if (!melhorou) passo /= 2;
    }
    return cur;
  }

  function tentaTriplo(bin, w, h, TL, TR, BL) {
    // as faixas do finder são medidas ao longo das linhas da imagem; com o QR girado elas ficam até 41% maiores
    var lt = Math.hypot(TR.x - TL.x, TR.y - TL.y), giro = Math.max(Math.abs(TR.x - TL.x), Math.abs(TR.y - TL.y)) / lt;
    var ms = (TL.m + TR.m + BL.m) / 3 * giro;
    var dim = ((lt + Math.hypot(BL.x - TL.x, BL.y - TL.y)) / 2) / ms + 7;
    var v0 = Math.round((dim - 17) / 4), cand = [v0, v0 + 1, v0 - 1].filter(function (v) { return v >= 1 && v <= MAXV; });
    var dark = function (x, y) { var xi = Math.floor(x), yi = Math.floor(y); return xi >= 0 && yi >= 0 && xi < w && yi < h ? bin[yi * w + xi] : 0; };
    var vizinhos = function (g) {
      var lista = [];
      g.forEach(function (gy) { g.forEach(function (gx) { lista.push([gx, gy]); }); });
      return lista.sort(function (p, q) { return Math.hypot(p[0], p[1]) - Math.hypot(q[0], q[1]); });
    };
    for (var ci = 0; ci < cand.length; ci++) {
      var v = cand[ci], n = 17 + 4 * v, txt;
      var ux = [(TR.x - TL.x) / (n - 7), (TR.y - TL.y) / (n - 7)], uy = [(BL.x - TL.x) / (n - 7), (BL.y - TL.y) / (n - 7)];
      var mod = Math.hypot(ux[0], ux[1]);
      var mover = function (base, d) { return [base[0] + d[0] * ux[0] + d[1] * uy[0], base[1] + d[0] * ux[1] + d[1] * uy[1]]; };
      if (v === 1) {
        // sem padrão de alinhamento: o canto vem do paralelogramo; tenta posições em volta
        var par = [TR.x + BL.x - TL.x, TR.y + BL.y - TL.y], lista1 = vizinhos([-1, -0.5, 0, 0.5, 1]);
        for (var q1 = 0; q1 < lista1.length; q1++) {
          txt = amostra(bin, w, h, v, n, TL, TR, BL, [n - 3.5, n - 3.5], mover(par, lista1[q1]));
          if (txt !== null) return txt;
        }
        continue;
      }
      var brMod = [n - 6.5, n - 6.5];
      var P0 = [TL.x + (n - 10) * ux[0] + (n - 10) * uy[0], TL.y + (n - 10) * ux[1] + (n - 10) * uy[1]];
      // 1) acha o padrão de alinhamento numa janela proporcional ao tamanho (a perspectiva desloca o canto)
      var R = Math.ceil(mod * Math.max(4, Math.round(n * 0.14))), passo = Math.max(1, Math.round(mod / 4)), best = -1, sx = 0, sy = 0, cnt = 0;
      for (var dy = -R; dy <= R; dy += passo) for (var dx = -R; dx <= R; dx += passo) {
        var px = P0[0] + dx, py = P0[1] + dy, sc = 0;
        for (var a = -2; a <= 2; a++) for (var b = -2; b <= 2; b++) {
          var esperado = Math.max(Math.abs(a), Math.abs(b)) !== 1 ? 1 : 0;
          if (dark(px + a * ux[0] + b * uy[0], py + a * ux[1] + b * uy[1]) === esperado) sc++;
        }
        if (sc > best) { best = sc; sx = px; sy = py; cnt = 1; } else if (sc === best) { sx += px; sy += py; cnt++; }
      }
      var ini = best >= 17 ? [sx / cnt, sy / cnt] : P0;
      txt = amostra(bin, w, h, v, n, TL, TR, BL, brMod, ini);
      if (txt !== null) return txt;
      // 2) não deu: ajusta o canto pela concordância com sincronismo e alinhamentos, e tenta em volta
      var fino = refinaCanto(bin, w, h, v, n, TL, TR, BL, brMod, ini, mod), lista = vizinhos([-0.4, 0, 0.4]);
      for (var q = 0; q < lista.length; q++) {
        txt = amostra(bin, w, h, v, n, TL, TR, BL, brMod, mover(fino, lista[q]));
        if (txt !== null) return txt;
      }
    }
    return null;
  }

  // monta a grade de módulos pela homografia e tenta decodificar (também transposta, para imagem espelhada)
  function amostra(bin, w, h, v, n, TL, TR, BL, brMod, brImg) {
    var H = homografia([[3.5, 3.5], [n - 3.5, 3.5], [3.5, n - 3.5], brMod], [[TL.x, TL.y], [TR.x, TR.y], [BL.x, BL.y], brImg]);
    if (!H) return null;
    var dark = function (x, y) { var xi = Math.floor(x), yi = Math.floor(y); return xi >= 0 && yi >= 0 && xi < w && yi < h ? bin[yi * w + xi] : 0; };
    var grade = [], r, c, pts = [[0.5, 0.5], [0.3, 0.5], [0.7, 0.5], [0.5, 0.3], [0.5, 0.7]];
    for (r = 0; r < n; r++) {
      grade.push([]);
      for (c = 0; c < n; c++) {
        var votos = 0;
        for (var q = 0; q < 5; q++) { var pt = H(c + pts[q][0], r + pts[q][1]); votos += dark(pt[0], pt[1]); }
        grade[r].push(votos >= 3);
      }
    }
    var txt = decodificaMatriz(grade, v);
    if (txt !== null) return txt;
    var tr = grade.map(function (_, rr) { return grade.map(function (_2, cc) { return grade[cc][rr]; }); });
    return decodificaMatriz(tr, v);
  }

  function decodifica(img) {
    var w = img.width, h = img.height;
    if (w < 40 || h < 40) return null;
    var bin = binariza(img), cands = achaFinders(bin, w, h);
    if (cands.length < 3) return null;
    // os finders de verdade aparecem em muito mais linhas do que padrões parecidos no meio dos dados
    var nmax = cands[0].n;
    cands = cands.filter(function (q) { return q.n >= nmax * 0.35; });
    if (cands.length < 3) return null;
    var trios = [], i, j, k;
    for (i = 0; i < cands.length; i++) for (j = i + 1; j < cands.length; j++) for (k = j + 1; k < cands.length; k++) {
      var P = [cands[i], cands[j], cands[k]];
      var d = [Math.hypot(P[1].x - P[2].x, P[1].y - P[2].y), Math.hypot(P[0].x - P[2].x, P[0].y - P[2].y), Math.hypot(P[0].x - P[1].x, P[0].y - P[1].y)];
      var ci = d.indexOf(Math.max(d[0], d[1], d[2])), C = P[ci], A = P[(ci + 1) % 3], B = P[(ci + 2) % 3];
      var l1 = Math.hypot(A.x - C.x, A.y - C.y), l2 = Math.hypot(B.x - C.x, B.y - C.y);
      var cos = ((A.x - C.x) * (B.x - C.x) + (A.y - C.y) * (B.y - C.y)) / (l1 * l2);
      var msd = (C.m + A.m + B.m) / 3, mm = Math.max(C.m, A.m, B.m) / Math.min(C.m, A.m, B.m);
      var perna = (l1 + l2) / 2 / (msd * Math.max(Math.abs(A.x - C.x), Math.abs(A.y - C.y)) / l1);
      if (Math.abs(cos) > 0.45 || mm > 1.8 || Math.min(l1, l2) / Math.max(l1, l2) < 0.55 || perna < 12 || perna > 80) continue;
      var cruz = (A.x - C.x) * (B.y - C.y) - (A.y - C.y) * (B.x - C.x);
      trios.push({ s: Math.min(l1, l2) / Math.max(l1, l2) - Math.abs(cos), C: C, TR: cruz > 0 ? A : B, BL: cruz > 0 ? B : A });
    }
    trios.sort(function (a, b) { return b.s - a.s; });
    for (i = 0; i < Math.min(5, trios.length); i++) {
      var txt = tentaTriplo(bin, w, h, trios[i].C, trios[i].TR, trios[i].BL);
      if (txt !== null) return txt;
    }
    return null;
  }

  /* ---------- câmera ---------- */
  function motivo() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      return window.isSecureContext === false
        ? 'A câmera só abre em página segura (https ou localhost). Abra o jogo pelo endereço https ou cole o código.'
        : 'Este navegador não deixa o jogo usar a câmera. Cole o código no campo.';
    }
    if (window.isSecureContext === false) return 'A câmera só abre em página segura (https ou localhost). Abra o jogo pelo endereço https ou cole o código.';
    return '';
  }

  function erroCamera(e) {
    var n = e && e.name;
    if (n === 'NotAllowedError' || n === 'SecurityError') return 'A câmera foi bloqueada. Libere a câmera para este site no navegador e tente de novo, ou cole o código.';
    if (n === 'NotFoundError' || n === 'OverconstrainedError') return 'Nenhuma câmera encontrada neste aparelho. Cole o código no campo.';
    if (n === 'NotReadableError' || n === 'AbortError') return 'A câmera está em uso por outro programa. Feche o outro programa e tente de novo.';
    return 'Não deu para abrir a câmera. Cole o código no campo.';
  }

  async function camera(video, aoLer) {
    var fluxo = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
    video.srcObject = fluxo; video.muted = true; video.setAttribute('playsinline', '');
    try { await video.play(); } catch (e) { fluxo.getTracks().forEach(function (t) { t.stop(); }); video.srcObject = null; throw e; }
    var det = null;
    if ('BarcodeDetector' in window) { try { det = new window.BarcodeDetector({ formats: ['qr_code'] }); } catch (e) { det = null; } }
    var tela = document.createElement('canvas'), ctx = tela.getContext('2d', { willReadFrequently: true });
    var vivo = true, tick = 0, ESCALAS = [720, 520, 960], timer = 0;
    function entrega(t) { if (!vivo || !t) return false; var r = aoLer(t); if (r !== false) { para(); return true; } return false; }
    async function laco() {
      if (!vivo) return;
      try {
        if (video.readyState >= 2 && video.videoWidth) {
          var lido = null;
          if (det) { try { var r = await det.detect(video); if (r && r.length) lido = r[0].rawValue; } catch (e) { /* tenta o leitor do jogo */ } }
          if (!lido && vivo) {
            var vw = video.videoWidth, vh = video.videoHeight, w = Math.min(ESCALAS[tick++ % ESCALAS.length], vw), h = Math.round(vh * w / vw);
            tela.width = w; tela.height = h; ctx.drawImage(video, 0, 0, w, h);
            lido = decodifica(ctx.getImageData(0, 0, w, h));
          }
          if (lido && entrega(lido)) return;
        }
      } catch (e) { /* quadro ruim, segue */ }
      if (vivo) timer = setTimeout(laco, 80);
    }
    function para() {
      vivo = false; clearTimeout(timer);
      fluxo.getTracks().forEach(function (t) { t.stop(); });
      video.srcObject = null;
    }
    timer = setTimeout(laco, 200);
    return { para: para };
  }

  window.LEITOR = { motivo: motivo, disponivel: function () { return motivo() === ''; }, erro: erroCamera, camera: camera, decodifica: decodifica, decodificaMatriz: decodificaMatriz };
})();
