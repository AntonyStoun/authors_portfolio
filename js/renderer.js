/* ============================================================================
 *  PROTOGONOS — renderer.js
 *  Единый полноэкранный холст: посадка сцен, туманные переходы, живой
 *  Самурай поверх Степи с контактной тенью, дыхание глубины и бумага васи.
 *
 *  Правило: здесь нет DOM и нет чтения пикселей (getImageData) — иначе холст
 *  «портится» (taint) при запуске по file:// и сайт ломается на диске.
 *  ========================================================================== */
(function (PG) {
  'use strict';

  var CFG = PG.config;
  var PAL = CFG.palette;
  var geom = PG.samuraiGeom || null;

  var canvas, ctx;
  var W = 0, H = 0, dpr = 1;

  var grain = null;        // текстура рисовой бумаги
  var mistSeeds = null;    // дрейфующий туман

  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }

  /* ------------------------------------------------------------------
   *  ПОСАДКА СЦЕН
   *  cover — картина заполняет экран, anchor решает, что обрезается;
   *  figure — живой персонаж: масштаб по силуэту, якорь в землю.
   *  Так Самурай и Женщина не обрезаются ни на 21:9, ни на планшете.
   * ---------------------------------------------------------------- */
  function placeCover(img, seq, zoom, ox, oy) {
    var iw = img.naturalWidth, ih = img.naturalHeight;
    var s = Math.max(W / iw, H / ih) * zoom;
    var dw = iw * s, dh = ih * s;
    var ax = seq.anchor ? seq.anchor[0] : 0.5;
    var ay = seq.anchor ? seq.anchor[1] : 0.5;
    var dx = (W - dw) * ax + ox;
    var dy = (H - dh) * ay + oy;
    return { dx: dx, dy: dy, dw: dw, dh: dh, s: s };
  }

  function placeFigure(img, seq, zoom, ox, oy) {
    var iw = img.naturalWidth, ih = img.naturalHeight;
    var bb = seq.bbox;
    var sH = (H * seq.maxHFrac) / bb[3];
    var sW = (W * seq.maxWFrac) / bb[2];
    var s = Math.min(sH, sW) * zoom;
    var dw = iw * s, dh = ih * s;
    /* Стопы ставим на землю: якорь по нижней границе силуэта. */
    var feetSrc = (geom ? geom.frames[0][1] : (bb[1] + bb[3]));
    var dy = H * seq.feetFrac - feetSrc * s + oy;
    var dx = (W - dw) / 2 + ox;
    return { dx: dx, dy: dy, dw: dw, dh: dh, s: s };
  }

  /* ------------------------------------------------------------------
   *  БУМАГА ВАСИ: proceduralная текстура, рисуется один раз.
   * ---------------------------------------------------------------- */
  function buildGrain() {
    var size = 260;
    var c = document.createElement('canvas');
    c.width = size; c.height = size;
    var g = c.getContext('2d');
    g.clearRect(0, 0, size, size);

    /* Волокна рисовой бумаги. */
    g.strokeStyle = 'rgba(24,24,24,0.05)';
    g.lineWidth = 0.6;
    for (var i = 0; i < 90; i += 1) {
      var x = Math.random() * size, y = Math.random() * size;
      var len = 6 + Math.random() * 26;
      var ang = (Math.random() - 0.5) * 0.6;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
      g.stroke();
    }
    /* Зерно. */
    for (var k = 0; k < 2600; k += 1) {
      var px = Math.random() * size, py = Math.random() * size;
      var a = Math.random() * 0.06;
      g.fillStyle = 'rgba(24,24,24,' + a.toFixed(3) + ')';
      g.fillRect(px, py, 1, 1);
    }
    /* Светлые вкрапления — неравномерность отлива бумаги. */
    for (var j = 0; j < 900; j += 1) {
      var qx = Math.random() * size, qy = Math.random() * size;
      g.fillStyle = 'rgba(255,255,255,' + (Math.random() * 0.10).toFixed(3) + ')';
      g.fillRect(qx, qy, 1.2, 1.2);
    }
    return ctx.createPattern(c, 'repeat');
  }

  function buildMist() {
    var seeds = [];
    for (var i = 0; i < 5; i += 1) {
      seeds.push({
        x: Math.random(), y: 0.45 + Math.random() * 0.5,
        r: 0.35 + Math.random() * 0.4,
        sx: (0.006 + Math.random() * 0.012) * (i % 2 === 0 ? 1 : -1),
        sy: (Math.random() - 0.5) * 0.004,
        a: 0.05 + Math.random() * 0.07,
        ph: Math.random() * Math.PI * 2
      });
    }
    return seeds;
  }

  /* ------------------------------------------------------------------
   *  КОНТАКТНАЯ ТЕНЬ ТУШЬЮ ПОД САМУРАЕМ.
   *  Опора считается по реальной геометрии силуэта кадра: глубже стойка —
   *  тяжелее и шире пятно. Плюс лёгкая реакция на скорость скролла.
   * ---------------------------------------------------------------- */
  function drawInkShadow(seq, index, place, alpha) {
    if (!geom || !geom.frames[index]) return;
    var f = geom.frames[index];
    var cxSrc = f[0], groundSrc = f[1], halfSrc = f[2], silH = f[4];
    var maxH = 850;
    var stance = clamp(silH / maxH, 0.85, 1.12);

    var px = place.dx + cxSrc * place.s;
    var py = place.dy + groundSrc * place.s;
    var rx = halfSrc * place.s * 1.16 * stance;
    var ry = Math.max(6, H * 0.022) * stance;

    var speed = Math.min(0.25, Math.abs(PG.engine.velocity) * 0.9);

    ctx.save();
    ctx.globalAlpha = alpha * (0.30 + 0.10 * stance + speed);
    var grd = ctx.createRadialGradient(px, py, 0, px, py, rx);
    grd.addColorStop(0, 'rgba(24,24,24,0.55)');
    grd.addColorStop(0.45, 'rgba(24,24,24,0.26)');
    grd.addColorStop(1, 'rgba(24,24,24,0)');
    ctx.fillStyle = grd;
    ctx.beginPath();
    ctx.ellipse(px, py, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();

    /* Мазок кисти по земле — тень не должна выглядеть фотошопной. */
    ctx.globalAlpha = alpha * 0.16;
    ctx.strokeStyle = 'rgba(24,24,24,0.5)';
    ctx.lineWidth = Math.max(1, H * 0.0035);
    ctx.beginPath();
    ctx.ellipse(px, py + ry * 0.35, rx * 0.78, ry * 0.42, 0, Math.PI * 0.08, Math.PI * 0.92);
    ctx.stroke();
    ctx.restore();
  }

  /* ------------------------------------------------------------------
   *  СЛОЙ СЦЕНЫ
   * ---------------------------------------------------------------- */
  function drawSequenceLayer(seqId, block, p, alpha, time, ptr) {
    var seq = CFG.sequences[seqId];
    var index = PG.engine.frameOf(block, seqId, p);

    /* Собственная жизнь слоя: туман степи и качание воды живут сами,
       НО только когда путь стоит. Пока человек скроллит, кадр задаётся
       положением пути — иначе автономный цикл дерёт фон туда-сюда. */
    if (seq.ambient && !CFG.debug.still && !CFG.motion.reducedMotion) {
      var moving = Math.abs(PG.engine.velocity) > 0.003;
      if (!(seq.ambient.idleOnly !== false && moving)) {
        var sway = Math.sin(time * seq.ambient.speed * Math.PI * 2 / 6);
        index = clamp(index + Math.round(sway * seq.ambient.amp), 0, seq.frames - 1);
      }
    }

    var img = PG.store.get(seqId).at(index);
    if (!img) return;

    /* Дыхание глубины + кульминационное подталкивание камеры. */
    var breathe = CFG.motion.reducedMotion || CFG.debug.still
      ? 0
      : Math.sin(time * Math.PI * 2 / CFG.motion.breathe.period) * CFG.motion.breathe.amp;
    var zoom = 1 + breathe;
    if (seq.climaxZoom) {
      var l = PG.engine.local(block, p);
      var k = clamp((l - 0.86) / 0.14, 0, 1);
      zoom *= seq.climaxZoom[0] + (seq.climaxZoom[1] - seq.climaxZoom[0]) * k;
    }

    var isFigure = seq.fit === 'figure';
    var pmax = CFG.motion.parallax;
    var depth = isFigure ? pmax.figureMax : pmax.max * (seqId === 'block2_bg' ? 0.55 : 1);
    var ox = ptr.x * depth;
    var oy = ptr.y * depth * 0.6;

    var place = isFigure ? placeFigure(img, seq, zoom, ox, oy)
                         : placeCover(img, seq, zoom, ox, oy);

    if (isFigure) drawInkShadow(seq, index, place, alpha);

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, place.dx, place.dy, place.dw, place.dh);
    ctx.restore();
  }

  /* ------------------------------------------------------------------
   *  АТМОСФЕРА ХОЛСТА: туман, вуаль, бумага, виньетка.
   * ---------------------------------------------------------------- */
  function drawMist(time, strength) {
    if (CFG.debug.still) return;
    for (var i = 0; i < mistSeeds.length; i += 1) {
      var m = mistSeeds[i];
      var x = ((m.x + time * m.sx) % 1.4) - 0.2;
      var y = m.y + Math.sin(time * 0.11 + m.ph) * 0.02 + time * m.sy * 0.02;
      var r = m.r * Math.max(W, H) * (1 + Math.sin(time * 0.07 + m.ph) * 0.05);
      var g = ctx.createRadialGradient(x * W, y * H, 0, x * W, y * H, r);
      g.addColorStop(0, 'rgba(244,241,234,' + (m.a * strength).toFixed(3) + ')');
      g.addColorStop(1, 'rgba(244,241,234,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
    }
  }

  function drawVeil(v) {
    if (v <= 0.001) return;
    ctx.save();
    ctx.globalAlpha = v;
    ctx.fillStyle = PAL.paper;
    ctx.fillRect(0, 0, W, H);
    ctx.restore();
  }

  function drawPaper() {
    if (!grain) return;
    ctx.save();
    ctx.globalAlpha = 0.55;
    ctx.fillStyle = grain;
    ctx.fillRect(0, 0, W, H);
    ctx.restore();
  }

  function drawVignette() {
    var g = ctx.createRadialGradient(W * 0.5, H * 0.5, Math.min(W, H) * 0.42,
                                     W * 0.5, H * 0.5, Math.max(W, H) * 0.78);
    g.addColorStop(0, 'rgba(24,24,24,0)');
    g.addColorStop(1, 'rgba(24,24,24,0.14)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
  }

  /* ------------------------------------------------------------------
   *  ГЛАВНЫЙ КАДР
   * ---------------------------------------------------------------- */
  function draw(time) {
    var p = PG.engine.progress;
    var ptr = PG.pointer || { x: 0, y: 0 };

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = PAL.paper;
    ctx.fillRect(0, 0, W, H);

    var L = PG.engine.layers(p);
    for (var i = 0; i < L.layers.length; i += 1) {
      var block = L.layers[i].block;
      var alpha = L.layers[i].alpha;
      for (var k = 0; k < block.layers.length; k += 1) {
        drawSequenceLayer(block.layers[k], block, p, alpha, time, ptr);
      }
    }

    drawVeil(L.veil);
    drawMist(time, 1);
    drawPaper();
    drawVignette();
  }

  /* ------------------------------------------------------------------
   *  РАЗМЕР ХОЛСТА ПОД ПЛОТНОСТЬ ПИКСЕЛЕЙ (Инструкция п.3.1)
   * ---------------------------------------------------------------- */
  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = window.innerWidth;
    H = window.innerHeight;
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    canvas.style.width = W + 'px';
    canvas.style.height = H + 'px';
    ctx = canvas.getContext('2d', { alpha: false });
    ctx.imageSmoothingQuality = 'high';
    grain = buildGrain();
  }

  PG.renderer = {
    init: function () {
      canvas = document.getElementById('world-canvas');
      if (!canvas) throw new Error('Нет холста #world-canvas');
      resize();
      mistSeeds = buildMist();
      window.addEventListener('resize', resize, { passive: true });
      window.addEventListener('orientationchange', resize, { passive: true });
    },
    draw: draw,
    /* Что сейчас в памяти — для диагностики и приёмки. */
    stats: function () {
      return { liveFrames: PG.store.live(), loaded: PG.store.loaded, errors: PG.store.errors };
    }
  };

})(window.PG = window.PG || {});
