/* ============================================================================
 *  PROTOGONOS — ui-controller.js
 *  Все окна и реакции: прелоадер в форме Энсо, титры Акта I, печать-узел
 *  и свиток Кодекса (Акт II), четыре узла мастерства и общий свиток (Акт III),
 *  свиток-портал связи (Акт IV), навигационная нить, курсор-капля.
 *
 *  Каждое окно имеет свою форму — это не карточки из одного шаблона.
 *  ========================================================================== */
(function (PG) {
  'use strict';

  var CFG = PG.config;
  var B = CFG.brand;

  var el = {};
  var state = {
    open: false,
    act: -1,
    codexOpen: false,
    codexAutoDone: false,
    masteryIndex: -1,
    finalOpen: false,
    hint: false
  };

  function q(sel) { return document.querySelector(sel); }
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function pct(n) { return (n * 100).toFixed(2) + '%'; }

  /* ==================================================================
   *  1. ПРЕЛОАДЕР: Энсо — круг, дописываемый прогрессом загрузки.
   * ================================================================ */
  var enso, ensoctx, ensoSize = 0, ensoDone = 0, ensoTarget = 0;

  function sizeEnsō() {
    var box = enso.parentNode;
    var side = Math.min(box.clientWidth, 210);
    ensoSize = side;
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    enso.width = Math.round(side * dpr);
    enso.height = Math.round(side * dpr);
    enso.style.width = side + 'px';
    enso.style.height = side + 'px';
    ensoctx = enso.getContext('2d');
    ensoctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  /* Круг рисуется как мазок кисти: ширина и нажим меняются по дуге,
     в конце остаётся разрыв — это Энсо, а не окружность. */
  function drawEnsō(t) {
    if (!ensoctx) return;
    var s = ensoSize, cx = s / 2, cy = s / 2, r = s * 0.36;
    ensoctx.clearRect(0, 0, s, s);

    var start = -Math.PI * 0.5;
    var sweep = Math.PI * 1.86;
    var steps = 120;
    var upto = Math.floor(steps * clamp(t, 0, 1));

    ensoctx.lineCap = 'round';
    ensoctx.strokeStyle = '#181818';
    for (var i = 0; i < upto; i += 1) {
      var a0 = start + sweep * (i / steps);
      var a1 = start + sweep * ((i + 1.02) / steps);
      var k = i / steps;
      /* Нажим: тонко на входе, тяжело в середине, сухо на выходе. */
      var w = s * (0.012 + 0.055 * Math.sin(k * Math.PI) * (1 - 0.25 * k));
      /* Сухая кисть к концу мазка — лёгкая рваность штриха. */
      var dry = k > 0.86 && i % 3 === 0 ? 0.35 : 1;
      ensoctx.globalAlpha = 0.82 * dry;
      ensoctx.lineWidth = w;
      ensoctx.beginPath();
      ensoctx.arc(cx, cy, r, a0, a1);
      ensoctx.stroke();
    }
    ensoctx.globalAlpha = 1;
  }

  /* ==================================================================
   *  2. ТИТРЫ АКТА I: буквы рассеиваются, как тушь в воде.
   * ================================================================ */
  function prepareTitle() {
    var word = el.title;
    var text = word.textContent.trim();
    word.textContent = '';
    for (var i = 0; i < text.length; i += 1) {
      var sp = document.createElement('span');
      sp.className = 'ltr';
      sp.textContent = text.charAt(i);
      sp.style.setProperty('--i', i);
      /* Разброс задаётся один раз при сборке: каждый символ уходит своей дорогой. */
      var ang = Math.random() * Math.PI * 2;
      var dist = 0.45 + Math.random() * 1.35;
      sp.style.setProperty('--dx', (Math.cos(ang) * dist * 70).toFixed(1) + 'px');
      sp.style.setProperty('--dy', (Math.sin(ang) * dist * 46 - 26).toFixed(1) + 'px');
      sp.style.setProperty('--rot', ((Math.random() - 0.5) * 26).toFixed(1) + 'deg');
      sp.style.setProperty('--delay', (i * 0.055).toFixed(3) + 's');
      word.appendChild(sp);
    }
  }

  /* ==================================================================
   *  3. НАВИГАЦИОННАЯ НИТЬ (4 точки справа).
   * ================================================================ */
  function buildRail() {
    var rail = el.rail;
    rail.innerHTML = '';
    var thread = document.createElement('i');
    thread.className = 'thread';
    rail.appendChild(thread);

    CFG.blocks.forEach(function (blk, i) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'mark';
      b.setAttribute('data-interactive', '');
      b.setAttribute('aria-label', 'Акт ' + blk.numeral + ' — ' + blk.label);
      b.innerHTML = '<span class="num">' + blk.numeral + '</span>' +
                    '<span class="nm">' + blk.label + '</span>' +
                    '<i class="dot"></i>';
      b.addEventListener('click', function () {
        PG.engine.goTo((blk.from + blk.to) / 2, 1700);
      });
      rail.appendChild(b);
    });

    var bead = document.createElement('i');
    bead.className = 'bead';
    rail.appendChild(bead);
    el.marks = rail.querySelectorAll('.mark');
    el.bead = bead;
    el.thread = thread;
  }

  /* ==================================================================
   *  4. АКT II — ПЕЧАТЬ-УЗЕЛ И СВИТОК КОДЕКСА.
   * ================================================================ */
  /* Окна получают геометрию через переменные: так их перестраивает CSS
     на узких экранах, не ломая задуманные пропорции. */
  function place(node, box) {
    node.style.setProperty('--x', pct(box.x));
    node.style.setProperty('--y', pct(box.y));
    node.style.setProperty('--w', pct(box.w));
    node.style.setProperty('--h', pct(box.h));
  }

  function buildCodex() {
    var C = CFG.codex;
    el.hotCodex.style.setProperty('--x', pct(C.hotspot.x));
    el.hotCodex.style.setProperty('--y', pct(C.hotspot.y));
    el.hotCodex.innerHTML =
      '<i class="ring"></i><i class="ring r2"></i>' +
      '<span class="hanko" aria-hidden="true"></span>' +
      '<span class="hot-label">' + C.markerLabel + '</span>';

    var rows = '';
    for (var i = 0; i < C.principles.length; i += 1) {
      var p = C.principles[i];
      rows += '<li style="--n:' + i + '">' +
        '<span class="pn">' + p.n + '</span>' +
        '<div><h4>' + p.t + '</h4><p>' + p.d + '</p></div>' +
        '</li>';
    }
    el.codex.innerHTML =
      '<div class="edge"></div>' +
      '<div class="scroll-body">' +
        '<header><span class="eyebrow">' + C.title + '</span>' +
        '<p class="thesis">' + C.thesis + '</p></header>' +
        '<ol class="principles">' + rows + '</ol>' +
        '<footer><span class="seal-stamp" aria-hidden="true"></span>' +
        '<span class="sig">' + B.author + '</span></footer>' +
      '</div>';

    el.hotCodex.addEventListener('click', function () { toggleCodex(!state.codexOpen); });
  }

  function toggleCodex(on) {
    state.codexOpen = !!on;
    el.codex.classList.toggle('is-open', state.codexOpen);
    el.hotCodex.classList.toggle('is-open', state.codexOpen);
    el.hotCodex.setAttribute('aria-expanded', state.codexOpen ? 'true' : 'false');
  }

  /* ==================================================================
   *  5. АКТ III — ЧЕТЫРЕ УЗЛА МАСТЕРСТВА И ОДИН ОБЩИЙ СВИТОК.
   * ================================================================ */
  function buildMastery() {
    var M = CFG.mastery;
    el.nodes.innerHTML = '';
    M.nodes.forEach(function (n, i) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'node';
      b.setAttribute('data-interactive', '');
      b.setAttribute('aria-label', n.t);
      b.style.setProperty('--x', pct(n.x));
      b.style.setProperty('--y', pct(n.y));
      b.style.setProperty('--i', i);
      b.innerHTML =
        '<svg viewBox="0 0 64 64" aria-hidden="true">' +
        '<circle class="halo" cx="32" cy="32" r="27"></circle>' +
        '<circle class="ink" cx="32" cy="32" r="21"></circle>' +
        '</svg>' +
        '<span class="rn">' + n.numeral + '</span>' +
        '<span class="ripple"></span>' +
        '<span class="tip">' + n.t + '</span>';
      b.addEventListener('click', function () { openMastery(i); });
      el.nodes.appendChild(b);
    });
    el.nodeEls = el.nodes.querySelectorAll('.node');

    place(el.mastery, M.panel);
    el.mastery.innerHTML =
      '<div class="unroll"></div>' +
      '<div class="m-body">' +
        '<div class="m-head"><span class="m-index"></span>' +
        '<span class="m-count">I — IV</span>' +
        '<button type="button" class="m-prev" data-interactive aria-label="Предыдущее мастерство">←</button>' +
        '<button type="button" class="m-next" data-interactive aria-label="Следующее мастерство">→</button>' +
        '</div>' +
        '<div class="m-swap"><h3 class="m-title"></h3><p class="m-text"></p></div>' +
        '<div class="m-foot"><i class="rule"></i><span class="m-hint">четыре грани одного пути</span></div>' +
      '</div>';

    el.mPrev = q('.m-prev');
    el.mNext = q('.m-next');
    el.mPrev.addEventListener('click', function () { openMastery((state.masteryIndex + 3) % 4); });
    el.mNext.addEventListener('click', function () { openMastery((state.masteryIndex + 1) % 4); });
  }

  function openMastery(i) {
    var M = CFG.mastery;
    if (i < 0 || i > 3) return;
    var same = state.masteryIndex === i && el.mastery.classList.contains('is-open');
    state.masteryIndex = i;
    var n = M.nodes[i];

    if (same) { closeMastery(); return; }

    el.mastery.classList.remove('is-swap');
    void el.mastery.offsetWidth;                       // перезапуск анимации
    q('.m-index').textContent = n.numeral;
    q('.m-title').textContent = n.t;
    q('.m-text').textContent = n.d;
    el.mastery.classList.add('is-open', 'is-swap');

    for (var k = 0; k < el.nodeEls.length; k += 1) {
      el.nodeEls[k].classList.toggle('is-active', k === i);
    }
  }

  function closeMastery() {
    el.mastery.classList.remove('is-open');
    for (var k = 0; k < el.nodeEls.length; k += 1) el.nodeEls[k].classList.remove('is-active');
    state.masteryIndex = -1;
  }

  /* ==================================================================
   *  6. АКТ IV — СВИТОК-ПОРТАЛ СВЯЗИ.
   * ================================================================ */
  function buildFinal() {
    var F = CFG.finalScroll;
    place(el.final, F.panel);

    el.final.innerHTML =
      '<div class="f-body">' +
        '<span class="f-eyebrow">' + F.supers + '</span>' +
        '<h3>' + F.title + '</h3>' +
        '<p>' + F.text + '</p>' +
        '<div class="f-mail">' +
          '<a class="btn mail" href="' + B.mailto + '" data-interactive>' + F.btnMail + '</a>' +
          '<button type="button" class="btn copy" data-interactive>' + F.btnCopy + '</button>' +
        '</div>' +
        '<div class="f-address">' + B.email + '</div>' +
        '<button type="button" class="f-back" data-interactive>' + F.back + '</button>' +
        '<span class="stamp" aria-hidden="true"></span>' +
      '</div>';

    el.copy = q('.copy');
    el.stamp = q('.stamp');
    el.back = q('.f-back');

    el.copy.addEventListener('click', function () { copyMail(); });
    el.back.addEventListener('click', function () {
      closeFinal();
      PG.engine.goTo(0, 2600);
    });
  }

  function copyMail() {
    var done = function () {
      el.final.classList.add('is-copied');
      el.copy.textContent = B.copied;
      setTimeout(function () {
        el.final.classList.remove('is-copied');
        el.copy.textContent = CFG.finalScroll.btnCopy;
      }, 2600);
    };
    if (window.isSecureContext && navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(B.email).then(done, function () { legacyCopy(done); });
    } else {
      legacyCopy(done);
    }
  }

  /* file:// — незащищённый контекст: Clipboard API может быть закрыт. */
  function legacyCopy(done) {
    var ta = document.createElement('textarea');
    ta.value = B.email;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.top = '-2000px';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); } catch (e) { /* не беда: адрес виден на экране */ }
    document.body.removeChild(ta);
    done();
  }

  function closeFinal() {
    state.finalOpen = false;
    el.final.classList.remove('is-open');
  }

  /* ==================================================================
   *  7. КУРСОР-КАПЛЯ (только для мыши и стилуса).
   * ================================================================ */
  function initCursor() {
    if (!PG.atmosphere.isFine()) { el.cursor.style.display = 'none'; return; }
    document.body.classList.add('has-cursor');
    var drop = q('.cur-drop'), ring = q('.cur-ring');
    var rx = 0, ry = 0;

    window.addEventListener('mousemove', function (e) {
      if (e.clientX || e.clientY) el.cursor.classList.add('is-live');
      drop.style.transform = 'translate3d(' + e.clientX + 'px,' + e.clientY + 'px,0)';
      PG.cursorPos = { x: e.clientX, y: e.clientY };

      var hot = e.target.closest && e.target.closest('[data-interactive]');
      el.cursor.classList.toggle('is-hot', !!hot);
    }, { passive: true });

    state.cursorFrame = function () {
      var p = PG.cursorPos;
      if (!p) return;
      rx += (p.x - rx) * 0.16;
      ry += (p.y - ry) * 0.16;
      ring.style.transform = 'translate3d(' + rx.toFixed(1) + 'px,' + ry.toFixed(1) + 'px,0)';
    };
  }

  /* ==================================================================
   *  8. СИНХРОНИЗАЦИЯ С ПУТЁМ (каждый кадр, без перераскладки DOM).
   * ================================================================ */
  function setFlag(node, cls, on) {
    if (node.classList.contains(cls) !== !!on) node.classList.toggle(cls, !!on);
  }

  function step(p, time) {
    var act = PG.engine.indexAt(p);
    var blk = CFG.blocks[act];
    var local = PG.engine.local(blk, p);

    /* --- нить и подпись акта --- */
    if (act !== state.act) {
      state.act = act;
      for (var i = 0; i < el.marks.length; i += 1) {
        setFlag(el.marks[i], 'is-active', i === act);
      }
      el.caption.innerHTML = '<span class="cn">' + blk.numeral + '</span>' +
                             '<span class="cl">' + blk.label + '</span>';
      el.caption.classList.remove('is-turn');
      void el.caption.offsetWidth;
      el.caption.classList.add('is-turn');
    }
    el.bead.style.top = pct(clamp(p, 0, 1));
    el.thread.style.setProperty('--fill', (clamp(p, 0, 1) * 100).toFixed(2) + '%');

    /* --- титры Акта I: рассеивание по мере входа в врата ---
       Считаем всегда: при резкой перемоте акт может перескочить,
       и тогда титры обязаны остаться уже унесёнными. */
    var tp = act === 0 ? local : 1;
    var s = clamp((tp - 0.10) / 0.46, 0, 1);
    el.title.style.setProperty('--scatter', s.toFixed(3));
    setFlag(el.titleScene, 'is-visible', tp < 0.80);
    setFlag(el.enter, 'is-hidden', tp > 0.06);

    /* --- Акт II: печать и свиток --- */
    var show = act === 1 && local > 0.14 && local < 0.94;
    setFlag(el.hotCodex, 'is-live', show);
    if (!show && state.codexOpen && !state.codexAutoHold) toggleCodex(false);
    if (!state.codexAutoDone && p >= CFG.codex.autoOpenAt && show) {
      state.codexAutoDone = true;
      state.codexAutoHold = true;
      toggleCodex(true);
      setTimeout(function () { state.codexAutoHold = false; }, 9000);
    }

    /* --- Акт III: узлы мастерства --- */
    var showN = act === 2 && local > 0.12 && local < 0.94;
    setFlag(el.nodes, 'is-live', showN);
    if (!showN && state.masteryIndex >= 0) closeMastery();

    /* --- Акт IV: свиток-портал --- */
    var fShow = p >= CFG.finalScroll.showFrom;
    if (fShow && !state.finalOpen) {
      state.finalOpen = true;
      el.final.classList.add('is-open');
    } else if (!fShow && state.finalOpen) {
      closeFinal();
    }

    /* --- лёгкий параллакс окон за указателем --- */
    var ptr = PG.pointer;
    el.stage.style.setProperty('--px', (ptr.x * 8).toFixed(2) + 'px');
    el.stage.style.setProperty('--py', (ptr.y * 6).toFixed(2) + 'px');

    if (state.cursorFrame) state.cursorFrame();
  }

  /* ==================================================================
   *  9. СБОРКА
   * ================================================================ */
  PG.ui = {
    init: function () {
      el.stage = q('#stage');
      el.title = q('#title-word');
      el.titleScene = q('#title-scene');
      el.enter = q('#enter');
      el.rail = q('#rail');
      el.caption = q('#act-caption');
      el.hotCodex = q('#hot-codex');
      el.codex = q('#codex');
      el.nodes = q('#nodes');
      el.mastery = q('#mastery');
      el.final = q('#final');
      el.cursor = q('#cursor');
      el.preloader = q('#preloader');
      enso = q('#enso');

      q('#supers').textContent = B.supers;
      q('#author').textContent = B.author;
      q('#motto').textContent = B.motto;
      q('#enter-label').textContent = B.enter;
      el.preloader.setAttribute('aria-label', 'Загрузка миров ' + B.name);

      prepareTitle();
      buildRail();
      buildCodex();
      buildMastery();
      buildFinal();
      initCursor();

      /* Энсо + проценты. */
      el.ensoPct = q('#enso-pct');
      sizeEnsō();
      window.addEventListener('resize', sizeEnsō, { passive: true });

      /* Esc закрывает окна, стрелки листают грани мастерства. */
      document.addEventListener('keydown', function (e) {
        if (e.key === 'Escape') {
          if (state.codexOpen) toggleCodex(false);
          if (state.masteryIndex >= 0) closeMastery();
        }
        if (state.masteryIndex >= 0) {
          if (e.key === 'ArrowRight') openMastery((state.masteryIndex + 1) % 4);
          if (e.key === 'ArrowLeft') openMastery((state.masteryIndex + 3) % 4);
        }
      });

      /* Кнопка «Погрузиться» ведёт к первым вратам. */
      el.enter.addEventListener('click', function () { PG.engine.goTo(0.08, 1400); });
    },

    progress: function (ratio) {
      ensoTarget = clamp(ratio, 0, 1);
      if (el.ensoPct) el.ensoPct.textContent = Math.round(ratio * 100) + '%';
    },

    /* Загрузка кончена: Энсо дописывается, бумага расходится. */
    open: function () {
      state.open = true;
      el.preloader.classList.add('is-done');
      document.body.classList.remove('is-loading');
      document.body.classList.add('is-open');
      setTimeout(function () {
        el.preloader.style.display = 'none';
        el.titleScene.classList.add('is-visible');
        PG.engine.applySeek();
      }, 1250);
    },

    /* Сбой: кадры не на месте — говорим прямо, по-человечески. */
    fail: function (text) {
      el.preloader.classList.add('is-fail');
      q('#enso-pct').textContent = 'СТОП';
      q('#preloader-note').textContent = text;
    },

    step: function (p, time) {
      if (state.open || CFG.debug.still) step(p, time);
      if (ensoctx && !state.open) {
        ensoDone += (ensoTarget - ensoDone) * 0.06;
        drawEnsō(ensoDone);
      }
    }
  };

})(window.PG = window.PG || {});
