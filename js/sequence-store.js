/* ============================================================================
 *  PROTOGONOS — sequence-store.js
 *  Ограниченное окно живых кадров (LRU) вместо предзагрузки всех 605 файлов.
 *
 *  Почему так: кадр 1664×896 в распакованном виде ≈ 6 МБ. Все кадры трёх
 *  сцен разом ≈ 2 ГБ видеопамяти — вкладка падает. Окно держит в памяти
 *  только то, что видно вокруг текущей позиции скролла; остальное берётся
 *  из кэша браузера мгновенно.
 *
 *  Важно для всеядности: загрузка идёт через new Image() (работает и по
 *  file://, и на GitHub Pages). Никакого fetch(), никакого getImageData().
 *  ========================================================================== */
(function (PG) {
  'use strict';

  var CFG = PG.config;

  /* Одна секвенция = папка с кадрами + её окно живых образов. */
  function Sequence(def) {
    this.def = def;
    this.frames = new Map();   // index -> { img, ok }
    this.pending = new Map();  // index -> img, запрос в пути
    this.broken = new Set();   // индексы, которые не удалось загрузить
    this.center = 0;           // текущий центр окна (номер кадра)
  }

  /* Запросить кадр: ставит загрузку и сразу возвращает null, если кадра нет. */
  Sequence.prototype.request = function (index) {
    var self = this;
    if (index < 0 || index >= this.def.frames) return null;
    if (this.frames.has(index) || this.pending.has(index) || this.broken.has(index)) return null;

    var img = new Image();
    img.decoding = 'async';
    img.loading = 'eager';
    img.alt = '';

    this.pending.set(index, img);
    img.onload = function () {
      self.pending.delete(index);
      self.frames.set(index, img);
      PG.store.loaded += 1;
    };
    img.onerror = function () {
      self.pending.delete(index);
      self.broken.add(index);
      PG.store.errors += 1;
      if (PG.store.errors < 12) {
        console.warn('[PROTOGONOS] кадр не найден:', PG.seqUrl(self.def, index));
      }
    };
    img.src = PG.seqUrl(this.def, index);
    return null;
  };

  /* Ближайный загруженный кадр в обе стороны — страховка при быстром скролле. */
  Sequence.prototype.nearest = function (index) {
    var best = null;
    var bestDist = Infinity;
    var it = this.frames.keys();
    var step = it.next();
    while (!step.done) {
      var i = step.value;
      var d = Math.abs(i - index);
      if (d < bestDist) { bestDist = d; best = i; }
      step = it.next();
    }
    return best;
  };

  /* Главный вход рендерера: отдать образ для кадра index (или ближайший). */
  Sequence.prototype.at = function (index) {
    if (index < 0 || index >= this.def.frames) return null;
    var entry = this.frames.get(index);
    if (entry && entry.complete && entry.naturalWidth > 0) return entry;
    this.request(index);
    var near = this.nearest(index);
    return near === null ? null : this.frames.get(near);
  };

  /* Сдвинуть окно и выбросить то, что далеко от позиции. */
  Sequence.prototype.focus = function (center) {
    this.center = center;
    var span = CFG.cache.window;
    if (this.frames.size <= span * 2 + 4) return;
    var far = [];
    var it = this.frames.keys();
    var step = it.next();
    while (!step.done) {
      var i = step.value;
      if (Math.abs(i - center) > span + 3) far.push(i);
      step = it.next();
    }
    for (var k = 0; k < far.length; k += 1) this.frames.delete(far[k]);
  };

  /* Прогрев: сколько кадров вокруг центра начать грузить. */
  Sequence.prototype.warm = function (center, span) {
    for (var d = 0; d <= span; d += 1) {
      this.request(center - d);
      this.request(center + d);
    }
  };

  /* ------------------------------------------------------------------ */
  var store = {
    seqs: new Map(),
    loaded: 0,
    errors: 0,
    totalNeeded: 0,
    neededDone: 0,

    get: function (id) {
      if (!this.seqs.has(id)) this.seqs.set(id, new Sequence(CFG.sequences[id]));
      return this.seqs.get(id);
    },

    /* Сколько живых образов сейчас в памяти — для диагностики. */
    live: function () {
      var n = 0;
      var it = this.seqs.values();
      var step = it.next();
      while (!step.done) { n += step.value.frames.size + step.value.pending.size; step = it.next(); }
      return n;
    },

    /* Обслуживание окна каждый кадр: греем активные сцены, чистим дальнее. */
    service: function (activeIds, centers) {
      for (var i = 0; i < activeIds.length; i += 1) {
        var s = this.get(activeIds[i]);
        var c = centers[activeIds[i]];
        if (c === undefined) continue;
        s.focus(c);
        if (s.frames.size + s.pending.size < CFG.cache.window * 2) {
          s.warm(c, Math.max(2, Math.round(CFG.cache.window * 0.8)));
        }
      }
      /* Общий потолок: если памяти много — режем самое далёкое. */
      var live = this.live();
      if (live > CFG.cache.maxLive) {
        var it2 = this.seqs.values();
        var st = it2.next();
        while (!st.done) { st.value.focus(st.value.center); st = it2.next(); }
      }
    }
  };

  /* --------------------------------------------------------------------
   *  ПРЕЛОАДЕР: Фаза 1 (критический приоритет) — все кадры Акта I и первые
   *  15 кадров Акта II. Только после этого сайт открывается (Инструкция п.3.3).
   * ------------------------------------------------------------------ */
  PG.preload = function (onProgress) {
    var CRIT = 15;
    var plan = [];
    var i;
    for (i = 0; i < CFG.sequences.block1_bg.frames; i += 1) plan.push(['block1_bg', i]);
    for (i = 0; i < CRIT; i += 1) {
      plan.push(['block2_bg', i]);
      plan.push(['block2_samurai', i]);
    }
    /* Стартовый экран Акта III и IV прогревается лёгким хвостом — чтобы
       первый шаг в озеро не был серым. */
    for (i = 0; i < 6; i += 1) {
      plan.push(['block3', Math.round(CFG.sequences.block3.frames * 0.12) + i]);
      plan.push(['block4', Math.round(CFG.sequences.block4.frames * 0.14) + i]);
    }

    store.totalNeeded = plan.length;
    store.neededDone = 0;

    var limit = CFG.cache.parallel;
    var cursor = 0;

    return new Promise(function (resolve) {
      function next() {
        if (cursor >= plan.length) return;
        var job = plan[cursor];
        cursor += 1;
        var seq = store.get(job[0]);
        var img = new Image();
        img.decoding = 'async';
        img.alt = '';
        var done = function () {
          store.neededDone += 1;
          if (onProgress) onProgress(store.neededDone / store.totalNeeded);
          next();
        };
        img.onload = function () {
          seq.frames.set(job[1], img);
          store.loaded += 1;
          done();
        };
        img.onerror = function () {
          seq.broken.add(job[1]);
          store.errors += 1;
          console.warn('[PROTOGONOS] не удалось загрузить', PG.seqUrl(seq.def, job[1]),
            '— проверьте, что папка с кадрами на месте и имя латиницей.');
          done();
        };
        img.src = PG.seqUrl(seq.def, job[1]);
      }
      for (var w = 0; w < limit; w += 1) next();

      var watch = setInterval(function () {
        if (store.neededDone >= store.totalNeeded) {
          clearInterval(watch);
          resolve(true);
        }
      }, 60);
    });
  };

  PG.store = store;

})(window.PG = window.PG || {});
