/* ============================================================================
 *  PROTOGONOS — scroll-engine.js
 *  Вязкая кинематографичная прокрутка (Lerp Engine), карта актов,
 *  веса туманного смешивания на стыках и плавная автопрокрутка к акту.
 *
 *  Вход: нативный скролл окна (мышь, колесо, палец — всё работает само).
 *  Выход: PG.engine.progress (0…1 сглаженный), локальный прогресс акта,
 *         номера кадров и веса слоёв для рендерера.
 *  ========================================================================== */
(function (PG) {
  'use strict';

  var CFG = PG.config;

  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }

  function easeInOutQuint(t) {
    return t < 0.5 ? 16 * t * t * t * t * t : 1 - Math.pow(-2 * t + 2, 5) / 2;
  }

  var engine = {
    raw: 0,            // сырой прогресс прокрутки
    progress: 0,       // сглаженный — именно его видит зритель
    velocity: 0,       // скорость движения по пути (питает живые эффекты)
    max: 1,
    autoscroll: null,  // идущая автопрокрутка
    ready: false
  };

  engine.measure = function () {
    var doc = document.documentElement;
    engine.max = Math.max(1, doc.scrollHeight - window.innerHeight);
  };

  engine.readRaw = function () {
    var y = window.pageYOffset || document.documentElement.scrollTop || 0;
    engine.raw = clamp(y / engine.max, 0, 1);
  };

  /* Сглаживание независит от частоты кадров: при 30 FPS шаг крупнее,
     и ощущение движения остаётся тем же на любом железе. */
  engine.step = function (dtMs) {
    engine.readRaw();

    var ease = CFG.motion.reducedMotion ? 1 : CFG.motion.ease;
    var k = 1 - Math.pow(1 - ease, clamp(dtMs, 1, 64) / 16.667);
    var prev = engine.progress;
    engine.progress += (engine.raw - engine.progress) * k;
    if (Math.abs(engine.raw - engine.progress) < 0.00002) engine.progress = engine.raw;

    var dtSec = Math.max(0.001, dtMs / 1000);
    var inst = (engine.progress - prev) / dtSec;
    engine.velocity += (inst - engine.velocity) * 0.12;
  };

  /* ------------------------------------------------------------------
   *  КАРТА АКТОВ
   * ---------------------------------------------------------------- */
  engine.blockAt = function (p) {
    var B = CFG.blocks;
    for (var i = 0; i < B.length; i += 1) {
      if (p >= B[i].from && p < B[i].to) return B[i];
    }
    return B[B.length - 1];
  };

  engine.indexAt = function (p) {
    var B = CFG.blocks;
    for (var i = 0; i < B.length; i += 1) if (p >= B[i].from && p < B[i].to) return i;
    return B.length - 1;
  };

  /* Локальный прогресс акта 0…1 (за границами упёрт в 0 или 1). */
  engine.local = function (block, p) {
    return clamp((p - block.from) / (block.to - block.from), 0, 1);
  };

  /* Номер кадра секвенции для текущего положения пути. */
  engine.frameOf = function (block, seqId, p) {
    var seq = CFG.sequences[seqId];
    var l = engine.local(block, p);
    return Math.round(l * (seq.frames - 1));
  };

  /* ------------------------------------------------------------------
   *  ТУМАННОЕ СМЕШИВАНИЕ (Инструкция п.5.1).
   *  Акт видим в окне [from-w, to+w]: на стыке один акт тает, другой
   *  проступает, а между ними — вуаль цвета бумаги.
   * ---------------------------------------------------------------- */
  engine.layers = function (p) {
    var B = CFG.blocks;
    var w = CFG.motion.dissolve;
    var out = [];
    var veil = 0;

    for (var i = 0; i < B.length; i += 1) {
      var lo = B[i].from - w;
      var hi = B[i].to + w;
      if (p < lo || p > hi) continue;

      var alpha = 1;
      if (i > 0 && p < B[i].from) {
        alpha = clamp((p - (B[i].from - w)) / w, 0, 1);
      }
      if (i < B.length - 1 && p > B[i].to) {
        alpha = clamp(1 - (p - B[i].to) / w, 0, 1);
      }
      if (alpha > 0 && alpha < 1) {
        veil = Math.max(veil, Math.sin(alpha * Math.PI) * 0.62);
      }
      out.push({ block: B[i], alpha: alpha });
    }

    if (!out.length) out.push({ block: engine.blockAt(p), alpha: 1 });
    return { layers: out, veil: veil };
  };

  /* ------------------------------------------------------------------
   *  АВТОПРОКРУТКА К АКТУ (клик по навигационной нити).
   * ---------------------------------------------------------------- */
  engine.goTo = function (p, ms) {
    var dur = ms || 1500;
    var from = window.pageYOffset || 0;
    var to = clamp(p, 0, 1) * engine.max;
    engine.autoscroll = { from: from, to: to, t0: performance.now(), dur: dur };

    function frame(now) {
      if (!engine.autoscroll) return;
      var a = engine.autoscroll;
      var t = clamp((now - a.t0) / a.dur, 0, 1);
      window.scrollTo(0, a.from + (a.to - a.from) * easeInOutQuint(t));
      if (t < 1) requestAnimationFrame(frame);
      else engine.autoscroll = null;
    }
    requestAnimationFrame(frame);
  };

  engine.cancelAuto = function () { engine.autoscroll = null; };

  /* Перемотка в точку пути. Применяется и до, и после того, как бумага
     прелоадера раздвинется: пока путь заперет, прокрутка не работает. */
  engine.applySeek = function () {
    if (CFG.debug.seek === null) return;
    engine.measure();
    window.scrollTo(0, CFG.debug.seek * engine.max);
    engine.readRaw();
    engine.progress = CFG.debug.seek;
  };

  /* ------------------------------------------------------------------
   *  ИНИЦИАЛИЗАЦИЯ
   * ---------------------------------------------------------------- */
  engine.init = function () {
    engine.measure();
    engine.readRaw();
    engine.progress = engine.raw;

    window.addEventListener('resize', function () {
      engine.measure();
      engine.readRaw();
    }, { passive: true });

    /* Зритель тронул скролл сам — автопрокрутка уступает дорогу. */
    ['wheel', 'touchstart', 'keydown'].forEach(function (evt) {
      window.addEventListener(evt, engine.cancelAuto, { passive: true });
    });

    /* Отладочная перемотка адресом (?seek=0.42) — только для приёмки кадрами. */
    var seek = parseFloat(new URLSearchParams(window.location.search).get('seek'));
    if (isFinite(seek)) CFG.debug.seek = clamp(seek, 0, 1);
    engine.applySeek();
    engine.ready = true;
  };

  PG.engine = engine;

})(window.PG = window.PG || {});
