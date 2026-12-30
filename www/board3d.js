/* Encasquetei · tabuleiro em 8, desenhado em canvas e visto em 2D, 2,5D ou 3D.
   A trilha é uma espiral de 131 casas (0 a 130) que contorna os dois lobos do 8 e entra para o centro:
   a cor vai do amarelo da borda ao roxo do miolo, então a cor sempre diz o quanto falta.
   Projeção própria (giro, inclinação, zoom, pan, câmera que segue o peão). Cores só dos tokens do styles.css. */
(function () {
  'use strict';

  /* ---------- geometria do 8 ---------- */
  var LOBE_R = 46;      // raio de cada lobo
  var LOBE_Y = 28;      // distância do centro de cada lobo ao meio do 8
  var SMOOTH = 22;      // suavização da cintura
  var PITCH = 6;        // distância entre centros de casas ao longo da trilha
  var LANE = 6.4;       // distância entre as voltas da espiral
  var TOTAL = 130;
  var TILE_H = 3.6;
  var SLAB_H = 5;
  var MARGIN = 9;

  var CATS = ['Pessoa', 'Lugar', 'Coisa', 'Ano', 'Digital'];

  var VIEWS = {
    flat: { pitch: Math.PI / 2, off: 0 },
    tilt: { pitch: (52 * Math.PI) / 180, off: 0 },
    iso: { pitch: (38 * Math.PI) / 180, off: (38 * Math.PI) / 180 }
  };

  function sd(x, y) {
    var a = Math.hypot(x, y + LOBE_Y) - LOBE_R;
    var b = Math.hypot(x, y - LOBE_Y) - LOBE_R;
    var h = Math.max(SMOOTH - Math.abs(a - b), 0) / SMOOTH;
    return Math.min(a, b) - h * h * SMOOTH * 0.25;
  }

  // ponto do contorno a "d" unidades para dentro, na direção phi (0 = para cima, sentido horário)
  function hit(phi, d) {
    var dx = Math.sin(phi), dy = -Math.cos(phi);
    var lo = 0, hi = LOBE_R + LOBE_Y + 40;
    for (var i = 0; i < 38; i++) {
      var m = (lo + hi) / 2;
      if (sd(dx * m, dy * m) < -d) lo = m; else hi = m;
    }
    return [dx * lo, dy * lo];
  }

  function buildGeometry() {
    var d0 = LANE * 0.5;
    var cells = [];
    var phi = 0, prev = null, len = 0, next = PITCH;
    while (cells.length <= TOTAL && phi < 60) {
      var d = d0 + (LANE * phi) / (Math.PI * 2);
      var p = hit(phi, d);
      if (!prev) {
        cells.push({ x: p[0], y: p[1], d: d, phi: phi });
      } else {
        len += Math.hypot(p[0] - prev[0], p[1] - prev[1]);
        if (len >= next) { cells.push({ x: p[0], y: p[1], d: d, phi: phi }); next += PITCH; }
      }
      prev = p;
      phi += 0.0014;
    }
    var n = cells.length;
    var hl = PITCH * 0.45, hw = LANE * 0.45;
    cells.forEach(function (c, i) {
      var a = cells[Math.max(0, i - 1)], b = cells[Math.min(n - 1, i + 1)];
      var tx = b.x - a.x, ty = b.y - a.y;
      var l = Math.hypot(tx, ty) || 1;
      tx /= l; ty /= l;
      var nx = -ty, ny = tx;
      c.tx = tx; c.ty = ty;
      c.pts = [
        [c.x - tx * hl - nx * hw, c.y - ty * hl - ny * hw],
        [c.x + tx * hl - nx * hw, c.y + ty * hl - ny * hw],
        [c.x + tx * hl + nx * hw, c.y + ty * hl + ny * hw],
        [c.x - tx * hl + nx * hw, c.y - ty * hl + ny * hw]
      ];
    });
    var phiEnd = cells[n - 1].phi;
    var outer = [], inner = [], steps = 220;
    var minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9;
    for (var k = 0; k < steps; k++) {
      var th = (k / steps) * Math.PI * 2;
      var po = hit(th, -LANE * 0.6);
      outer.push(po);
      minX = Math.min(minX, po[0]); maxX = Math.max(maxX, po[0]);
      minY = Math.min(minY, po[1]); maxY = Math.max(maxY, po[1]);
      var kmax = Math.max(0, Math.floor((phiEnd - th) / (Math.PI * 2)));
      var depth = d0 + (LANE * (th + kmax * Math.PI * 2)) / (Math.PI * 2) + LANE * 0.58;
      inner.push(hit(th, depth));
    }
    var lobes = [-1, 1].map(function (sgn) {
      var best = { x: 0, y: sgn * LOBE_Y, r: 0 };
      for (var gx = -16; gx <= 16; gx += 1) {
        for (var gy = -16; gy <= 16; gy += 1) {
          var px = gx, py = sgn * LOBE_Y + gy, r = 1e9;
          for (var q = 0; q < inner.length; q++) r = Math.min(r, Math.hypot(inner[q][0] - px, inner[q][1] - py));
          // dentro do miolo?
          if (sd(px, py) > -d0 * 2) continue;
          // evita a casa final, que fica dentro do miolo
          for (var cI = Math.max(0, n - 8); cI < n; cI++) r = Math.min(r, Math.hypot(cells[cI].x - px, cells[cI].y - py) - PITCH * 0.6);
          if (r > best.r) best = { x: px, y: py, r: r };
        }
      }
      return best;
    });
    return {
      cells: cells, outer: outer, inner: inner, dEnd: cells[n - 1].d, lobes: lobes,
      hx: Math.max(Math.abs(minX), maxX) + MARGIN,
      hy: Math.max(Math.abs(minY), maxY) + MARGIN
    };
  }

  var GEO = buildGeometry();
  var CELLS = GEO.cells;

  function slabPolygon() {
    var hx = GEO.hx, hy = GEO.hy, r = 14, pts = [];
    var corners = [[hx - r, -hy + r, -90], [hx - r, hy - r, 0], [-hx + r, hy - r, 90], [-hx + r, -hy + r, 180]];
    corners.forEach(function (c) {
      for (var i = 0; i <= 8; i++) {
        var a = ((c[2] + (i / 8) * 90) * Math.PI) / 180;
        pts.push([c[0] + Math.cos(a) * r, c[1] + Math.sin(a) * r]);
      }
    });
    return pts;
  }
  var SLAB = slabPolygon();

  function cellXY(i) {
    var c = CELLS[Math.max(0, Math.min(TOTAL, i))];
    return { x: c.x, y: c.y };
  }

  function posXY(p) {
    var a = Math.max(0, Math.min(TOTAL, p));
    var i = Math.floor(a), f = a - i;
    var A = cellXY(i);
    if (f < 0.0001 || i >= TOTAL) return A;
    var B = cellXY(i + 1);
    return { x: A.x + (B.x - A.x) * f, y: A.y + (B.y - A.y) * f };
  }

  /* ---------- cor ---------- */
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function rad(d) { return (d * Math.PI) / 180; }

  function parseOk(s) {
    var m = /oklch\(\s*([\d.]+)(%?)\s+([\d.]+)\s+(-?[\d.]+)(?:\s*\/\s*([\d.]+)(%?))?/.exec(s || '');
    if (!m) return { L: 0.5, C: 0, h: 0, a: 1 };
    var L = parseFloat(m[1]);
    if (m[2] === '%' || L > 1) L /= 100;
    var a = m[5] == null ? 1 : parseFloat(m[5]) / (m[6] === '%' ? 100 : 1);
    return { L: L, C: parseFloat(m[3]), h: parseFloat(m[4]), a: a };
  }

  function okToRgb(L, C, h) {
    var a = C * Math.cos(rad(h)), b = C * Math.sin(rad(h));
    var l_ = L + 0.3963377774 * a + 0.2158037573 * b;
    var m_ = L - 0.1055613458 * a - 0.0638541728 * b;
    var s_ = L - 0.0894841775 * a - 1.291485548 * b;
    var l = l_ * l_ * l_, m = m_ * m_ * m_, s = s_ * s_ * s_;
    var r = 4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s;
    var g = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s;
    var bb = -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s;
    var f = function (x) {
      x = clamp(x, 0, 1);
      return Math.round((x <= 0.0031308 ? 12.92 * x : 1.055 * Math.pow(x, 1 / 2.4) - 0.055) * 255);
    };
    return [f(r), f(g), f(bb)];
  }

  function css(o, dL, dC) {
    var rgb = okToRgb(clamp(o.L + (dL || 0), 0, 1), Math.max(0, o.C + (dC || 0)), o.h);
    return o.a < 1 ? 'rgba(' + rgb[0] + ',' + rgb[1] + ',' + rgb[2] + ',' + o.a + ')' : 'rgb(' + rgb[0] + ',' + rgb[1] + ',' + rgb[2] + ')';
  }

  function Board3D(canvas, opts) {
    opts = opts || {};
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.bonus = opts.bonus || new Set();
    this.blue = opts.blue || new Set();
    this.total = opts.total || TOTAL;
    this.autoSpin = !!opts.autoSpin;
    this.onFollowChange = opts.onFollowChange || function () {};
    this.onViewChange = opts.onViewChange || function () {};
    this.w = 320;
    this.h = 320;
    this.dpr = 1;
    this.players = [];
    this.activeId = null;
    this.focusId = null;
    this.category = null;
    this.follow = false;
    this.userMoved = false;
    this.view = this.autoSpin ? 'iso' : 'tilt';
    this.baseYaw = 0;
    this.t = 0;
    this.last = 0;
    this.raf = 0;
    this.visible = true;
    this.pointers = new Map();
    this.pinch = 0;
    this.motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    var v = VIEWS[this.view];
    this.cam = { x: 0, y: 0, scale: 3, yaw: 0, pitch: v.pitch };
    this.tgt = { x: 0, y: 0, scale: 3, yaw: 0, pitch: v.pitch };
    this.readTheme();
    this.measure();
    this.baseYaw = this.wantedBaseYaw();
    this.cam.yaw = this.tgt.yaw = this.baseYaw + v.off;
    this.yaw0 = this.tgt.yaw;
    // tela larga: começa mostrando o tabuleiro inteiro; tela estreita: segue o peão de perto
    this.follow = !this.autoSpin && this.w < 700;
    this.bind();
    this.resize(true);
    if (this.follow) this.snapToFocus(); else this.fit(true);
    this.onFollowChange(this.follow);
    this.start();
  }

  Board3D.prototype.readTheme = function () {
    var cs = getComputedStyle(document.documentElement);
    var g = function (n) { return cs.getPropertyValue(n).trim(); };
    var P = parseOk;
    this.th = {
      stage: css(P(g('--board-stage'))),
      felt: css(P(g('--board-felt'))), feltSide: css(P(g('--board-felt-side'))),
      feltSideB: css(P(g('--board-felt-side'), 0), -0.06),
      bed: css(P(g('--board-bed'))), line: css(P(g('--board-line'))),
      cream: P(g('--board-cream')), creamTop: css(P(g('--board-cream'))),
      creamText: css(P(g('--board-cream-ink'))),
      blue: P(g('--board-blue')),
      disc: P(g('--board-disc')), discText: css(P(g('--board-disc-ink'))),
      ink: css(P(g('--board-ink'))), paper: css(P(g('--board-label'))),
      accent: css(P(g('--board-hint'))),
      shadow: css(P(g('--board-shadow'))),
      display: g('--font-display') || 'sans-serif',
      body: g('--font-body') || 'sans-serif'
    };
    this.ramp = [1, 2, 3, 4, 5].map(function (i) { return P(g('--ramp-' + i)); });
    for (var i = 1; i < this.ramp.length; i++) {
      while (this.ramp[i].h > this.ramp[i - 1].h + 180) this.ramp[i].h -= 360;
      while (this.ramp[i].h < this.ramp[i - 1].h - 180) this.ramp[i].h += 360;
    }
    this.pawns = [];
    for (var k = 1; k <= 6; k++) {
      var c = P(g('--color-pawn-' + k));
      this.pawns.push({ fill: css(c), edge: c.L > 0.6 ? this.th.ink : this.th.paper, text: c.L > 0.6 ? this.th.ink : this.th.paper });
    }
    this.buildPalette();
  };

  Board3D.prototype.rampAt = function (t) {
    var r = this.ramp, x = clamp(t, 0, 1) * (r.length - 1);
    var i = Math.min(r.length - 2, Math.floor(x)), f = x - i;
    var a = r[i], b = r[i + 1];
    return { L: a.L + (b.L - a.L) * f, C: a.C + (b.C - a.C) * f, h: a.h + (b.h - a.h) * f, a: 1 };
  };

  Board3D.prototype.buildPalette = function () {
    var self = this, th = this.th;
    this.pal = [];
    for (var i = 0; i <= TOTAL; i++) {
      var t = i / TOTAL;
      var o = this.rampAt(t);
      var kind = 'tile';
      if (i === 0) kind = 'start';
      else if (i === this.total) kind = 'finish';
      else if (this.bonus.has(i)) kind = 'bonus';
      else if (this.blue.has(i)) kind = 'blue';
      var base = kind === 'bonus' ? th.cream : kind === 'blue' ? th.blue : kind === 'start' ? th.cream : kind === 'finish' ? th.cream : o;
      var lightText = base.L < 0.6;
      this.pal.push({
        kind: kind,
        top: css(base),
        sideA: css(base, -0.15, -0.02),
        sideB: css(base, -0.24, -0.02),
        text: kind === 'bonus' ? th.creamText : (lightText ? th.paper : th.ink),
        ring: css(o)
      });
    }
  };

  Board3D.prototype.measure = function () {
    var host = this.canvas.parentElement || this.canvas;
    this.w = Math.max(1, Math.round(host.clientWidth));
    this.h = Math.max(1, Math.round(host.clientHeight));
  };

  Board3D.prototype.wantedBaseYaw = function () {
    return this.w > this.h * 1.12 ? Math.PI / 2 : 0;
  };

  Board3D.prototype.bind = function () {
    var self = this;
    var c = this.canvas;
    this.ro = new ResizeObserver(function () { self.resize(false); });
    this.ro.observe(c.parentElement || c);
    this.io = new IntersectionObserver(function (e) {
      self.visible = e[0].isIntersecting;
      if (self.visible) self.start(); else self.stop();
    });
    this.io.observe(c);
    this.onVis = function () { if (document.hidden) self.stop(); else if (self.visible) self.start(); };
    document.addEventListener('visibilitychange', this.onVis);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { self.readTheme(); });

    c.addEventListener('pointerdown', function (e) {
      if (self.autoSpin) return;
      c.setPointerCapture(e.pointerId);
      self.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (self.pointers.size === 2) self.pinch = self.pointerDistance();
    });
    c.addEventListener('pointermove', function (e) {
      var p = self.pointers.get(e.pointerId);
      if (!p) return;
      var dx = e.clientX - p.x, dy = e.clientY - p.y;
      p.x = e.clientX; p.y = e.clientY;
      if (self.pointers.size === 2) {
        var d = self.pointerDistance();
        if (self.pinch > 0 && d > 0) self.zoomBy(d / self.pinch);
        self.pinch = d;
      } else {
        self.panScreen(dx, dy);
      }
    });
    var up = function (e) { self.pointers.delete(e.pointerId); self.pinch = 0; };
    c.addEventListener('pointerup', up);
    c.addEventListener('pointercancel', up);
    c.addEventListener('wheel', function (e) {
      if (self.autoSpin) return;
      e.preventDefault();
      self.zoomBy(Math.exp(-e.deltaY * 0.0014));
    }, { passive: false });
    c.addEventListener('keydown', function (e) {
      if (self.autoSpin) return;
      var s = self.tgt.scale * 4;
      var k = e.key;
      if (k === 'ArrowLeft') self.panScreen(s, 0);
      else if (k === 'ArrowRight') self.panScreen(-s, 0);
      else if (k === 'ArrowUp') self.panScreen(0, s);
      else if (k === 'ArrowDown') self.panScreen(0, -s);
      else if (k === '+' || k === '=') self.zoomBy(1.2);
      else if (k === '-' || k === '_') self.zoomBy(1 / 1.2);
      else if (k === '[') self.rotate(-45);
      else if (k === ']') self.rotate(45);
      else if (k === '0') self.fit(false);
      else if (k === 'f' || k === 'F') self.setFollow(true);
      else return;
      e.preventDefault();
    });
  };

  Board3D.prototype.pointerDistance = function () {
    var a = Array.from(this.pointers.values());
    if (a.length < 2) return 0;
    return Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y);
  };

  Board3D.prototype.destroy = function () {
    this.stop();
    if (this.ro) this.ro.disconnect();
    if (this.io) this.io.disconnect();
    document.removeEventListener('visibilitychange', this.onVis);
  };

  Board3D.prototype.start = function () {
    if (this.raf) return;
    var self = this;
    this.last = 0;
    var loop = function (ts) {
      self.raf = requestAnimationFrame(loop);
      var dt = self.last ? Math.min(0.05, (ts - self.last) / 1000) : 0.016;
      self.last = ts;
      self.tick(dt);
      self.draw();
    };
    this.raf = requestAnimationFrame(loop);
  };

  Board3D.prototype.stop = function () {
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
  };

  Board3D.prototype.resize = function (force) {
    var ow = this.w, oh = this.h;
    this.measure();
    var dpr = Math.min(2, window.devicePixelRatio || 1);
    if (!force && this.w === ow && this.h === oh && dpr === this.dpr && this.canvas.width) return;
    var wasTiny = ow < 50 || oh < 50;
    this.dpr = dpr;
    this.canvas.width = Math.round(this.w * dpr);
    this.canvas.height = Math.round(this.h * dpr);
    this.canvas.style.width = this.w + 'px';
    this.canvas.style.height = this.h + 'px';
    var nb = this.wantedBaseYaw();
    if (nb !== this.baseYaw) {
      var delta = nb - this.baseYaw;
      this.baseYaw = nb;
      this.tgt.yaw += delta;
      this.yaw0 += delta;
      if (wasTiny) this.cam.yaw = this.tgt.yaw;
    }
    if (this.autoSpin) this.fit(true);
    else if (wasTiny && this.w >= 50 && this.h >= 50) { if (this.follow) this.snapToFocus(); else this.fit(true); }
    else if (!this.follow && !this.userMoved) this.refit(true);
    else this.tgt.scale = clamp(this.tgt.scale, this.minScale(), this.maxScale());
  };

  Board3D.prototype.refit = function (snap) {
    if (this.follow || this.userMoved || this.autoSpin) return;
    this.tgt.x = 0;
    this.tgt.y = 0;
    this.tgt.scale = this.fitScale(this.tgt.yaw, this.tgt.pitch);
    if (snap) { this.cam.x = 0; this.cam.y = 0; this.cam.scale = this.tgt.scale; }
  };

  /* ---------- API ---------- */

  Board3D.prototype.setPlayers = function (list, activeId) {
    var self = this;
    var prev = {};
    var first = this.players.length === 0;
    this.players.forEach(function (p) { prev[p.id] = p; });
    var moved = null;
    this.players = list.map(function (p) {
      var o = prev[p.id];
      var item = { id: p.id, name: p.name, colorIdx: p.colorIdx, target: p.pos, disp: o ? o.disp : p.pos };
      if (o && o.target !== p.pos) moved = p.id;
      if (self.motion.matches) item.disp = p.pos;
      return item;
    });
    this.activeId = activeId == null ? null : activeId;
    this.focusId = moved != null ? moved : this.activeId;
    this.canvas.setAttribute('aria-label', this.summary());
    if (first && !this.autoSpin && this.follow) this.snapToFocus();
  };

  Board3D.prototype.setCategory = function (name) { this.category = name; };

  Board3D.prototype.summary = function () {
    var txt = 'Tabuleiro em forma de 8 com 131 casas, em visão ' + ({ flat: '2D', tilt: '2,5D', iso: '3D' }[this.view]) + '. ';
    txt += this.players.map(function (p) { return p.name + ' na casa ' + p.target; }).join('; ') + '. ';
    txt += 'Arraste para mover, role para aproximar, colchetes giram, zero mostra tudo, F segue o jogador.';
    return txt;
  };

  Board3D.prototype.nearestYaw = function (y) {
    var full = Math.PI * 2;
    return y + Math.round((this.tgt.yaw - y) / full) * full;
  };

  Board3D.prototype.setView = function (name) {
    if (!VIEWS[name]) return;
    this.view = name;
    this.tgt.yaw = this.nearestYaw(this.baseYaw + VIEWS[name].off);
    this.tgt.pitch = VIEWS[name].pitch;
    if (!this.follow) {
      if (this.userMoved) this.tgt.scale = clamp(this.tgt.scale, this.minScale(), this.maxScale());
      else this.refit(false);
    }
    this.onViewChange(name);
    this.canvas.setAttribute('aria-label', this.summary());
  };

  Board3D.prototype.rotate = function (deg) { this.tgt.yaw += rad(deg); this.refit(false); };

  Board3D.prototype.zoomBy = function (f) {
    this.userMoved = true;
    this.tgt.scale = clamp(this.tgt.scale * f, this.minScale(), this.maxScale());
  };

  Board3D.prototype.setFollow = function (on) {
    this.follow = on;
    if (on) this.tgt.scale = clamp(Math.max(this.tgt.scale, this.defaultScale() * 0.8), this.minScale(), this.maxScale());
    this.onFollowChange(on);
  };

  Board3D.prototype.fit = function (snap) {
    if (!this.autoSpin && this.follow) this.setFollow(false);
    this.userMoved = false;
    this.tgt.x = 0;
    this.tgt.y = 0;
    this.tgt.scale = this.autoSpin ? this.sweepScale() : this.fitScale(this.tgt.yaw, this.tgt.pitch);
    if (snap) { this.cam.x = 0; this.cam.y = 0; this.cam.scale = this.tgt.scale; }
  };

  Board3D.prototype.snapToFocus = function () {
    this.tgt.scale = this.defaultScale();
    this.cam.scale = this.tgt.scale;
    var f = this.focusPos();
    this.tgt.x = this.cam.x = f.x;
    this.tgt.y = this.cam.y = f.y;
  };

  Board3D.prototype.focusPos = function () {
    var id = this.focusId != null ? this.focusId : this.activeId;
    var p = this.players.filter(function (q) { return q.id === id; })[0] || this.players[0];
    return posXY(p ? p.disp : 0);
  };

  Board3D.prototype.defaultScale = function () {
    return clamp(Math.max(this.w / (PITCH * 15), 4.8), this.minScale(), this.maxScale());
  };

  Board3D.prototype.topPad = function () { return this.autoSpin ? 0 : 22; };

  Board3D.prototype.fitScale = function (yaw, pitch) {
    var hw = GEO.hx, hd = GEO.hy;
    var cy = Math.cos(yaw), sy = Math.sin(yaw), sp = Math.sin(pitch), cp = Math.cos(pitch);
    var minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9;
    [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]].forEach(function (q) {
      [0, -SLAB_H, 16].forEach(function (z) {
        var rx = q[0] * cy - q[1] * sy;
        var ry = q[0] * sy + q[1] * cy;
        var syy = ry * sp - z * cp;
        minX = Math.min(minX, rx); maxX = Math.max(maxX, rx);
        minY = Math.min(minY, syy); maxY = Math.max(maxY, syy);
      });
    });
    // com o canvas escondido (altura 0) a conta dá negativa; nunca devolve escala menor que 0,5
    return Math.max(0.5, Math.min((this.w * 0.95) / (maxX - minX), (this.h * 0.95 - this.topPad() * 2) / (maxY - minY)));
  };

  Board3D.prototype.sweepScale = function () {
    var s = 1e9, self = this;
    [-0.6, -0.3, 0, 0.3, 0.6].forEach(function (d) { s = Math.min(s, self.fitScale(self.yaw0 + d, self.tgt.pitch)); });
    return s;
  };

  Board3D.prototype.minScale = function () { return this.fitScale(this.tgt.yaw, this.tgt.pitch) * 0.85; };
  Board3D.prototype.maxScale = function () { return 18; };

  Board3D.prototype.panScreen = function (dx, dy) {
    var m = this.matrix(this.cam);
    var rx = dx / m.scale;
    var ry = dy / (m.scale * Math.max(m.sp, 0.3));
    var wx = rx * m.cy + ry * m.sy;
    var wy = -rx * m.sy + ry * m.cy;
    if (this.follow) this.setFollow(false);
    this.userMoved = true;
    this.tgt.x -= wx;
    this.tgt.y -= wy;
    this.cam.x = this.tgt.x;
    this.cam.y = this.tgt.y;
  };

  /* ---------- simulação ---------- */

  Board3D.prototype.tick = function (dt) {
    var self = this;
    this.t += dt;
    var reduce = this.motion.matches;
    this.players.forEach(function (p) {
      var diff = p.target - p.disp;
      if (Math.abs(diff) < 0.001) { p.disp = p.target; return; }
      if (reduce) { p.disp = p.target; return; }
      var speed = Math.max(9, Math.abs(diff) / 1.6);
      var step = speed * dt;
      p.disp = Math.abs(diff) <= step ? p.target : p.disp + Math.sign(diff) * step;
    });

    if (this.autoSpin && !reduce) this.tgt.yaw = this.yaw0 + 0.5 * Math.sin(this.t * 0.38);

    if (this.follow && !this.autoSpin) {
      var f = this.focusPos();
      this.tgt.x = f.x;
      this.tgt.y = f.y;
    }

    var a = reduce ? 1 : 1 - Math.exp(-dt * 7);
    var c = this.cam, t = this.tgt;
    c.x += (t.x - c.x) * a;
    c.y += (t.y - c.y) * a;
    c.scale += (t.scale - c.scale) * a;
    c.yaw += (t.yaw - c.yaw) * a;
    c.pitch += (t.pitch - c.pitch) * a;
  };

  /* ---------- projeção ---------- */

  Board3D.prototype.matrix = function (cam) {
    return {
      cy: Math.cos(cam.yaw), sy: Math.sin(cam.yaw),
      sp: Math.sin(cam.pitch), cp: Math.cos(cam.pitch),
      scale: cam.scale, ox: this.w / 2, oy: this.h / 2 + this.topPad(), cx: cam.x, cz: cam.y
    };
  };

  Board3D.prototype.proj = function (x, y, z) {
    var m = this.m;
    var dx = x - m.cx, dy = y - m.cz;
    var rx = dx * m.cy - dy * m.sy;
    var ry = dx * m.sy + dy * m.cy;
    return [m.ox + rx * m.scale, m.oy + ry * m.scale * m.sp - z * m.scale * m.cp];
  };

  Board3D.prototype.depth = function (x, y) {
    var m = this.m;
    return (x - m.cx) * m.sy + (y - m.cz) * m.cy;
  };

  Board3D.prototype.poly = function (pts, fill, stroke, lw) {
    var ctx = this.ctx;
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (var i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
    ctx.closePath();
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw || 1; ctx.lineJoin = 'round'; ctx.stroke(); }
  };

  // prisma sobre um polígono do chão; devolve o polígono do topo já projetado
  Board3D.prototype.prism = function (pts, z0, z1, top, sideA, sideB, edge, edgeW) {
    var m = this.m, P = this, n = pts.length;
    var cx = 0, cy = 0;
    pts.forEach(function (p) { cx += p[0]; cy += p[1]; });
    cx /= n; cy /= n;
    if (m.cp > 0.03 && z1 > z0) {
      var faces = [];
      for (var j = 0; j < n; j++) {
        var a = pts[j], b = pts[(j + 1) % n];
        var ox = (a[0] + b[0]) / 2 - cx, oy = (a[1] + b[1]) / 2 - cy;
        var l = Math.hypot(ox, oy) || 1;
        ox /= l; oy /= l;
        var vis = ox * m.sy + oy * m.cy;
        if (vis <= 0.001) continue;
        var side = ox * m.cy - oy * m.sy;
        faces.push({ a: a, b: b, col: side > 0 ? sideB : sideA, v: vis });
      }
      faces.forEach(function (f) {
        P.poly([P.proj(f.a[0], f.a[1], z0), P.proj(f.b[0], f.b[1], z0), P.proj(f.b[0], f.b[1], z1), P.proj(f.a[0], f.a[1], z1)], f.col, edge, edgeW || 1);
      });
    }
    var topPts = pts.map(function (p) { return P.proj(p[0], p[1], z1); });
    this.poly(topPts, top, edge, edgeW || 1);
    return topPts;
  };

  // texto deitado sobre o tabuleiro: fica de pé para quem olha e se achata com a inclinação
  Board3D.prototype.flat = function (text, wx, wy, size, color, weight, family, ox, oy) {
    var m = this.m, ctx = this.ctx;
    if (size * m.scale < 5.5) return;
    var p = this.proj(wx, wy, 0.05);
    p[0] += (ox || 0) * m.scale;
    p[1] += (oy || 0) * m.scale * Math.max(m.sp, 0.12);
    ctx.save();
    ctx.setTransform(this.dpr * m.scale, 0, 0, this.dpr * m.scale * Math.max(m.sp, 0.12), p[0] * this.dpr, p[1] * this.dpr);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = color;
    ctx.font = (weight || 800) + ' ' + size + 'px ' + (family || this.th.display);
    ctx.fillText(text, 0, 0);
    ctx.restore();
  };

  Board3D.prototype.flatDisc = function (wx, wy, r, fill, stroke, lw) {
    var m = this.m, ctx = this.ctx;
    var p = this.proj(wx, wy, 0.05);
    ctx.save();
    ctx.setTransform(this.dpr * m.scale, 0, 0, this.dpr * m.scale * Math.max(m.sp, 0.12), p[0] * this.dpr, p[1] * this.dpr);
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fillStyle = fill;
    ctx.fill();
    if (stroke) { ctx.lineWidth = lw || 0.5; ctx.strokeStyle = stroke; ctx.stroke(); }
    ctx.restore();
  };

  /* ---------- desenho ---------- */

  Board3D.prototype.draw = function () {
    if (this.w < 50 || this.h < 50) return; // escondido: nada para desenhar
    var ctx = this.ctx, th = this.th, self = this;
    this.m = this.matrix(this.cam);
    var m = this.m;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.fillStyle = th.stage;
    ctx.fillRect(0, 0, this.w, this.h);

    // base verde
    this.prism(SLAB, -SLAB_H, 0, th.felt, th.feltSide, th.feltSideB, th.stage, 1);

    // leito escuro da trilha e miolo verde
    this.poly(GEO.outer.map(function (p) { return self.proj(p[0], p[1], 0); }), th.bed, th.line, Math.max(1, m.scale * 0.3));
    this.poly(GEO.inner.map(function (p) { return self.proj(p[0], p[1], 0); }), th.felt, th.line, Math.max(1, m.scale * 0.3));

    this.drawCentre();

    var act = this.players.filter(function (p) { return p.id === self.activeId; })[0];
    var activeCell = act ? Math.round(act.disp) : -1;

    var items = [];
    for (var i = 0; i <= this.total; i++) {
      items.push({ d: this.depth(CELLS[i].x, CELLS[i].y), type: 't', i: i });
    }

    var groups = {};
    this.players.forEach(function (p) {
      var cell = Math.round(p.disp);
      (groups[cell] = groups[cell] || []).push(p);
    });
    Object.keys(groups).forEach(function (cell) {
      var g = groups[cell];
      g.forEach(function (p, k) {
        var base = posXY(p.disp);
        var ox = 0, oy = 0;
        if (g.length > 1) {
          var ang = (k / g.length) * Math.PI * 2 - Math.PI / 2;
          var rr = g.length <= 3 ? 2.2 : 3;
          ox = Math.cos(ang) * rr;
          oy = Math.sin(ang) * rr;
        }
        items.push({ d: self.depth(base.x + ox, base.y + oy) + 0.8, type: 'p', p: p, x: base.x + ox, y: base.y + oy, k: g.length > 3 ? 0.72 : g.length > 1 ? 0.86 : 1 });
      });
    });

    items.sort(function (a, b) { return a.d - b.d; });
    items.forEach(function (it) {
      if (it.type === 't') self.drawTile(it.i, activeCell);
      else self.drawPawn(it);
    });
  };

  Board3D.prototype.drawCentre = function () {
    var th = this.th;
    var top = GEO.lobes[0], bot = GEO.lobes[1];
    // um lobo leva o nome do jogo, o outro as cinco categorias; o lobo com mais folga fica com as categorias
    if (top.r > bot.r) { var tmp = top; top = bot; bot = tmp; }
    var c = top.r;
    // o nome (de <html data-nome>) vai em duas linhas sob o 8, partido ao meio
    var nome = (document.documentElement.dataset.nome || 'Encasquetei').toUpperCase();
    var corte = Math.floor(nome.length / 2);
    this.flat('8', top.x, top.y, c * 0.9, th.accent, 800, null, 0, -c * 0.42);
    this.flat(nome.slice(0, corte), top.x, top.y, c * 0.3, th.paper, 800, null, 0, c * 0.2);
    this.flat(nome.slice(corte), top.x, top.y, c * 0.3, th.paper, 800, null, 0, c * 0.5);
    var ring = bot.r * 0.52, r = bot.r * 0.29;
    for (var k = 0; k < CATS.length; k++) {
      var a = -Math.PI / 2 + (k / CATS.length) * Math.PI * 2;
      var ox = Math.cos(a) * ring, oy = Math.sin(a) * ring;
      var on = this.category === CATS[k];
      // os discos ficam no chão do lobo, em coordenadas do mundo
      var wx = bot.x, wy = bot.y;
      var m = this.m;
      var cyaw = m.cy, syaw = m.sy;
      // leva o deslocamento "de tela" (ox, oy) para o mundo
      var dwx = ox * cyaw + oy * syaw, dwy = -ox * syaw + oy * cyaw;
      this.flatDisc(wx + dwx, wy + dwy, on ? r * 1.12 : r, on ? th.accent : css(th.disc), on ? th.paper : th.line, on ? 0.9 : 0.5);
      this.flat(CATS[k], wx + dwx, wy + dwy, r * 0.5, th.discText, 800);
    }
    var s = CELLS[0], m2 = this.m;
    var sl = Math.hypot(s.x, s.y) || 1;
    var odx = ((s.x / sl) * m2.cy - (s.y / sl) * m2.sy), ody = ((s.x / sl) * m2.sy + (s.y / sl) * m2.cy) * Math.max(m2.sp, 0.2);
    var ol = Math.hypot(odx, ody) || 1;
    this.flat('INÍCIO', s.x, s.y, 3.6, th.paper, 800, null, (odx / ol) * 10, (ody / ol) * 10 / Math.max(m2.sp, 0.2));
  };

  Board3D.prototype.tileHeight = function (i, kind, active) {
    var h = TILE_H;
    if (kind === 'bonus' || kind === 'blue') h += 1.6;
    if (kind === 'finish') h += 10;
    if (active) h += 2.2;
    return h;
  };

  Board3D.prototype.drawTile = function (i, activeCell) {
    var th = this.th, m = this.m, ctx = this.ctx;
    var cell = CELLS[i], pal = this.pal[i];
    var kind = pal.kind;
    var active = i === activeCell;
    var z1 = this.tileHeight(i, kind, active);
    var c = this.prism(cell.pts, 0, z1, pal.top, pal.sideA, pal.sideB, th.bed, Math.max(0.8, m.scale * 0.14));

    if (kind === 'finish') this.checker(c);
    if (active) this.poly(c, null, th.paper, Math.max(2, m.scale * 0.55));

    var cx = (c[0][0] + c[1][0] + c[2][0] + c[3][0]) / 4;
    var cy = (c[0][1] + c[1][1] + c[2][1] + c[3][1]) / 4;
    var px = PITCH * m.scale;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = pal.text;

    if (kind === 'finish') {
      if (px > 20) {
        var fs = clamp(px * 0.34, 9, 26);
        ctx.font = '800 ' + fs + 'px ' + th.display;
        var lw = ctx.measureText('FIM').width;
        ctx.fillStyle = th.paper;
        ctx.fillRect(cx - lw / 2 - 3, cy - fs * 0.62, lw + 6, fs * 1.24);
        ctx.fillStyle = th.ink;
        ctx.fillText('FIM', cx, cy + 1);
      }
      return;
    }
    var tenth = i % 10 === 0;
    if (px < 15 && !tenth) return;
    if (px < 15 && tenth) {
      ctx.font = '800 ' + clamp(px * 0.62, 8, 14) + 'px ' + th.display;
      ctx.fillText(String(i), cx, cy);
      return;
    }
    if (kind === 'bonus' || kind === 'blue') {
      ctx.font = '800 ' + clamp(px * 0.5, 9, 36) + 'px ' + th.display;
      ctx.fillText(kind === 'bonus' ? '?' : 'A', cx, cy + px * 0.04);
      if (px > 30) {
        ctx.font = '700 ' + clamp(px * 0.19, 7, 12) + 'px ' + th.body;
        ctx.fillText(String(i), cx, cy - px * 0.34);
      }
    } else {
      ctx.font = '800 ' + clamp(px * 0.4, 8, 28) + 'px ' + th.display;
      ctx.fillText(String(i), cx, cy + px * 0.02);
    }
  };

  Board3D.prototype.checker = function (c) {
    var th = this.th;
    var N = 3;
    function lerp(p, q, t) { return [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]; }
    for (var r = 0; r < N; r++) {
      for (var k = 0; k < N; k++) {
        if ((r + k) % 2 !== 0) continue;
        var t0 = lerp(c[0], c[1], k / N), t1 = lerp(c[0], c[1], (k + 1) / N);
        var b0 = lerp(c[3], c[2], k / N), b1 = lerp(c[3], c[2], (k + 1) / N);
        this.poly([lerp(t0, b0, r / N), lerp(t1, b1, r / N), lerp(t1, b1, (r + 1) / N), lerp(t0, b0, (r + 1) / N)], th.ink, null);
      }
    }
  };

  Board3D.prototype.drawPawn = function (it) {
    var th = this.th, m = this.m, ctx = this.ctx;
    var p = it.p, s = m.scale, kk = it.k || 1;
    var cell = Math.round(p.disp);
    var base = this.tileHeight(cell, this.pal[cell].kind, p.id === this.activeId);
    var hop = 0;
    var moving = Math.abs(p.target - p.disp) > 0.001;
    if (moving) hop = Math.abs(Math.sin((p.disp % 1) * Math.PI)) * 3.4;
    else if (p.id === this.activeId && !this.motion.matches) hop = (Math.sin(this.t * 3.2) + 1) * 0.45;
    var pt = this.proj(it.x, it.y, base);
    var sx = pt[0], sy = pt[1] - hop * s * m.cp;
    var r = 2.9 * s * kk;
    var ry = r * Math.max(m.sp, 0.42);
    var hb = 6 * s * m.cp * kk;
    var pw = this.pawns[p.colorIdx % this.pawns.length];

    ctx.fillStyle = th.shadow;
    ctx.beginPath();
    ctx.ellipse(sx + r * 0.2, pt[1] + ry * 0.3, r * 1.05, ry * 1.05, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.lineWidth = Math.max(1.6, s * 0.34);
    ctx.strokeStyle = pw.edge;
    ctx.lineJoin = 'round';
    ctx.fillStyle = pw.fill;
    if (hb > 1) {
      ctx.beginPath();
      ctx.moveTo(sx - r, sy);
      ctx.lineTo(sx - r * 0.5, sy - hb);
      ctx.lineTo(sx + r * 0.5, sy - hb);
      ctx.lineTo(sx + r, sy);
      ctx.ellipse(sx, sy, r, ry, 0, 0, Math.PI, false);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.ellipse(sx, sy, r, ry, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    var hr = r * 0.84;
    var hy = sy - hb - (hb > 1 ? hr * 0.55 : 0);
    ctx.beginPath();
    ctx.arc(sx, hy, hr, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = pw.text;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '800 ' + clamp(hr * 1.2, 8, 22) + 'px ' + th.display;
    ctx.fillText(String((p.colorIdx % 6) + 1), sx, hy + hr * 0.06);

    if (p.id === this.activeId && s > 2.4) {
      var name = p.name.length > 14 ? p.name.slice(0, 13) + '…' : p.name;
      var fs = clamp(s * 2.1, 10, 15);
      ctx.font = '700 ' + fs + 'px ' + th.body;
      var tw = ctx.measureText(name).width;
      var py = hy - hr - fs * 1.15;
      var bx = sx - tw / 2 - 7, bw = tw + 14, bh = fs * 1.6, by = py - bh / 2;
      ctx.fillStyle = th.paper;
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(bx, by, bw, bh, bh / 2); else ctx.rect(bx, by, bw, bh);
      ctx.fill();
      ctx.fillStyle = th.ink;
      ctx.fillText(name, sx, py + 1);
    }
  };

  window.Board3D = Board3D;
})();
