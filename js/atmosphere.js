/* ============================================================================
 *  PROTOGONOS — atmosphere.js
 *  Живая среда поверх картин: след кисти за курсором, парящие песчинки
 *  туши и бумаги, сглаженный параллакс.
 *
 *  Два слоя эффектов:
 *   #fx-canvas    — след туши: старое изображение не стирается, а «высыхает»
 *                   (destination-out), поэтому мазок тает, как на васи;
 *   #mote-canvas  — песчинки: каждый кадр чистый, частицы живут сами.
 *  ========================================================================== */
(function (PG) {
  'use strict';

  var CFG = PG.config;

  var fx, fxctx, mote, motectx;
  var W = 0, H = 0, dpr = 1;

  var trail = [];           // точки следа кисти
  var motes = [];
  var fine = false;         // есть ли точный указатель (мышь/стилус)

  /* Общий указатель для параллакса: x, y в диапазене -1…1, сглаженные. */
  PG.pointer = { x: 0, y: 0, rawX: 0, rawY: 0, active: false };

  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }

  function size() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = window.innerWidth;
    H = window.innerHeight;
    [fx, mote].forEach(function (c) {
      c.width = Math.round(W * dpr);
      c.height = Math.round(H * dpr);
      c.style.width = W + 'px';
      c.style.height = H + 'px';
    });
    fxctx = fx.getContext('2d');
    motectx = mote.getContext('2d');
    buildMotes();
  }

  function buildMotes() {
    var n = Math.round(clamp((W * H) / 26000, 18, 64));
    motes = [];
    for (var i = 0; i < n; i += 1) {
      motes.push({
        x: Math.random() * W,
        y: Math.random() * H,
        r: 0.5 + Math.random() * 1.9,
        vy: -(4 + Math.random() * 14),
        vx: (Math.random() - 0.5) * 6,
        ph: Math.random() * Math.PI * 2,
        ink: Math.random() > 0.42,
        a: 0.05 + Math.random() * 0.16
      });
    }
  }

  function onMove(e) {
    var x = e.clientX, y = e.clientY;
    PG.pointer.rawX = clamp((x / W) * 2 - 1, -1, 1);
    PG.pointer.rawY = clamp((y / H) * 2 - 1, -1, 1);
    PG.pointer.active = true;

    if (!fine || CFG.motion.reducedMotion) return;
    var t = performance.now();
    var last = trail[trail.length - 1];
    if (last && t - last.t < 8) return;
    trail.push({ x: x, y: y, t: t });
    if (trail.length > 26) trail.shift();
  }

  /* Сглаживание указателя + параллакс от скорости скролла для касания. */
  function stepPointer(dt) {
    var k = 1 - Math.pow(0.90, clamp(dt, 1, 64) / 16.667);
    var p = PG.pointer;
    var ty = p.rawY;
    if (!p.active) ty = clamp(-PG.engine.velocity * 26, -1, 1);
    p.x += (p.rawX - p.x) * k;
    p.y += (ty - p.y) * k;
  }

  function stepTrail(dt, time) {
    /* Высыхание: не очищаем, а снимаем плотность туши. */
    fxctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    fxctx.globalCompositeOperation = 'destination-out';
    var dry = CFG.motion.reducedMotion ? 1 : clamp(dt / 1000 * 1.15, 0.02, 0.2);
    fxctx.fillStyle = 'rgba(0,0,0,' + dry.toFixed(3) + ')';
    fxctx.fillRect(0, 0, W, H);
    fxctx.globalCompositeOperation = 'source-over';

    if (!fine || trail.length < 3 || CFG.motion.reducedMotion) { trail.length = 0; return; }

    var now = performance.now();
    /* Отбрасываем старые точки: след короткий, как мазок кисти. */
    while (trail.length && now - trail[0].t > 220) trail.shift();
    if (trail.length < 2) return;

    var total = 0, count = 0;
    for (var i = 1; i < trail.length; i += 1) {
      total += Math.hypot(trail[i].x - trail[i - 1].x, trail[i].y - trail[i - 1].y);
      count += 1;
    }
    var speed = count ? total / count : 0;
    var w = clamp(1.2 + speed * 0.16, 1.2, 9);

    fxctx.strokeStyle = 'rgba(24,24,24,0.17)';
    fxctx.lineCap = 'round';
    fxctx.lineJoin = 'round';
    fxctx.lineWidth = w;
    fxctx.beginPath();
    fxctx.moveTo(trail[0].x, trail[0].y);
    for (var j = 1; j < trail.length - 1; j += 1) {
      var mx = (trail[j].x + trail[j + 1].x) / 2;
      var my = (trail[j].y + trail[j + 1].y) / 2;
      fxctx.quadraticCurveTo(trail[j].x, trail[j].y, mx, my);
    }
    fxctx.stroke();

    /* Капля сорвалась с кисти на быстром движении. */
    if (speed > 26 && Math.random() > 0.55) {
      var d = trail[trail.length - 1];
      fxctx.fillStyle = 'rgba(24,24,24,0.13)';
      fxctx.beginPath();
      fxctx.arc(d.x + (Math.random() - 0.5) * 12, d.y + (Math.random() - 0.5) * 12,
                0.8 + Math.random() * 2.4, 0, Math.PI * 2);
      fxctx.fill();
    }
  }

  function stepMotes(dt, time) {
    motectx.setTransform(dpr, 0, 0, dpr, 0, 0);
    motectx.clearRect(0, 0, W, H);
    if (CFG.debug.still || CFG.motion.reducedMotion) return;

    var p = PG.engine.progress;
    /* Плотность и цвет меняются по актам: туман врат, пыль степи,
       испарение озера, пепел восхождения. */
    var act = PG.engine.indexAt(p);
    var tint = act === 0 ? 0.55 : act === 1 ? 0.9 : act === 2 ? 0.7 : 1;
    var drift = act === 2 ? 0.4 : 1;

    var sec = clamp(dt, 1, 64) / 1000;
    for (var i = 0; i < motes.length; i += 1) {
      var m = motes[i];
      m.y += m.vy * sec * (act === 2 ? 0.55 : 1);
      m.x += (m.vx * drift + Math.sin(time * 0.6 + m.ph) * 5) * sec;
      if (m.y < -20) { m.y = H + 10; m.x = Math.random() * W; }
      if (m.x < -20) m.x = W + 10;
      if (m.x > W + 20) m.x = -10;

      var flick = 0.65 + Math.sin(time * 1.7 + m.ph) * 0.35;
      motectx.globalAlpha = m.a * tint * flick;
      motectx.fillStyle = m.ink ? '#181818' : '#FFFFFF';
      motectx.beginPath();
      motectx.arc(m.x, m.y, m.r, 0, Math.PI * 2);
      motectx.fill();
    }
    motectx.globalAlpha = 1;
  }

  PG.atmosphere = {
    init: function () {
      fx = document.getElementById('fx-canvas');
      mote = document.getElementById('mote-canvas');
      if (!fx || !mote) throw new Error('Нет холстов эффектов');
      size();

      fine = window.matchMedia('(pointer: fine)').matches;

      window.addEventListener('mousemove', onMove, { passive: true });
      window.addEventListener('resize', size, { passive: true });
      window.addEventListener('orientationchange', size, { passive: true });
      window.addEventListener('mouseleave', function () { trail.length = 0; }, { passive: true });
    },
    step: function (dt, time) {
      stepPointer(dt);
      stepTrail(dt, time);
      stepMotes(dt, time);
    },
    isFine: function () { return fine; }
  };

})(window.PG = window.PG || {});
