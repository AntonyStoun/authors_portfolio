/* ============================================================================
 *  PROTOGONOS — main.js
 *  Дирижёр: порядок запуска, единый цикл кадра, обслуживание окна кадров,
 *  диагностика для приёмки.
 *
 *  Порядок подключения скриптов фиксированный (без модулей — иначе сайт
 *  не живёт по file://):
 *   config → geom-samurai → sequence-store → scroll-engine →
 *   renderer → atmosphere → ui-controller → main
 *  ========================================================================== */
(function (PG) {
  'use strict';

  var CFG = PG.config;

  /* ---------- служебные режимы адреса ----------
   *  ?seek=0.42  — встать в точку пути (приёмка кадрами)
   *  ?still=1    — без живой возни: детерминированный кадр для снимка
   *  ?debug=1    — живая панель диагностики
   */
  var params = new URLSearchParams(window.location.search);
  CFG.debug.still = params.has('still');
  CFG.debug.verbose = params.has('debug');

  CFG.motion.reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* Не возвращать старую позицию прокрутки: путь всегда начинается у врат. */
  if ('scrollRestoration' in history) history.scrollRestoration = 'manual';

  /* ---------- обслуживание окна кадров ---------- */
  function serviceFrames(p) {
    var L = PG.engine.layers(p);
    var ids = [];
    var centers = {};

    for (var i = 0; i < L.layers.length; i += 1) {
      var blk = L.layers[i].block;
      for (var k = 0; k < blk.layers.length; k += 1) {
        var id = blk.layers[k];
        if (ids.indexOf(id) < 0) ids.push(id);
        centers[id] = PG.engine.frameOf(blk, id, p);
      }
    }

    /* Следующий акт прогреваем заранее, чтобы стык не был пустым. */
    var idx = PG.engine.indexAt(p);
    var next = CFG.blocks[idx + 1];
    if (next && next.from - p < CFG.motion.dissolve * 4) {
      for (var j = 0; j < next.layers.length; j += 1) {
        var nid = next.layers[j];
        if (ids.indexOf(nid) < 0) ids.push(nid);
        centers[nid] = Math.min(centers[nid] === undefined ? 6 : centers[nid], 6);
      }
    }

    PG.store.service(ids, centers);
  }

  /* ---------- панель диагностики (для приёмки и для вас) ---------- */
  var dbg = null;
  function initDebug() {
    if (!CFG.debug.verbose) return;
    dbg = document.createElement('div');
    dbg.id = 'pg-debug';
    document.body.appendChild(dbg);
  }
  function updateDebug(p, t) {
    if (!dbg) return;
    var act = PG.engine.indexAt(p);
    var blk = CFG.blocks[act];
    var frames = blk.layers.map(function (id) {
      return id + ':' + PG.engine.frameOf(blk, id, p);
    }).join('  ');
    var s = PG.renderer.stats();
    dbg.textContent = 'акт ' + blk.numeral + ' ' + blk.label +
      ' · p=' + p.toFixed(4) + ' raw=' + PG.engine.raw.toFixed(4) +
      ' · ' + frames + ' · живых=' + s.liveFrames +
      ' · загружено=' + s.loaded + ' · сбоев=' + s.errors;
  }

  /* ---------- единый цикл ---------- */
  var last = 0;
  function frame(now) {
    var dt = last ? Math.min(64, now - last) : 16.7;
    last = now;
    var t = now / 1000;

    PG.engine.step(dt);
    serviceFrames(PG.engine.progress);
    PG.atmosphere.step(dt, t);
    PG.renderer.draw(t);
    PG.ui.step(PG.engine.progress, t);
    updateDebug(PG.engine.progress, t);

    requestAnimationFrame(frame);
  }

  /* ---------- запуск ---------- */
  function boot() {
    /* В режиме снимка путь отпираем сразу: иначе перемотка упрётся в запертую бумагу. */
    if (CFG.debug.still) document.body.classList.remove('is-loading');

    try {
      PG.engine.init();
      PG.renderer.init();
      PG.atmosphere.init();
      PG.ui.init();
      initDebug();
    } catch (err) {
      console.error('[PROTOGONOS] каркас не собран:', err);
      var pre = document.querySelector('#preloader');
      if (pre) {
        pre.classList.add('is-fail');
        document.querySelector('#preloader-note').textContent =
          'Каркас не собрался: ' + err.message;
      }
      return;
    }

    requestAnimationFrame(frame);

    if (CFG.debug.still) {
      /* Снимок: кадры подтянутся сами, прелоадер сразу убран. */
      document.body.classList.remove('is-loading');
      PG.ui.open();
      return;
    }

    PG.preload(function (ratio) {
      PG.ui.progress(ratio);
    }).then(function () {
      /* Если почти всё отсутствует — молча не показываем пустоту. */
      if (PG.store.loaded === 0) {
        PG.ui.fail('Кадры не найдены. Проверьте папки assets/sequences — ' +
          'имена должны быть латиницей, без пробелов.');
        return;
      }
      PG.ui.open();
      console.info('[PROTOGONOS] мир открыт. Кадры в памяти:', PG.store.live(),
                   '· всего загружено:', PG.store.loaded);
    });
  }

  window.addEventListener('error', function (e) {
    console.error('[PROTOGONOS] сбой:', e.message);
  });

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }

})(window.PG = window.PG || {});
