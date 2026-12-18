/* Mathematik-Tutorium – Lern-Engine für Analysis III und Lineare Algebra I
   Bausteine: Formelsatz (KaTeX, lokal), Wissens-Checks, Klausurmodus,
   interaktive Skizzen, Lernpfad-Fortschritt (nur im Browser gespeichert). */
(function () {
  'use strict';

  var reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var PAGE = (location.pathname.split('/').pop() || 'seite').replace('.html', '');

  /* ---------- Hilfen ---------- */
  function el(tag, cls, html) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (html !== undefined) e.innerHTML = html;
    return e;
  }
  function shuffle(arr) {
    var a = arr.slice();
    for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)); var t = a[i]; a[i] = a[j]; a[j] = t; }
    return a;
  }
  function store(key, val) { try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) {} }
  function load(key) { try { var v = localStorage.getItem(key); return v ? JSON.parse(v) : null; } catch (e) { return null; } }
  function math(root) {
    if (window.renderMathInElement) {
      try {
        renderMathInElement(root, { delimiters: [{ left: '\\(', right: '\\)', display: false }, { left: '\\[', right: '\\]', display: true }], throwOnError: false });
      } catch (e) {}
    }
  }
  /* Erst aufbauen, wenn ein Bereich in die Nähe des Bildschirms kommt – so bleibt der Seitenstart schnell. */
  var lazyIO = 'IntersectionObserver' in window ? new IntersectionObserver(function (ents) {
    ents.forEach(function (en) {
      if (!en.isIntersecting) return;
      lazyIO.unobserve(en.target);
      var fns = en.target.__lazy || []; en.target.__lazy = null;
      fns.forEach(function (fn) { try { fn(); } catch (e) { if (window.console) console.error(e); } });
    });
  }, { rootMargin: '900px 0px 900px 0px' }) : null;
  function lazy(node, fn) {
    if (!lazyIO) { fn(); return; }
    if (node.__lazy) { node.__lazy.push(fn); return; }
    node.__lazy = [fn]; lazyIO.observe(node);
  }
  /* Sofort aufbauen (z. B. wenn ein vorher verstecktes Panel eingeblendet wird) */
  function flushLazy(node) {
    if (!node.__lazy) return;
    if (lazyIO) lazyIO.unobserve(node);
    var fns = node.__lazy; node.__lazy = null;
    fns.forEach(function (fn) { try { fn(); } catch (e) { if (window.console) console.error(e); } });
  }
  /* Formeln abschnittsweise setzen: sichtbare sofort, der Rest in Leerlaufzeiten */
  function mathChunks(root) {
    var chunks = Array.prototype.slice.call(root.querySelectorAll('article.modul > *, .sec-head, .testen-head, .kapitel-head, .phero'));
    chunks = chunks.filter(function (c) { return c.textContent.indexOf('\\(') >= 0 || c.textContent.indexOf('\\[') >= 0; });
    function done(c) { if (c.__math) return; c.__math = true; math(c); }
    chunks.forEach(function (c) { lazy(c, function () { done(c); }); });
    /* Kein Vorrendern im Hintergrund (das würde beim Scrollen ruckeln) – nur vor dem Drucken alles setzen. */
    window.__mathAll = function () { chunks.forEach(done); };
    window.addEventListener('beforeprint', window.__mathAll);
  }
  function fmt(x) { return (Math.round(x * 100) / 100).toString().replace('.', ','); }
  function mmss(sec) { var m = Math.floor(sec / 60), s = sec % 60; return m + ':' + (s < 10 ? '0' : '') + s; }
  function readPool(box) {
    var dataEl = box.querySelector('script[type="application/json"]');
    if (!dataEl) return [];
    try { return JSON.parse(dataEl.textContent); } catch (e) { return []; }
  }

  /* ---------- Lernpfad-Fortschritt ---------- */
  function progressKey(id) { return 'lernpfad:' + PAGE + ':' + id; }
  function updateLernpfad() {
    var bar = document.querySelector('.lernpfad');
    if (!bar) return;
    var chips = bar.querySelectorAll('.lp-chip[data-quiz]');
    var done = 0;
    chips.forEach(function (c) {
      var best = load(progressKey(c.getAttribute('data-quiz')));
      var ok = best && best.ratio >= 0.8;
      c.classList.toggle('is-done', !!ok);
      c.classList.toggle('is-started', !!best && !ok);
      if (ok) done++;
    });
    var fill = bar.querySelector('.lp-fill');
    var txt = bar.querySelector('.lp-text');
    if (fill) fill.style.width = (chips.length ? (done / chips.length) * 100 : 0) + '%';
    if (txt) txt.textContent = done + ' von ' + chips.length + ' Wissens-Checks bestanden';
    updateKlausurBest();
    try { document.dispatchEvent(new CustomEvent('lernpfad:update')); } catch (e) {}
  }
  document.querySelectorAll('.lp-reset').forEach(function (b) {
    b.addEventListener('click', function () {
      document.querySelectorAll('.lp-chip[data-quiz]').forEach(function (c) { try { localStorage.removeItem(progressKey(c.getAttribute('data-quiz'))); } catch (e) {} });
      try { localStorage.removeItem(progressKey('klausur')); } catch (e) {}
      updateLernpfad();
    });
  });
  document.querySelectorAll('.lp-chip[data-quiz]').forEach(function (c) {
    c.addEventListener('click', function () {
      var target = document.getElementById('check-' + c.getAttribute('data-quiz'));
      if (target) target.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
    });
  });

  /* ---------- Fragen-Engine (Wissens-Check und Klausurmodus) ----------
     opts.exam: kein Feedback zwischendurch, Uhr läuft, Auswertung am Ende. */
  function buildQuiz(host, questions, opts) {
    opts = opts || {};
    var id = opts.id || 'check';
    var order, idx, correct, answered, given, startTime, timerEl, timerHandle;
    // Erst nach einer Aktion im Quiz den Fokus setzen – sonst springt die Seite beim Laden zum Wissens-Check
    var acted = !!opts.exam;
    function focusQuiet(node) { try { node.focus({ preventScroll: true }); } catch (e) { node.focus(); } }
    var ui = el('div', 'qz');
    host.appendChild(ui);

    function start() {
      order = shuffle(questions.map(function (_, i) { return i; }));
      idx = 0; correct = 0; answered = []; given = [];
      startTime = Date.now();
      if (opts.exam) {
        if (timerHandle) clearInterval(timerHandle);
        timerHandle = setInterval(function () { if (timerEl) timerEl.textContent = mmss(Math.round((Date.now() - startTime) / 1000)); }, 1000);
      }
      renderQuestion();
    }

    function renderQuestion() {
      var q = questions[order[idx]];
      ui.innerHTML = '';
      var head = el('div', 'qz-head');
      head.appendChild(el('span', 'qz-count', 'Frage ' + (idx + 1) + ' von ' + questions.length));
      if (opts.exam) {
        timerEl = el('span', 'qz-timer', mmss(Math.round((Date.now() - startTime) / 1000)));
        timerEl.setAttribute('aria-label', 'Verstrichene Zeit');
        head.appendChild(timerEl);
      } else {
        var dots = el('span', 'qz-dots');
        order.forEach(function (_, i) {
          dots.appendChild(el('i', 'qz-dot' + (i < idx ? (answered[i] ? ' ok' : ' no') : (i === idx ? ' now' : ''))));
        });
        head.appendChild(dots);
      }
      ui.appendChild(head);

      var typeLabel = { mc: 'Eine Antwort ist richtig', multi: 'Mehrere Antworten können richtig sein', tf: 'Wahr oder falsch?', num: 'Zahl eingeben' }[q.type];
      ui.appendChild(el('p', 'qz-type', typeLabel));
      ui.appendChild(el('div', 'qz-q', q.q));

      var form = el('form', 'qz-form');
      form.setAttribute('novalidate', '');
      if (q.type === 'mc' || q.type === 'multi') {
        shuffle(q.options.map(function (o, i) { return { text: o, i: i }; })).forEach(function (it, k) {
          var lab = el('label', 'qz-opt');
          var inp = el('input');
          inp.type = q.type === 'mc' ? 'radio' : 'checkbox';
          inp.name = 'q'; inp.value = it.i; inp.id = id + '-' + idx + '-' + k;
          lab.appendChild(inp); lab.appendChild(el('span', 'qz-mark')); lab.appendChild(el('span', 'qz-opt-text', it.text));
          form.appendChild(lab);
        });
      } else if (q.type === 'tf') {
        [['true', 'Wahr'], ['false', 'Falsch']].forEach(function (pair, k) {
          var lab = el('label', 'qz-opt qz-opt-tf');
          var inp = el('input'); inp.type = 'radio'; inp.name = 'q'; inp.value = pair[0]; inp.id = id + '-' + idx + '-' + k;
          lab.appendChild(inp); lab.appendChild(el('span', 'qz-mark')); lab.appendChild(el('span', 'qz-opt-text', pair[1]));
          form.appendChild(lab);
        });
      } else if (q.type === 'num') {
        var wrap = el('div', 'qz-num');
        var inp = el('input'); inp.type = 'text'; inp.inputMode = 'decimal'; inp.name = 'q'; inp.autocomplete = 'off';
        inp.setAttribute('aria-label', 'Antwort'); inp.placeholder = q.placeholder || 'Zahl';
        wrap.appendChild(inp);
        if (q.unit) wrap.appendChild(el('span', 'qz-unit', q.unit));
        form.appendChild(wrap);
        if (acted) setTimeout(function () { focusQuiet(inp); }, 50);
      }
      var actions = el('div', 'qz-actions');
      var check = el('button', 'btn btn-primary qz-check', opts.exam ? (idx + 1 < questions.length ? 'Weiter <span class="arr" aria-hidden="true">→</span>' : 'Abgeben <span class="arr" aria-hidden="true">→</span>') : 'Prüfen');
      check.type = 'submit';
      actions.appendChild(check);
      form.appendChild(actions);
      ui.appendChild(form);
      var fb = el('div', 'qz-fb');
      ui.appendChild(fb);
      math(ui);

      form.addEventListener('submit', function (e) {
        e.preventDefault();
        acted = true;
        var ok = evaluate(q, form);
        if (ok === null) { fb.className = 'qz-fb is-hint'; fb.innerHTML = 'Bitte wähle eine Antwort.'; return; }
        answered[idx] = ok;
        if (ok) correct++;
        if (opts.exam) {
          idx++;
          if (idx < questions.length) renderQuestion(); else renderSummary();
          return;
        }
        form.querySelectorAll('input').forEach(function (i) { i.disabled = true; });
        markOptions(q, form);
        check.disabled = true;
        fb.className = 'qz-fb ' + (ok ? 'is-ok' : 'is-no');
        fb.innerHTML = '<strong>' + (ok ? 'Richtig.' : 'Nicht ganz.') + '</strong> ' + (q.why || '') + (ok ? '' : ' <span class="qz-sol">' + solutionText(q) + '</span>');
        var next = el('button', 'btn btn-ghost qz-next', idx + 1 < questions.length ? 'Weiter <span class="arr" aria-hidden="true">→</span>' : 'Auswertung <span class="arr" aria-hidden="true">→</span>');
        next.type = 'button';
        next.addEventListener('click', function () { idx++; if (idx < questions.length) renderQuestion(); else renderSummary(); });
        fb.appendChild(next);
        math(fb);
        focusQuiet(next);
      });
    }

    function evaluate(q, form) {
      if (q.type === 'mc') {
        var c = form.querySelector('input:checked'); if (!c) return null;
        return parseInt(c.value, 10) === q.answer;
      }
      if (q.type === 'multi') {
        var chosen = Array.prototype.map.call(form.querySelectorAll('input:checked'), function (i) { return parseInt(i.value, 10); }).sort();
        if (!chosen.length) return null;
        var want = q.answer.slice().sort();
        return chosen.length === want.length && chosen.every(function (v, i) { return v === want[i]; });
      }
      if (q.type === 'tf') {
        var t = form.querySelector('input:checked'); if (!t) return null;
        return (t.value === 'true') === !!q.answer;
      }
      if (q.type === 'num') {
        var raw = form.querySelector('input').value.trim().replace(',', '.');
        if (!raw) return null;
        // auch einfache Brüche wie 7/10 oder -3/4 zulassen
        var frac = raw.match(/^(-?\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)$/);
        var v = frac ? parseFloat(frac[1]) / parseFloat(frac[2]) : (/^-?\d+(\.\d+)?$/.test(raw) ? parseFloat(raw) : NaN);
        if (isNaN(v) || !isFinite(v)) return false;
        return Math.abs(v - q.answer) <= (q.tol !== undefined ? q.tol : 1e-6);
      }
      return null;
    }

    function markOptions(q, form) {
      form.querySelectorAll('.qz-opt').forEach(function (lab) {
        var inp = lab.querySelector('input');
        var isRight;
        if (q.type === 'mc') isRight = parseInt(inp.value, 10) === q.answer;
        else if (q.type === 'multi') isRight = q.answer.indexOf(parseInt(inp.value, 10)) >= 0;
        else if (q.type === 'tf') isRight = (inp.value === 'true') === !!q.answer;
        if (isRight) lab.classList.add('is-right');
        if (inp.checked && !isRight) lab.classList.add('is-wrong');
      });
    }

    function solutionText(q) {
      if (q.type === 'num') return 'Richtige Antwort: ' + String(q.answer).replace('.', ',') + (q.unit ? ' ' + q.unit : '') + '.';
      if (q.type === 'tf') return 'Richtig wäre: ' + (q.answer ? 'wahr' : 'falsch') + '.';
      if (q.type === 'mc') return 'Richtig wäre: ' + q.options[q.answer];
      if (q.type === 'multi') return 'Richtig wären: ' + q.answer.map(function (i) { return q.options[i]; }).join(' · ');
      return '';
    }

    function renderSummary() {
      var ratio = correct / questions.length;
      var secs = Math.round((Date.now() - startTime) / 1000);
      if (timerHandle) clearInterval(timerHandle);
      var key = progressKey(opts.exam ? 'klausur' : id);
      var prev = load(key);
      if (!prev || ratio > prev.ratio || (ratio === prev.ratio && opts.exam && secs < (prev.secs || 1e9))) store(key, { ratio: ratio, secs: secs, n: questions.length, date: new Date().toISOString().slice(0, 10) });
      updateLernpfad();
      ui.innerHTML = '';
      var s = el('div', 'qz-sum');
      s.appendChild(el('div', 'qz-score', '<span>' + correct + '</span><small>/ ' + questions.length + '</small>'));
      if (opts.exam) s.appendChild(el('p', 'qz-time', 'Zeit: ' + mmss(secs) + ' · ' + Math.round(ratio * 100) + ' %'));
      var msg = ratio >= 0.8 ? 'Sehr gut – das sitzt.' : ratio >= 0.5 ? 'Solide Basis. Schau dir die offenen Punkte unten noch einmal an.' : 'Noch Luft nach oben – die Verständnisboxen helfen beim zweiten Anlauf.';
      s.appendChild(el('p', 'qz-msg', msg));
      var list = el('ol', 'qz-review');
      order.forEach(function (qi, i) {
        var q = questions[qi];
        var li = el('li', answered[i] ? 'ok' : 'no', '<span class="qz-rv-q">' + q.q + '</span>');
        if (opts.exam && !answered[i]) li.appendChild(el('span', 'qz-rv-why', solutionText(q) + ' ' + (q.why || '')));
        list.appendChild(li);
      });
      s.appendChild(list);
      var again = el('button', 'btn btn-primary', (opts.exam ? 'Neue Klausur' : 'Nochmal mischen') + ' <span class="arr" aria-hidden="true">↻</span>');
      again.type = 'button';
      again.addEventListener('click', function () { if (opts.onRestart) opts.onRestart(); else start(); });
      s.appendChild(again);
      ui.appendChild(s);
      math(ui);
      if (opts.onDone) opts.onDone({ correct: correct, total: questions.length, secs: secs });
    }

    start();
    return { restart: start };
  }

  document.querySelectorAll('.quiz').forEach(function (box) {
    var pool = readPool(box);
    if (pool.length) lazy(box, function () { buildQuiz(box, pool, { id: box.getAttribute('data-quiz-id') || 'check' }); });
  });

  /* ---------- Klausurmodus: zufällige Fragen aus allen Checks der Seite ---------- */
  function updateKlausurBest() {
    var k = document.querySelector('.klausur');
    if (!k) return;
    var best = load(progressKey('klausur'));
    var elBest = k.querySelector('[data-k="best"]');
    if (elBest) elBest.textContent = best ? 'Bestes Ergebnis: ' + Math.round(best.ratio * best.n) + ' von ' + best.n + ' in ' + mmss(best.secs || 0) : 'Noch kein Versuch.';
  }
  document.querySelectorAll('.klausur').forEach(function (k) {
    var pool = [];
    document.querySelectorAll('.quiz').forEach(function (box) { pool = pool.concat(readPool(box)); });
    var n = Math.min(10, pool.length);
    // Überschrift an die gewählte Fragenzahl anpassen; bei großem Pool sind längere Durchgänge wählbar
    var WORDS = { 1: 'Eine Frage', 2: 'Zwei Fragen', 3: 'Drei Fragen', 4: 'Vier Fragen', 5: 'Fünf Fragen', 6: 'Sechs Fragen', 7: 'Sieben Fragen', 8: 'Acht Fragen', 9: 'Neun Fragen', 10: 'Zehn Fragen', 20: 'Zwanzig Fragen', 30: 'Dreißig Fragen' };
    var h3 = k.querySelector('.klausur-head h3');
    var elPool = k.querySelector('[data-k="pool"]');
    var startBtn = k.querySelector('.klausur-start');
    var stage = k.querySelector('.klausur-stage');
    var lengths = [10, 20, 30].filter(function (x) { return x <= pool.length; });
    function setN(x) {
      n = x;
      if (h3 && n > 0) h3.textContent = (WORDS[n] || n + ' Fragen') + ', die Uhr läuft';
      if (elPool) elPool.textContent = pool.length ? n + ' Fragen pro Durchgang · Fragenpool: ' + pool.length : 'Noch keine Fragen freigeschaltet.';
      k.querySelectorAll('[data-len]').forEach(function (b) { b.classList.toggle('is-on', +b.getAttribute('data-len') === n); b.setAttribute('aria-pressed', +b.getAttribute('data-len') === n ? 'true' : 'false'); });
    }
    if (lengths.length > 1 && startBtn) {
      var chooser = document.createElement('div');
      chooser.className = 'klausur-len';
      chooser.setAttribute('role', 'group');
      chooser.setAttribute('aria-label', 'Länge der Probeklausur');
      chooser.innerHTML = '<span>Länge:</span>' + lengths.map(function (x) { return '<button type="button" data-len="' + x + '" aria-pressed="false">' + x + ' Fragen</button>'; }).join('');
      startBtn.parentNode.insertBefore(chooser, startBtn);
      chooser.querySelectorAll('[data-len]').forEach(function (b) { b.addEventListener('click', function () { setN(+b.getAttribute('data-len')); }); });
    }
    setN(n);
    if (!pool.length && startBtn) startBtn.disabled = true;
    var run = function () {
      stage.hidden = false;
      stage.innerHTML = '';
      startBtn.hidden = true;
      var ch = k.querySelector('.klausur-len'); if (ch) ch.hidden = true;
      buildQuiz(stage, shuffle(pool).slice(0, n), { id: 'klausur', exam: true, onRestart: run });
      stage.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
    };
    if (startBtn) startBtn.addEventListener('click', run);
  });

  /* ---------- Interaktive Skizze: Matrix als Abbildung der Ebene ---------- */
  function matrixExplorable(host) {
    var W = 440, H = 320, cx = 220, cy = 160, u = 36, R = 5;
    host.innerHTML =
      '<div class="ex-grid">' +
      '<svg class="ex-svg" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Die Ebene mit Gitter, das durch die Matrix A verzerrt wird"></svg>' +
      '<div class="ex-panel">' +
      '<div class="ex-matrix"><span class="ex-brk">[</span><div class="ex-cells">' +
      ['a', 'b', 'c', 'd'].map(function (k) { return '<label>' + k + '<input type="range" min="-2" max="2" step="0.1" data-k="' + k + '"><output data-o="' + k + '"></output></label>'; }).join('') +
      '</div><span class="ex-brk">]</span></div>' +
      '<div class="ex-presets">' + [['id', 'Identität'], ['rot', 'Drehung 45°'], ['shear', 'Scherung'], ['mirror', 'Spiegelung'], ['proj', 'Projektion'], ['scale', 'Streckung']].map(function (p) { return '<button type="button" data-preset="' + p[0] + '">' + p[1] + '</button>'; }).join('') + '</div>' +
      '<dl class="ex-read"><dt>det A</dt><dd data-r="det"></dd><dt>Fläche des Bildes von [0,1]²</dt><dd data-r="area"></dd><dt>Eigenwerte</dt><dd data-r="eig"></dd></dl>' +
      '<p class="ex-hint" data-r="hint"></p>' +
      '</div></div>';
    var svg = host.querySelector('svg');
    var ins = {}; host.querySelectorAll('input[type=range]').forEach(function (i) { ins[i.getAttribute('data-k')] = i; });
    var outs = {}; host.querySelectorAll('output').forEach(function (o) { outs[o.getAttribute('data-o')] = o; });
    var reads = {}; host.querySelectorAll('[data-r]').forEach(function (r) { reads[r.getAttribute('data-r')] = r; });
    var presets = { id: [1, 0, 0, 1], rot: [0.71, -0.71, 0.71, 0.71], shear: [1, 1, 0, 1], mirror: [1, 0, 0, -1], proj: [1, 0.5, 0, 0], scale: [1.5, 0, 0, 0.6] };
    function P(x, y) { return [cx + x * u, cy - y * u]; }
    function line(p, q, cls) { return '<line class="' + cls + '" x1="' + p[0].toFixed(1) + '" y1="' + p[1].toFixed(1) + '" x2="' + q[0].toFixed(1) + '" y2="' + q[1].toFixed(1) + '"/>'; }
    function arrow(p, q, cls) {
      var dx = q[0] - p[0], dy = q[1] - p[1], n = Math.hypot(dx, dy);
      if (n < 1) return '';
      var ux = dx / n, uy = dy / n, hx = q[0] - ux * 9, hy = q[1] - uy * 9;
      return line(p, q, cls) + '<polygon class="' + cls + '-head" points="' + q[0].toFixed(1) + ',' + q[1].toFixed(1) + ' ' + (hx - uy * 4).toFixed(1) + ',' + (hy + ux * 4).toFixed(1) + ' ' + (hx + uy * 4).toFixed(1) + ',' + (hy - ux * 4).toFixed(1) + '"/>';
    }
    function draw() {
      var a = +ins.a.value, b = +ins.b.value, c = +ins.c.value, d = +ins.d.value;
      ['a', 'b', 'c', 'd'].forEach(function (k) { outs[k].value = fmt(+ins[k].value); });
      var T = function (x, y) { return [a * x + b * y, c * x + d * y]; };
      var s = '';
      for (var i = -R; i <= R; i++) {
        var p1 = T(i, -R), p2 = T(i, R), q1 = T(-R, i), q2 = T(R, i);
        var cls = i === 0 ? 'ex-axis' : 'ex-line';
        s += line(P(p1[0], p1[1]), P(p2[0], p2[1]), cls) + line(P(q1[0], q1[1]), P(q2[0], q2[1]), cls);
      }
      var sq = [T(0, 0), T(1, 0), T(1, 1), T(0, 1)].map(function (p) { return P(p[0], p[1]); });
      s += '<polygon class="ex-square" points="' + sq.map(function (p) { return p[0].toFixed(1) + ',' + p[1].toFixed(1); }).join(' ') + '"/>';
      var det = a * d - b * c, tr = a + d, disc = tr * tr - 4 * det, eigTxt;
      if (disc >= -1e-9) {
        var sq2 = Math.sqrt(Math.max(disc, 0)), l1 = (tr + sq2) / 2, l2 = (tr - sq2) / 2;
        eigTxt = 'λ₁ = ' + fmt(l1) + ', λ₂ = ' + fmt(l2);
        [l1, l2].forEach(function (l) {
          var v = Math.abs(b) > 1e-9 ? [b, l - a] : (Math.abs(c) > 1e-9 ? [l - d, c] : (Math.abs(a - l) < 1e-9 ? [1, 0] : [0, 1]));
          var nn = Math.hypot(v[0], v[1]) || 1; v = [v[0] / nn * R * 1.4, v[1] / nn * R * 1.4];
          s += line(P(-v[0], -v[1]), P(v[0], v[1]), 'ex-eig');
        });
      } else {
        eigTxt = 'keine reellen Eigenwerte (Drehanteil)';
      }
      var e1 = T(1, 0), e2 = T(0, 1);
      s += arrow(P(0, 0), P(e1[0], e1[1]), 'ex-e1') + arrow(P(0, 0), P(e2[0], e2[1]), 'ex-e2');
      s += '<text class="ex-lbl" x="' + (P(e1[0], e1[1])[0] + 6) + '" y="' + (P(e1[0], e1[1])[1] - 6) + '">A·e₁</text>';
      s += '<text class="ex-lbl" x="' + (P(e2[0], e2[1])[0] + 6) + '" y="' + (P(e2[0], e2[1])[1] - 6) + '">A·e₂</text>';
      svg.innerHTML = s;
      reads.det.textContent = fmt(det);
      reads.area.textContent = fmt(Math.abs(det));
      reads.eig.textContent = eigTxt;
      reads.hint.textContent = Math.abs(det) < 1e-9 ? 'det A = 0: Die Ebene wird auf eine Gerade (oder einen Punkt) gedrückt – A ist nicht invertierbar.' : det < 0 ? 'det A < 0: Die Orientierung kippt – das Bild des Quadrats ist gespiegelt.' : 'det A > 0: Orientierung bleibt erhalten, |det A| ist der Flächenfaktor.';
    }
    function set(vals) { ['a', 'b', 'c', 'd'].forEach(function (k, i) { ins[k].value = vals[i]; }); draw(); }
    host.querySelectorAll('input[type=range]').forEach(function (i) { i.addEventListener('input', draw); });
    host.querySelectorAll('[data-preset]').forEach(function (btn) { btn.addEventListener('click', function () { set(presets[btn.getAttribute('data-preset')]); }); });
    set(presets.shear);
  }

  /* ---------- Interaktive Skizze: Volumen unter linearen Abbildungen und Polarkoordinaten (Kapitel 20) ---------- */
  function volumenExplorable(host) {
    var W = 440, H = 320;
    host.innerHTML =
      '<div class="ex-presets vo-modes" role="group" aria-label="Ansicht"><button type="button" data-mode="lin" class="is-on" aria-pressed="true">Lineare Abbildung</button><button type="button" data-mode="polar" aria-pressed="false">Polarkoordinaten</button></div>' +
      '<div class="ex-grid">' +
      '<svg class="ex-svg" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Ein Quadrat und sein Bild unter einer linearen Abbildung mit Verschiebung"></svg>' +
      '<div class="ex-panel"></div></div>';
    var svg = host.querySelector('svg'), panel = host.querySelector('.ex-panel'), mode = 'lin';
    function num(x) { return x.toFixed(1); }
    function pts(arr) { return arr.map(function (p) { return num(p[0]) + ',' + num(p[1]); }).join(' '); }
    function line(p, q, cls) { return '<line class="' + cls + '" x1="' + num(p[0]) + '" y1="' + num(p[1]) + '" x2="' + num(q[0]) + '" y2="' + num(q[1]) + '"/>'; }

    /* --- Ansicht 1: T(Q) + a --- */
    var lin = { a: 1, b: 0.5, c: 0, d: 1.5, tx: 1, ty: 0.5, shape: 'quadrat' };
    var LP = { id: [1, 0, 0, 1], rot: [0.8, -0.6, 0.6, 0.8], shear: [1, 1, 0, 1], scale: [2, 0, 0, 0.5], mirror: [0, 1, 1, 0], sing: [1, 2, 0.5, 1] };
    function buildLin() {
      panel.innerHTML =
        '<div class="ex-matrix"><span class="ex-brk">[</span><div class="ex-cells">' +
        ['a', 'b', 'c', 'd'].map(function (k) { return '<label>' + k + '<input type="range" min="-2" max="2" step="0.1" data-k="' + k + '" value="' + lin[k] + '"><output></output></label>'; }).join('') +
        '</div><span class="ex-brk">]</span></div>' +
        '<label class="ex-slider">Verschiebung a₁<input type="range" min="-2" max="2" step="0.5" data-k="tx" value="' + lin.tx + '"><output></output></label>' +
        '<label class="ex-slider">Verschiebung a₂<input type="range" min="-2" max="2" step="0.5" data-k="ty" value="' + lin.ty + '"><output></output></label>' +
        '<div class="ex-presets">' + [['id', 'Identität'], ['rot', 'Drehung ≈ 37°'], ['shear', 'Scherung'], ['scale', 'Streckung 2 · ½'], ['mirror', 'Spiegelung'], ['sing', 'det = 0']].map(function (p) { return '<button type="button" data-p="' + p[0] + '">' + p[1] + '</button>'; }).join('') + '</div>' +
        '<div class="ex-presets vo-shape" role="group" aria-label="Menge"><button type="button" data-s="quadrat">Quadrat [0,1]²</button><button type="button" data-s="kreis">Kreisscheibe</button></div>' +
        '<dl class="ex-read"><dt>det T</dt><dd data-r="det"></dd><dt>λ(B)</dt><dd data-r="lb"></dd><dt>λ(T(B) + a)</dt><dd data-r="lt"></dd></dl>' +
        '<p class="ex-hint" data-r="hint"></p>';
      panel.querySelectorAll('input').forEach(function (i) { i.addEventListener('input', function () { lin[i.getAttribute('data-k')] = +i.value; drawLin(); }); });
      panel.querySelectorAll('[data-p]').forEach(function (b) { b.addEventListener('click', function () { var v = LP[b.getAttribute('data-p')]; lin.a = v[0]; lin.b = v[1]; lin.c = v[2]; lin.d = v[3]; syncLin(); drawLin(); }); });
      panel.querySelectorAll('[data-s]').forEach(function (b) { b.addEventListener('click', function () { lin.shape = b.getAttribute('data-s'); drawLin(); }); });
      syncLin(); drawLin();
    }
    function syncLin() { panel.querySelectorAll('input').forEach(function (i) { i.value = lin[i.getAttribute('data-k')]; }); }
    function drawLin() {
      var a = lin.a, b = lin.b, c = lin.c, d = lin.d, tx = lin.tx, ty = lin.ty;
      panel.querySelectorAll('input').forEach(function (i) { i.nextElementSibling.value = fmt(+i.value); });
      panel.querySelectorAll('[data-s]').forEach(function (x) { var on = x.getAttribute('data-s') === lin.shape; x.classList.toggle('is-on', on); x.setAttribute('aria-pressed', on); });
      /* Bildausschnitt so wählen, dass Original und Bild hineinpassen */
      var corners = [[0, 0], [1, 0], [1, 1], [0, 1]], all = [];
      var T = function (x, y) { return [a * x + b * y + tx, c * x + d * y + ty]; };
      var src = lin.shape === 'kreis' ? [[-1, -1], [1, -1], [1, 1], [-1, 1]] : corners;
      src.forEach(function (p) { all.push(p, T(p[0], p[1])); });
      var xs = all.map(function (p) { return p[0]; }), ys = all.map(function (p) { return p[1]; });
      var x0 = Math.min.apply(null, xs) - 0.6, x1 = Math.max.apply(null, xs) + 0.6, y0 = Math.min.apply(null, ys) - 0.6, y1 = Math.max.apply(null, ys) + 0.6;
      var u = Math.min(84, (W - 20) / (x1 - x0), (H - 20) / (y1 - y0));
      var ox = W / 2 - u * (x0 + x1) / 2, oy = H / 2 + u * (y0 + y1) / 2;
      var P = function (x, y) { return [ox + x * u, oy - y * u]; };
      var s = '';
      for (var gx = Math.ceil(x0); gx <= Math.floor(x1); gx++) s += line(P(gx, y0), P(gx, y1), gx === 0 ? 'ex-axis' : 'ex-line');
      for (var gy = Math.ceil(y0); gy <= Math.floor(y1); gy++) s += line(P(x0, gy), P(x1, gy), gy === 0 ? 'ex-axis' : 'ex-line');
      var det = a * d - b * c, area0, k;
      if (lin.shape === 'kreis') {
        var circ = [], img = [];
        for (k = 0; k <= 72; k++) { var t = k / 72 * 2 * Math.PI, cx0 = Math.cos(t), cy0 = Math.sin(t); circ.push(P(cx0, cy0)); var q = T(cx0, cy0); img.push(P(q[0], q[1])); }
        s += '<polygon class="vo-src" points="' + pts(circ) + '"/><polygon class="ex-square" points="' + pts(img) + '"/>';
        area0 = Math.PI;
      } else {
        s += '<polygon class="vo-src" points="' + pts(corners.map(function (p) { return P(p[0], p[1]); })) + '"/>';
        /* 4 × 4 Teilquadrate: alle Bilder sind Verschiebungen voneinander */
        for (var i = 0; i < 4; i++) for (var j = 0; j < 4; j++) {
          var cell = [[i / 4, j / 4], [(i + 1) / 4, j / 4], [(i + 1) / 4, (j + 1) / 4], [i / 4, (j + 1) / 4]].map(function (p) { var q = T(p[0], p[1]); return P(q[0], q[1]); });
          s += '<polygon class="ex-square vo-cell' + ((i + j) % 2 ? ' vo-alt' : '') + '" points="' + pts(cell) + '"/>';
        }
        area0 = 1;
      }
      var o = P(0, 0), oa = P(tx, ty);
      if (Math.abs(tx) + Math.abs(ty) > 0) s += '<line class="vo-shift" x1="' + num(o[0]) + '" y1="' + num(o[1]) + '" x2="' + num(oa[0]) + '" y2="' + num(oa[1]) + '"/>';
      svg.innerHTML = s;
      var r = {}; panel.querySelectorAll('[data-r]').forEach(function (x) { r[x.getAttribute('data-r')] = x; });
      r.det.textContent = fmt(det);
      r.lb.textContent = lin.shape === 'kreis' ? 'π ≈ 3,14' : '1';
      r.lt.textContent = lin.shape === 'kreis' ? '|det T| · π ≈ ' + fmt(Math.abs(det) * Math.PI) : '|det T| · 1 = ' + fmt(Math.abs(det));
      var orth = Math.abs(a * a + c * c - 1) < 0.03 && Math.abs(b * b + d * d - 1) < 0.03 && Math.abs(a * b + c * d) < 0.03;
      r.hint.className = 'ex-hint' + (Math.abs(det) < 1e-9 ? ' is-bad' : '');
      r.hint.textContent = Math.abs(det) < 1e-9 ? 'det T = 0: Das Bild liegt auf einer Geraden – eine Nullmenge. T ist nicht invertierbar.'
        : orth ? 'T ist orthogonal: eine Bewegung. Form und Volumen bleiben, nur Lage und Orientierung ändern sich.'
        : Math.abs(Math.abs(det) - 1) < 0.03 ? '|det T| = 1, aber keine Bewegung: Die Form ändert sich, das Volumen nicht.'
        : lin.shape === 'kreis' ? 'Aus dem Kreis wird eine Ellipse – ihre Fläche ist |det T| · π.'
        : 'Alle 16 Teilquadrate werden zu gleich großen Parallelogrammen, die durch Verschieben auseinander hervorgehen. Darum skaliert T jedes Volumen mit demselben Faktor.';
    }

    /* --- Ansicht 2: Polarkoordinaten --- */
    var pol = { r: 1.5, phi: 45, h: 0.4 };
    function buildPolar() {
      panel.innerHTML =
        '<label class="ex-slider">r<input type="range" min="0" max="2.4" step="0.1" data-k="r" value="' + pol.r + '"><output></output></label>' +
        '<label class="ex-slider">φ<input type="range" min="0" max="330" step="15" data-k="phi" value="' + pol.phi + '"><output></output></label>' +
        '<label class="ex-slider">Δr = Δφ<input type="range" min="0.05" max="0.6" step="0.05" data-k="h" value="' + pol.h + '"><output></output></label>' +
        '<dl class="ex-read"><dt>Fläche links: Δr · Δφ</dt><dd data-r="a0"></dd><dt>Fläche rechts (exakt)</dt><dd data-r="a1"></dd><dt>Verhältnis</dt><dd data-r="q"></dd><dt>det DΦ = r</dt><dd data-r="det"></dd></dl>' +
        '<p class="ex-hint">Links ein kleines Rechteck in den Koordinaten (r, φ), rechts sein Bild unter Φ(r, φ) = (r cos φ, r sin φ). Mach Δr = Δφ klein: Das Verhältnis der Flächen geht gegen r = det DΦ – genau dieser Faktor steht in der Transformationsformel.</p>';
      panel.querySelectorAll('input').forEach(function (i) { i.addEventListener('input', function () { pol[i.getAttribute('data-k')] = +i.value; drawPolar(); }); });
      drawPolar();
    }
    function drawPolar() {
      panel.querySelectorAll('input').forEach(function (i) { i.nextElementSibling.value = i.getAttribute('data-k') === 'phi' ? i.value + '°' : fmt(+i.value); });
      var r = pol.r, ph = pol.phi * Math.PI / 180, h = pol.h, s = '';
      /* links: (r, φ)-Ebene, r ∈ [0, 3], φ ∈ [0, 2π] */
      var L = function (rr, pp) { return [22 + rr * 52, 296 - pp / (2 * Math.PI) * 272]; };
      s += line(L(0, 0), L(3, 0), 'ex-axis') + line(L(0, 0), L(0, 2 * Math.PI), 'ex-axis');
      for (var k = 1; k <= 3; k++) s += line(L(k, 0), L(k, 2 * Math.PI), 'ex-line');
      for (k = 1; k <= 4; k++) s += line(L(0, k * Math.PI / 2), L(3, k * Math.PI / 2), 'ex-line');
      s += '<polygon class="ex-square vo-polar" points="' + pts([L(r, ph), L(r + h, ph), L(r + h, ph + h), L(r, ph + h)]) + '"/>';
      s += '<text class="ex-lbl" x="' + num(L(3, 0)[0] - 4) + '" y="312">r</text><text class="ex-lbl" x="6" y="' + num(L(0, 2 * Math.PI)[1] + 4) + '">φ</text>';
      /* rechts: x-y-Ebene */
      var cx = 318, cy = 160, u = 40;
      var R = function (rr, pp) { return [cx + rr * Math.cos(pp) * u, cy - rr * Math.sin(pp) * u]; };
      s += line([cx - 118, cy], [cx + 118, cy], 'ex-axis') + line([cx, cy - 150], [cx, cy + 150], 'ex-axis');
      for (k = 1; k <= 2; k++) s += '<circle class="ex-line vo-ring" cx="' + cx + '" cy="' + cy + '" r="' + k * u + '"/>';
      var sec = [], n = 24, j;
      for (j = 0; j <= n; j++) sec.push(R(r, ph + h * j / n));
      for (j = n; j >= 0; j--) sec.push(R(r + h, ph + h * j / n));
      s += '<polygon class="ex-square vo-polar" points="' + pts(sec) + '"/>';
      s += line([cx, cy], R(r + h + 0.25, ph), 'vo-shift');
      s += '<text class="ex-lbl" x="' + (cx + 104) + '" y="' + (cy - 8) + '">x</text><text class="ex-lbl" x="' + (cx + 8) + '" y="' + (cy - 136) + '">y</text>';
      svg.innerHTML = s;
      var rd = {}; panel.querySelectorAll('[data-r]').forEach(function (x) { rd[x.getAttribute('data-r')] = x; });
      var a0 = h * h, a1 = ((r + h) * (r + h) - r * r) / 2 * h;
      rd.a0.textContent = (Math.round(a0 * 10000) / 10000).toString().replace('.', ',');
      rd.a1.textContent = (Math.round(a1 * 10000) / 10000).toString().replace('.', ',');
      rd.q.textContent = (Math.round(a1 / a0 * 1000) / 1000).toString().replace('.', ',') + ' = r + Δr/2';
      rd.det.textContent = fmt(r);
    }

    function setMode(m) {
      mode = m;
      host.querySelectorAll('[data-mode]').forEach(function (b) { var on = b.getAttribute('data-mode') === m; b.classList.toggle('is-on', on); b.setAttribute('aria-pressed', on); });
      svg.setAttribute('aria-label', m === 'lin' ? 'Ein Quadrat und sein Bild unter einer linearen Abbildung mit Verschiebung' : 'Ein Rechteck in Polarkoordinaten und sein Bild, ein Kreisringstück');
      if (m === 'lin') buildLin(); else buildPolar();
    }
    host.querySelectorAll('[data-mode]').forEach(function (b) { b.addEventListener('click', function () { setMode(b.getAttribute('data-mode')); }); });
    setMode('lin');
  }

  /* ---------- Interaktive Skizze: Richtungsfeld einer Differentialgleichung ---------- */
  function odeExplorable(host) {
    var W = 440, H = 300, xmin = -3, xmax = 3, ymin = -3, ymax = 3;
    var sx = W / (xmax - xmin), sy = H / (ymax - ymin);
    var odes = {
      growth: { label: "y' = y", f: function (x, y) { return y; } },
      logistic: { label: "y' = y (1 − y)", f: function (x, y) { return y * (1 - y); } },
      linear: { label: "y' = x − y", f: function (x, y) { return x - y; } },
      forced: { label: "y' = −y + sin x", f: function (x, y) { return -y + Math.sin(x); } },
      square: { label: "y' = y²", f: function (x, y) { return y * y; } }
    };
    host.innerHTML =
      '<div class="ex-grid">' +
      '<svg class="ex-svg" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Richtungsfeld einer Differentialgleichung mit einer Lösungskurve"></svg>' +
      '<div class="ex-panel">' +
      '<div class="ex-presets">' + Object.keys(odes).map(function (k) { return '<button type="button" data-ode="' + k + '">' + odes[k].label + '</button>'; }).join('') + '</div>' +
      '<label class="ex-slider">Anfangswert y(0)<input type="range" min="-3" max="3" step="0.1" value="0.5" data-k="y0"><output></output></label>' +
      '<dl class="ex-read"><dt>Gleichung</dt><dd data-r="eq"></dd><dt>Lösung durch (0, y₀)</dt><dd data-r="sol"></dd></dl>' +
      '<p class="ex-hint" data-r="hint"></p>' +
      '</div></div>';
    var svg = host.querySelector('svg'), slider = host.querySelector('input[type=range]'), out = host.querySelector('output');
    var reads = {}; host.querySelectorAll('[data-r]').forEach(function (r) { reads[r.getAttribute('data-r')] = r; });
    var cur = 'logistic';
    function P(x, y) { return [(x - xmin) * sx, (ymax - y) * sy]; }
    function draw() {
      var f = odes[cur].f, y0 = +slider.value; out.value = fmt(y0);
      var s = '';
      var ax = P(0, 0);
      s += '<line class="ex-axis" x1="0" y1="' + ax[1] + '" x2="' + W + '" y2="' + ax[1] + '"/><line class="ex-axis" x1="' + ax[0] + '" y1="0" x2="' + ax[0] + '" y2="' + H + '"/>';
      for (var i = 0; i <= 14; i++) for (var j = 0; j <= 14; j++) {
        var x = xmin + (xmax - xmin) * i / 14, y = ymin + (ymax - ymin) * j / 14;
        var m = f(x, y), ang = Math.atan2(-m * sy, sx), L = 7;
        var p = P(x, y);
        s += '<line class="ex-field" x1="' + (p[0] - Math.cos(ang) * L).toFixed(1) + '" y1="' + (p[1] - Math.sin(ang) * L).toFixed(1) + '" x2="' + (p[0] + Math.cos(ang) * L).toFixed(1) + '" y2="' + (p[1] + Math.sin(ang) * L).toFixed(1) + '"/>';
      }
      function integrate(dir) {
        var pts = [], x = 0, y = y0, h = 0.02 * dir, blew = false;
        for (var n = 0; n < 400; n++) {
          pts.push(P(x, y));
          var k1 = f(x, y), k2 = f(x + h / 2, y + h / 2 * k1), k3 = f(x + h / 2, y + h / 2 * k2), k4 = f(x + h, y + h * k3);
          y += h / 6 * (k1 + 2 * k2 + 2 * k3 + k4); x += h;
          if (x < xmin || x > xmax) break;
          if (Math.abs(y) > 3.6) { blew = true; pts.push(P(x, Math.max(-3.6, Math.min(3.6, y)))); break; }
        }
        return { pts: pts, blew: blew };
      }
      var fwd = integrate(1), bwd = integrate(-1);
      var all = bwd.pts.reverse().concat(fwd.pts);
      s += '<polyline class="ex-sol" points="' + all.map(function (p) { return p[0].toFixed(1) + ',' + p[1].toFixed(1); }).join(' ') + '"/>';
      var p0 = P(0, y0);
      s += '<circle class="ex-start" cx="' + p0[0] + '" cy="' + p0[1] + '" r="4.5"/>';
      svg.innerHTML = s;
      reads.eq.textContent = odes[cur].label;
      reads.sol.textContent = 'y(0) = ' + fmt(y0);
      var hints = {
        growth: 'Exponentielles Wachstum: y = y₀·eˣ. Jede Lösung ist ein Vielfaches derselben Kurve.',
        logistic: 'Logistisches Wachstum: y = 0 und y = 1 sind konstante Lösungen. Alles dazwischen läuft gegen 1.',
        linear: 'Lineare DGL: alle Lösungen nähern sich der Geraden y = x − 1 an.',
        forced: 'Gedämpft und angeregt: langfristig bleibt nur die periodische Antwort auf sin x übrig.',
        square: 'Achtung: y = 1/(1/y₀ − x) explodiert in endlicher Zeit – die Lösung existiert nicht auf ganz ℝ.'
      };
      reads.hint.textContent = hints[cur] + (fwd.blew || bwd.blew ? ' (Die Kurve verlässt hier den Bildausschnitt.)' : '');
      host.querySelectorAll('[data-ode]').forEach(function (b) { b.classList.toggle('is-on', b.getAttribute('data-ode') === cur); });
    }
    slider.addEventListener('input', draw);
    host.querySelectorAll('[data-ode]').forEach(function (b) { b.addEventListener('click', function () { cur = b.getAttribute('data-ode'); draw(); }); });
    draw();
  }

  /* ---------- Interaktive Skizze: Fixpunktiteration (Spinnwebdiagramm) ---------- */
  function cobwebExplorable(host) {
    var W = 440, H = 320, pad = 34, lo = 0, hi = 2;
    var s = (H - 2 * pad) / (hi - lo);
    function P(x, y) { return [pad + (x - lo) * s + 40, H - pad - (y - lo) * s]; }
    var maps = {
      cos: { label: 'g(x) = cos x', g: function (x) { return Math.cos(x); }, d: function (x) { return -Math.sin(x); }, I: [0, 1],
        hint: 'cos bildet [0, 1] in sich ab, |g′| ≤ sin 1 ≈ 0,84 < 1: Kontraktion. Der Fixpunkt x* ≈ 0,739 ist die Lösung von cos x = x.' },
      lin: { label: 'g(x) = x/2 + 1/2', g: function (x) { return x / 2 + 0.5; }, d: function () { return 0.5; }, I: [0, 2],
        hint: 'Lineare Kontraktion mit λ = 1/2: Der Abstand zum Fixpunkt 1 halbiert sich in jedem Schritt.' },
      heron: { label: 'g(x) = x/2 + 1/x', g: function (x) { return x / 2 + 1 / x; }, d: function (x) { return 0.5 - 1 / (x * x); }, I: [1, 2],
        hint: 'Heron-Verfahren für √2: Kontraktion auf [1, 2]. Nahe x* ist g′(x*) = 0 – deshalb konvergiert es rasend schnell.' },
      steep: { label: 'g(x) = 2,2 − 1,4 x', g: function (x) { return 2.2 - 1.4 * x; }, d: function () { return -1.4; }, I: [0, 2],
        hint: 'Keine Kontraktion: |g′| = 1,4 > 1. Der Fixpunkt existiert (x* ≈ 0,917), aber die Iteration läuft spiralförmig davon.' }
    };
    host.innerHTML =
      '<div class="ex-grid">' +
      '<svg class="ex-svg" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Spinnwebdiagramm der Fixpunktiteration"></svg>' +
      '<div class="ex-panel">' +
      '<div class="ex-presets">' + Object.keys(maps).map(function (k) { return '<button type="button" data-map="' + k + '">' + maps[k].label + '</button>'; }).join('') + '</div>' +
      '<label class="ex-slider">Startwert x₀<input type="range" min="0.05" max="1.95" step="0.01" value="0.2"><output></output></label>' +
      '<dl class="ex-read"><dt>g(I) ⊂ I</dt><dd data-r="self"></dd><dt>λ = max |g′| auf I</dt><dd data-r="q"></dd><dt>x₁ … x₆</dt><dd data-r="iter"></dd><dt>Schritte für Fehler &lt; 10⁻⁶</dt><dd data-r="steps"></dd></dl>' +
      '<p class="ex-hint" data-r="hint"></p>' +
      '</div></div>';
    var svg = host.querySelector('svg'), slider = host.querySelector('input[type=range]'), out = host.querySelector('output');
    var reads = {}; host.querySelectorAll('[data-r]').forEach(function (r) { reads[r.getAttribute('data-r')] = r; });
    var cur = 'cos';
    function clampPt(x, y) { return P(Math.max(lo - 0.1, Math.min(hi + 0.1, x)), Math.max(lo - 0.1, Math.min(hi + 0.1, y))); }
    function draw() {
      var m = maps[cur], x0 = +slider.value;
      out.value = fmt(x0);
      var a = P(lo, lo), b = P(hi, hi), s1 = P(m.I[0], lo), s2 = P(m.I[1], hi);
      var str = '<rect class="ex-band" x="' + s1[0].toFixed(1) + '" y="' + s2[1].toFixed(1) + '" width="' + (s2[0] - s1[0]).toFixed(1) + '" height="' + (s1[1] - s2[1]).toFixed(1) + '"/>';
      str += '<line class="ex-axis" x1="' + a[0] + '" y1="' + a[1] + '" x2="' + (b[0] + 8) + '" y2="' + a[1] + '"/><line class="ex-axis" x1="' + a[0] + '" y1="' + a[1] + '" x2="' + a[0] + '" y2="' + (b[1] - 8) + '"/>';
      str += '<line class="ex-diag" x1="' + a[0] + '" y1="' + a[1] + '" x2="' + b[0] + '" y2="' + b[1] + '"/>';
      var pts = [];
      for (var i = 0; i <= 120; i++) {
        var x = lo + 0.02 + (hi - lo - 0.02) * i / 120, y = m.g(x);
        if (y > hi + 0.3 || y < lo - 0.3) continue;
        pts.push(P(x, y));
      }
      str += '<polyline class="ex-cob" points="' + pts.map(function (p) { return p[0].toFixed(1) + ',' + p[1].toFixed(1); }).join(' ') + '"/>';
      // Iteration
      var xs = [x0], web = [clampPt(x0, lo)];
      for (var n = 0; n < 40; n++) {
        var nx = m.g(xs[n]); xs.push(nx);
        if (n < 14) { web.push(clampPt(xs[n], nx)); web.push(clampPt(nx, nx)); }
        if (!isFinite(nx) || Math.abs(nx) > 50) break;
      }
      str += '<polyline class="ex-web" points="' + web.map(function (p) { return p[0].toFixed(1) + ',' + p[1].toFixed(1); }).join(' ') + '"/>';
      var p0 = P(x0, lo);
      str += '<circle class="ex-iter" cx="' + p0[0].toFixed(1) + '" cy="' + p0[1].toFixed(1) + '" r="4"/>';
      // Fixpunkt (Bisektion auf g(x) − x)
      var fl = lo + 0.02, fh = hi, fx = null;
      if ((m.g(fl) - fl) * (m.g(fh) - fh) <= 0) {
        for (var k = 0; k < 60; k++) { var mid = (fl + fh) / 2; if ((m.g(fl) - fl) * (m.g(mid) - mid) <= 0) fh = mid; else fl = mid; }
        fx = (fl + fh) / 2;
        var pf = P(fx, fx);
        str += '<circle class="ex-fix" cx="' + pf[0].toFixed(1) + '" cy="' + pf[1].toFixed(1) + '" r="5"/>';
        str += '<text class="ex-lbl" x="' + (pf[0] + 8).toFixed(1) + '" y="' + (pf[1] + 16).toFixed(1) + '">x*</text>';
      }
      str += '<text class="ex-lbl" x="' + (b[0] - 30) + '" y="' + (b[1] + 2) + '">y = x</text>';
      svg.innerHTML = str;
      // Kennzahlen auf I
      var q = 0, selfmap = true;
      for (var j = 0; j <= 200; j++) {
        var t = m.I[0] + (m.I[1] - m.I[0]) * j / 200, gv = m.g(t);
        q = Math.max(q, Math.abs(m.d(t)));
        if (gv < m.I[0] - 1e-9 || gv > m.I[1] + 1e-9) selfmap = false;
      }
      reads.self.textContent = selfmap ? 'ja' : 'nein';
      reads.q.textContent = fmt(q) + (q < 1 ? ' < 1' : ' ≥ 1');
      reads.iter.textContent = xs.slice(1, 7).map(function (v) { return isFinite(v) && Math.abs(v) < 50 ? fmt(v) : '∞'; }).join(' · ');
      var d01 = Math.abs(xs[1] - xs[0]);
      if (q < 1 && selfmap && x0 >= m.I[0] && x0 <= m.I[1]) {
        reads.steps.textContent = d01 < 1e-12 ? '0' : String(Math.max(0, Math.ceil(Math.log(1e-6 * (1 - q) / d01) / Math.log(q)))) + ' (A-priori-Schranke)';
      } else {
        reads.steps.textContent = q >= 1 ? 'keine Garantie – q ≥ 1' : 'x₀ liegt außerhalb von I';
      }
      reads.hint.textContent = m.hint;
      reads.hint.classList.toggle('is-bad', q >= 1);
      host.querySelectorAll('[data-map]').forEach(function (bt) { bt.classList.toggle('is-on', bt.getAttribute('data-map') === cur); });
    }
    slider.addEventListener('input', draw);
    host.querySelectorAll('[data-map]').forEach(function (bt) {
      bt.addEventListener('click', function () {
        cur = bt.getAttribute('data-map');
        var I = maps[cur].I; slider.value = Math.min(I[1], Math.max(I[0], +slider.value)).toFixed(2);
        draw();
      });
    });
    draw();
  }

  /* ---------- Interaktive Skizze: implizit definierte Funktionen ---------- */
  function implicitExplorable(host) {
    var W = 440, H = 300, u = 76, cx = W / 2, cy = H / 2;
    function P(x, y) { return [cx + x * u, cy - y * u]; }
    var curves = {
      circle: { label: 'Kreis x² + y² = 1', t: [0, 2 * Math.PI], t0: 0.9,
        p: function (t) { return [Math.cos(t), Math.sin(t)]; },
        grad: function (x, y) { return [2 * x, 2 * y]; } },
      cubic: { label: 'y³ + y − x = 0', t: [-1.15, 1.15], t0: 0.5,
        p: function (t) { return [t * t * t + t, t]; },
        grad: function () { return [-1, 0]; }, gradY: function (x, y) { return 3 * y * y + 1; } },
      lemni: { label: 'Lemniskate (x² + y²)² = 2(x² − y²)', t: [0, 2 * Math.PI], t0: 0.6,
        p: function (t) { var d = 1 + Math.sin(t) * Math.sin(t); return [Math.SQRT2 * Math.cos(t) / d, Math.SQRT2 * Math.sin(t) * Math.cos(t) / d]; },
        grad: function (x, y) { var r = x * x + y * y; return [4 * x * r - 4 * x, 4 * y * r + 4 * y]; } }
    };
    host.innerHTML =
      '<div class="ex-grid">' +
      '<svg class="ex-svg" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Kurve F(x,y) = 0 mit Punkt, Tangente und lokalem Funktionsgraphen"></svg>' +
      '<div class="ex-panel">' +
      '<div class="ex-presets">' + Object.keys(curves).map(function (k) { return '<button type="button" data-curve="' + k + '">' + curves[k].label + '</button>'; }).join('') + '</div>' +
      '<label class="ex-slider">Punkt P auf der Kurve<input type="range" min="0" max="1000" step="1" value="200"><output></output></label>' +
      '<dl class="ex-read"><dt>P = (x, y)</dt><dd data-r="p"></dd><dt>∂F/∂x, ∂F/∂y</dt><dd data-r="grad"></dd><dt>g′(x) = −F_x / F_y</dt><dd data-r="slope"></dd></dl>' +
      '<p class="ex-hint" data-r="hint"></p>' +
      '</div></div>';
    var svg = host.querySelector('svg'), slider = host.querySelector('input[type=range]'), out = host.querySelector('output');
    var reads = {}; host.querySelectorAll('[data-r]').forEach(function (r) { reads[r.getAttribute('data-r')] = r; });
    var cur = 'circle';
    function tOf(v) { var c = curves[cur]; return c.t[0] + (c.t[1] - c.t[0]) * v / 1000; }
    function gradAt(c, x, y) { var g = c.grad(x, y); if (c.gradY) g = [g[0], c.gradY(x, y)]; return g; }
    function draw() {
      var c = curves[cur], t = tOf(+slider.value), pt = c.p(t), x = pt[0], y = pt[1];
      var g = gradAt(c, x, y), gn = Math.hypot(g[0], g[1]);
      out.value = Math.round(+slider.value / 10) + ' %';
      var str = '<line class="ex-axis" x1="0" y1="' + cy + '" x2="' + W + '" y2="' + cy + '"/><line class="ex-axis" x1="' + cx + '" y1="0" x2="' + cx + '" y2="' + H + '"/>';
      var pts = [];
      for (var i = 0; i <= 400; i++) { var q = c.p(c.t[0] + (c.t[1] - c.t[0]) * i / 400); pts.push(P(q[0], q[1])); }
      str += '<polyline class="ex-curve" points="' + pts.map(function (p) { return p[0].toFixed(1) + ',' + p[1].toFixed(1); }).join(' ') + '"/>';
      var singular = gn < 0.15, vertical = !singular && Math.abs(g[1]) < 0.08 * gn;
      if (!singular && !vertical) {
        // Lokales Stück, solange x(t) streng monoton bleibt
        var piece = [], dt = (c.t[1] - c.t[0]) / 600, sgn = Math.sign(c.p(t + dt)[0] - c.p(t - dt)[0]);
        [-1, 1].forEach(function (dir) {
          var part = [], tt = t, prev = c.p(t)[0];
          for (var k = 0; k < 140; k++) {
            tt += dir * dt;
            if (tt < c.t[0] || tt > c.t[1]) break;
            var q2 = c.p(tt);
            if (Math.sign(q2[0] - prev) !== dir * sgn) break;
            var gg = gradAt(c, q2[0], q2[1]);
            if (Math.abs(gg[1]) < 0.08 * Math.hypot(gg[0], gg[1])) break;
            prev = q2[0]; part.push(P(q2[0], q2[1]));
          }
          if (dir < 0) piece = part.reverse().concat([P(x, y)]); else piece = piece.concat(part);
        });
        str += '<polyline class="ex-piece" points="' + piece.map(function (p) { return p[0].toFixed(1) + ',' + p[1].toFixed(1); }).join(' ') + '"/>';
      }
      if (!singular) {
        var tx = -g[1] / gn, ty = g[0] / gn, L = 1.1;
        var a = P(x - tx * L, y - ty * L), b = P(x + tx * L, y + ty * L);
        str += '<line class="ex-tangent" x1="' + a[0].toFixed(1) + '" y1="' + a[1].toFixed(1) + '" x2="' + b[0].toFixed(1) + '" y2="' + b[1].toFixed(1) + '"/>';
      }
      var pp = P(x, y);
      str += '<circle class="ex-point' + (singular || vertical ? ' is-bad' : '') + '" cx="' + pp[0].toFixed(1) + '" cy="' + pp[1].toFixed(1) + '" r="5.5"/>';
      str += '<text class="ex-lbl" x="' + (pp[0] + 9).toFixed(1) + '" y="' + (pp[1] - 9).toFixed(1) + '">P</text>';
      svg.innerHTML = str;
      reads.p.textContent = '(' + fmt(x) + '; ' + fmt(y) + ')';
      reads.grad.textContent = fmt(g[0]) + ' ; ' + fmt(g[1]);
      reads.slope.textContent = singular || vertical ? '— nicht definiert' : fmt(-g[0] / g[1]);
      var hint;
      if (singular) hint = 'Singulärer Punkt: ∇F = 0. Hier kreuzen sich zwei Kurvenäste – weder nach y noch nach x lokal auflösbar.';
      else if (vertical) hint = '∂F/∂y = 0: Die Kurve steht senkrecht. Lokal gehören zu einem x zwei y-Werte – keine Funktion y = g(x). Nach x = h(y) wäre sie aber auflösbar, weil ∂F/∂x ≠ 0.';
      else if (cur === 'cubic') hint = '∂F/∂y = 3y² + 1 > 0 überall: Die Gleichung ist an jeder Stelle nach y auflösbar – hier sogar global, obwohl man g nicht explizit hinschreiben möchte.';
      else hint = '∂F/∂y ≠ 0: Nahe P ist die Kurve der Graph einer Funktion y = g(x) (gold). Die Tangente hat die Steigung g′(x) = −F_x/F_y.';
      reads.hint.textContent = hint;
      reads.hint.classList.toggle('is-bad', singular || vertical);
      host.querySelectorAll('[data-curve]').forEach(function (bt) { bt.classList.toggle('is-on', bt.getAttribute('data-curve') === cur); });
    }
    slider.addEventListener('input', draw);
    host.querySelectorAll('[data-curve]').forEach(function (bt) {
      bt.addEventListener('click', function () {
        cur = bt.getAttribute('data-curve');
        var c = curves[cur]; slider.value = Math.round((c.t0 - c.t[0]) / (c.t[1] - c.t[0]) * 1000);
        draw();
      });
    });
    slider.value = Math.round((curves[cur].t0 - curves[cur].t[0]) / (curves[cur].t[1] - curves[cur].t[0]) * 1000);
    draw();
  }

  /* ---------- Interaktive Skizze: Wahrheitstafel-Labor ---------- */
  function truthExplorable(host) {
    var PREC = { iff: 1, imp: 2, or: 3, and: 4, not: 5, v: 6 };
    var SYM = { iff: '⇔', imp: '⇒', or: '∨', and: '∧' };
    var presets = [
      ['Implikation', 'ϕ ⇒ ψ'],
      ['Modus ponens', 'ϕ ∧ (ϕ ⇒ ψ) ⇒ ψ'],
      ['Kontraposition', '(ϕ ⇒ ψ) ⇔ (¬ψ ⇒ ¬ϕ)'],
      ['Umkehrung?', '(ϕ ⇒ ψ) ⇔ (ψ ⇒ ϕ)'],
      ['Bauernregel', 'ϕ ⇒ ψ ∨ ¬ψ'],
      ['Widerspruch', '(¬ϕ ⇒ χ ∧ ¬χ) ⇒ ϕ']
    ];
    host.innerHTML =
      '<div class="ex-stack">' +
      '<div class="tt-input"><input type="text" spellcheck="false" autocomplete="off" aria-label="Formel eingeben" /></div>' +
      '<div class="tt-keys">' + ['ϕ', 'ψ', 'χ'].map(function (k) { return '<button type="button" data-ins="' + k + '">' + k + '</button>'; }).join('') +
      '<span class="tt-sep"></span>' + ['¬', '∧', '∨', '⇒', '⇔', '(', ')'].map(function (k) { return '<button type="button" data-ins="' + k + '" aria-label="' + k + ' einfügen">' + k + '</button>'; }).join('') +
      '<span class="tt-sep"></span><button type="button" data-ins="back" aria-label="Zeichen löschen">⌫</button><button type="button" data-ins="clear" aria-label="Formel leeren">C</button></div>' +
      '<div class="ex-presets">' + presets.map(function (p, i) { return '<button type="button" data-p="' + i + '">' + p[0] + '</button>'; }).join('') + '</div>' +
      '<p class="tt-parsed" data-r="parsed"></p>' +
      '<div class="tt-wrap" data-r="table"></div>' +
      '<div class="tt-bar"><label><input type="checkbox" data-r="self" checked /> Übungsmodus: Ergebnisspalte selbst ausfüllen</label><button class="tt-check" type="button" data-r="check" hidden>Prüfen</button></div>' +
      '<p class="ex-hint" data-r="hint"></p>' +
      '<p class="tt-parsed">Tastatur: Variablen sind einzelne Buchstaben; <code>!</code> oder <code>~</code> für ¬, <code>&amp;</code> für ∧, <code>|</code> für ∨, <code>-&gt;</code> oder <code>=&gt;</code> für ⇒, <code>&lt;-&gt;</code> oder <code>&lt;=&gt;</code> für ⇔.</p>' +
      '</div>';
    var input = host.querySelector('input[type=text]');
    var reads = {}; host.querySelectorAll('[data-r]').forEach(function (r) { reads[r.getAttribute('data-r')] = r; });
    var guesses = {};

    function tokenize(str) {
      var t = [], i = 0;
      var map = [['<->', 'iff'], ['<=>', 'iff'], ['->', 'imp'], ['=>', 'imp'], ['&&', 'and'], ['||', 'or'],
        ['⇔', 'iff'], ['↔', 'iff'], ['⇒', 'imp'], ['→', 'imp'], ['∧', 'and'], ['&', 'and'], ['∨', 'or'], ['|', 'or'],
        ['¬', 'not'], ['!', 'not'], ['~', 'not'], ['(', '('], [')', ')']];
      outer: while (i < str.length) {
        var ch = str[i];
        if (/\s/.test(ch)) { i++; continue; }
        for (var k = 0; k < map.length; k++) {
          if (str.substr(i, map[k][0].length) === map[k][0]) { t.push({ t: map[k][1] }); i += map[k][0].length; continue outer; }
        }
        if (/[A-Za-zα-ωϕϑϱ]/.test(ch)) { t.push({ t: 'v', n: ch }); i++; continue; }
        throw new Error('Unbekanntes Zeichen „' + ch + '“');
      }
      return t;
    }
    function parse(tokens) {
      var pos = 0;
      function peek() { return tokens[pos] && tokens[pos].t; }
      function iff() { var l = imp(); while (peek() === 'iff') { pos++; l = { op: 'iff', a: l, b: imp() }; } return l; }
      function imp() { var l = or(); if (peek() === 'imp') { pos++; return { op: 'imp', a: l, b: imp() }; } return l; }
      function or() { var l = and(); while (peek() === 'or') { pos++; l = { op: 'or', a: l, b: and() }; } return l; }
      function and() { var l = not(); while (peek() === 'and') { pos++; l = { op: 'and', a: l, b: not() }; } return l; }
      function not() { if (peek() === 'not') { pos++; return { op: 'not', a: not() }; } return atom(); }
      function atom() {
        var tk = tokens[pos];
        if (!tk) throw new Error('Die Formel endet zu früh');
        if (tk.t === 'v') { pos++; return { op: 'v', n: tk.n }; }
        if (tk.t === '(') { pos++; var e = iff(); if (peek() !== ')') throw new Error('Es fehlt eine schließende Klammer'); pos++; return e; }
        throw new Error('An Stelle ' + (pos + 1) + ' wird eine Variable oder „(“ erwartet');
      }
      if (!tokens.length) throw new Error('empty');
      var e = iff();
      if (pos < tokens.length) throw new Error(tokens[pos].t === ')' ? 'Eine Klammer „)“ zu viel' : 'Zwischen zwei Teilformeln fehlt eine Verknüpfung');
      return e;
    }
    function show(e) {
      if (e.op === 'v') return e.n;
      if (e.op === 'not') { var s = show(e.a); return '¬' + (PREC[e.a.op] < PREC.not ? '(' + s + ')' : s); }
      var p = PREC[e.op], l = show(e.a), r = show(e.b);
      // ⇒ und ⇔ untereinander immer klammern – formal unnötig, aber besser lesbar
      if (PREC[e.a.op] < p || (e.op === 'imp' && PREC[e.a.op] === p) || (p <= 2 && PREC[e.a.op] <= 2)) l = '(' + l + ')';
      if (PREC[e.b.op] < p || (e.op !== 'imp' && PREC[e.b.op] === p) || (p <= 2 && PREC[e.b.op] <= 2)) r = '(' + r + ')';
      return l + ' ' + SYM[e.op] + ' ' + r;
    }
    function full(e, top) {
      if (e.op === 'v') return e.n;
      if (e.op === 'not') return '¬' + full(e.a, false);
      var s = full(e.a, false) + ' ' + SYM[e.op] + ' ' + full(e.b, false);
      return top ? s : '(' + s + ')';
    }
    function ev(e, env) {
      switch (e.op) {
        case 'v': return env[e.n];
        case 'not': return !ev(e.a, env);
        case 'and': return ev(e.a, env) && ev(e.b, env);
        case 'or': return ev(e.a, env) || ev(e.b, env);
        case 'imp': return !ev(e.a, env) || ev(e.b, env);
        case 'iff': return ev(e.a, env) === ev(e.b, env);
      }
    }
    function wf(b) { return b ? 'w' : 'f'; }

    var state = null;
    function build() {
      var str = input.value;
      guesses = {};
      reads.check.hidden = !reads.self.checked;
      try {
        var tree = parse(tokenize(str));
      } catch (err) {
        state = null;
        reads.table.innerHTML = '';
        reads.parsed.innerHTML = err.message === 'empty' ? 'Gib eine Formel ein – zum Beispiel ϕ ⇒ ψ.' : '<span class="tt-error">' + err.message + '</span>';
        reads.hint.textContent = '';
        reads.hint.classList.remove('is-bad');
        return;
      }
      var vars = [], cols = [], seen = {};
      (function walk(e) {
        if (e.op === 'v') { if (vars.indexOf(e.n) < 0) vars.push(e.n); return; }
        walk(e.a); if (e.b) walk(e.b);
        var k = show(e); if (!seen[k]) { seen[k] = 1; cols.push(e); }
      })(tree);
      if (vars.length > 4) {
        state = null; reads.table.innerHTML = '';
        reads.parsed.innerHTML = '<span class="tt-error">Höchstens vier verschiedene Variablen – sonst wird die Tafel unübersichtlich.</span>';
        reads.hint.textContent = ''; return;
      }
      if (!cols.length) cols.push(tree);
      var rows = [], n = vars.length;
      for (var r = 0; r < (1 << n); r++) {
        var env = {};
        vars.forEach(function (v, i) { env[v] = !((r >> (n - 1 - i)) & 1); });
        rows.push(env);
      }
      state = { tree: tree, vars: vars, cols: cols, rows: rows };
      reads.parsed.innerHTML = 'Gelesen als: <span>' + full(tree, true) + '</span>';
      render(false);
    }
    function render(checked) {
      var st = state, self = reads.self.checked;
      var h = '<table class="tt"><thead><tr>' + st.vars.map(function (v, i) { return '<th' + (i === st.vars.length - 1 ? ' class="tt-var"' : '') + '>' + v + '</th>'; }).join('') +
        st.cols.map(function (c, i) { return '<th' + (i === st.cols.length - 1 ? ' class="tt-final"' : '') + '>' + show(c) + '</th>'; }).join('') + '</tr></thead><tbody>';
      var ok = 0;
      st.rows.forEach(function (env, r) {
        h += '<tr>' + st.vars.map(function (v, i) { var b = env[v]; return '<td class="' + (b ? '' : 'is-f') + (i === st.vars.length - 1 ? ' tt-var' : '') + '">' + wf(b) + '</td>'; }).join('');
        st.cols.forEach(function (c, i) {
          var b = ev(c, env), last = i === st.cols.length - 1;
          if (last && self) {
            var g = guesses[r], cls = 'tt-cell';
            if (checked && g !== undefined) { cls += (g === b ? ' is-ok' : ' is-wrong'); if (g === b) ok++; }
            h += '<td class="tt-final"><button type="button" class="' + cls + '" data-row="' + r + '" aria-label="Zeile ' + (r + 1) + ' ausfüllen">' + (g === undefined ? '?' : wf(g)) + '</button></td>';
          } else {
            h += '<td class="' + (b ? '' : 'is-f') + (last ? ' tt-final' : '') + '">' + wf(b) + '</td>';
          }
        });
        h += '</tr>';
      });
      reads.table.innerHTML = h + '</tbody></table>';
      reads.table.querySelectorAll('.tt-cell').forEach(function (b) {
        b.addEventListener('click', function () {
          var r = +b.getAttribute('data-row');
          guesses[r] = guesses[r] === undefined ? true : !guesses[r];
          render(false);
        });
      });
      var total = st.rows.length, trues = st.rows.filter(function (env) { return ev(st.tree, env); }).length;
      var hint, bad = false;
      if (self && !checked) {
        hint = 'Du bist dran: Tippe in der goldenen Spalte auf jedes ?, um w oder f einzutragen, und drücke dann „Prüfen“. Die Spalten links helfen dir. Die fertige Lösung siehst du, wenn du den Übungsmodus ausschaltest.';
      } else if (self && checked) {
        bad = ok < total;
        hint = ok + ' von ' + total + ' Zeilen richtig.' + (bad ? ' Die rot markierten Zeilen noch einmal ansehen – Tipp: die Spalten links helfen.' : ' Perfekt – ' + verdict(trues, total));
      } else {
        hint = verdict(trues, total);
      }
      reads.hint.textContent = hint;
      reads.hint.classList.toggle('is-bad', bad);
    }
    function verdict(trues, total) {
      if (trues === total) return 'Tautologie: In jeder der ' + total + ' Zeilen steht w. Damit taugt die Formel als logischer Schluss.';
      if (trues === 0) return 'Kontradiktion: Die Formel ist in jeder Zeile falsch.';
      return 'Keine Tautologie: wahr in ' + trues + ' von ' + total + ' Zeilen. Schon eine Zeile mit f genügt als Gegenbeispiel.';
    }
    host.querySelectorAll('[data-ins]').forEach(function (b) {
      b.addEventListener('click', function () {
        var k = b.getAttribute('data-ins'), v = input.value, s = input.selectionStart == null ? v.length : input.selectionStart, e = input.selectionEnd == null ? v.length : input.selectionEnd;
        if (k === 'clear') { input.value = ''; s = 0; }
        else if (k === 'back') { if (s === e && s > 0) s--; input.value = v.slice(0, s) + v.slice(e); }
        else {
          var ins = /[¬()]/.test(k) ? k : (/[ϕψχ]/.test(k) ? k : ' ' + k + ' ');
          input.value = v.slice(0, s) + ins + v.slice(e); s += ins.length;
        }
        input.focus(); try { input.setSelectionRange(s, s); } catch (err) {}
        build();
      });
    });
    host.querySelectorAll('[data-p]').forEach(function (b) {
      b.addEventListener('click', function () {
        input.value = presets[+b.getAttribute('data-p')][1];
        host.querySelectorAll('[data-p]').forEach(function (x) { x.classList.toggle('is-on', x === b); });
        build();
      });
    });
    input.addEventListener('input', function () { host.querySelectorAll('[data-p]').forEach(function (x) { x.classList.remove('is-on'); }); build(); });
    reads.self.addEventListener('change', function () { guesses = {}; reads.check.hidden = !reads.self.checked; if (state) render(false); });
    reads.check.addEventListener('click', function () { if (state) render(true); });
    input.value = presets[0][1];
    host.querySelector('[data-p="0"]').classList.add('is-on');
    build();
  }

  /* ---------- Interaktive Skizze: Venn-Diagramm mit definierenden Bedingungen ---------- */
  function vennExplorable(host) {
    var W = 420, H = 300, CA = [150, 150], CB = [270, 150], R = 95;
    var conds = {
      even: { label: 'n ist gerade', f: function (n) { return n % 2 === 0; } },
      odd: { label: 'n ist ungerade', f: function (n) { return n % 2 === 1; } },
      three: { label: 'n ist durch 3 teilbar', f: function (n) { return n % 3 === 0; } },
      prime: { label: 'n ist eine Primzahl', f: function (n) { return [2, 3, 5, 7, 11].indexOf(n) >= 0; } },
      small: { label: 'n < 7', f: function (n) { return n < 7; } },
      square: { label: 'n ist eine Quadratzahl', f: function (n) { return [1, 4, 9].indexOf(n) >= 0; } }
    };
    var ops = {
      cap: { label: 'A ∩ B', logic: 'x ∈ A ∧ x ∈ B', f: function (a, b) { return a && b; } },
      cup: { label: 'A ∪ B', logic: 'x ∈ A ∨ x ∈ B', f: function (a, b) { return a || b; } },
      amb: { label: 'A \\ B', logic: 'x ∈ A ∧ x ∉ B', f: function (a, b) { return a && !b; } },
      bma: { label: 'B \\ A', logic: 'x ∈ B ∧ x ∉ A', f: function (a, b) { return b && !a; } }
    };
    var slots = {
      ab: [[198, 118], [222, 118], [192, 150], [228, 150], [198, 182], [222, 182]],
      a: [[92, 125], [92, 175], [126, 95], [126, 150], [126, 205], [160, 118], [160, 182]],
      b: [[328, 125], [328, 175], [294, 95], [294, 150], [294, 205], [260, 118], [260, 182]],
      o: [[40, 34], [110, 30], [210, 36], [310, 30], [380, 34], [110, 272], [210, 266], [310, 272], [380, 270], [30, 110], [30, 190], [390, 110], [390, 190]]
    };
    function opts(sel) { return Object.keys(conds).map(function (k) { return '<option value="' + k + '"' + (k === sel ? ' selected' : '') + '>' + conds[k].label + '</option>'; }).join(''); }
    host.innerHTML =
      '<div class="ex-grid">' +
      '<svg class="ex-svg" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Venn-Diagramm der Mengen A und B in M = {1, …, 12}"></svg>' +
      '<div class="ex-panel">' +
      '<label class="ex-field-l">A = { n ∈ M | Bedingung }<select data-s="A">' + opts('even') + '</select></label>' +
      '<label class="ex-field-l">B = { n ∈ M | Bedingung }<select data-s="B">' + opts('three') + '</select></label>' +
      '<div class="ex-presets">' + Object.keys(ops).map(function (k) { return '<button type="button" data-op="' + k + '">' + ops[k].label + '</button>'; }).join('') + '</div>' +
      '<dl class="ex-read"><dt>A</dt><dd data-r="A"></dd><dt>B</dt><dd data-r="B"></dd><dt data-r="opl"></dt><dd data-r="res"></dd><dt>A ⊆ B?</dt><dd data-r="sub"></dd></dl>' +
      '<p class="ex-hint" data-r="hint"></p>' +
      '</div></div>';
    var svg = host.querySelector('svg'), selA = host.querySelector('[data-s=A]'), selB = host.querySelector('[data-s=B]');
    var reads = {}; host.querySelectorAll('[data-r]').forEach(function (r) { reads[r.getAttribute('data-r')] = r; });
    var cur = 'cap';
    var uid = 'v' + Math.random().toString(36).slice(2, 7);
    function setStr(arr) { return arr.length ? '{' + arr.join(', ') + '}' : '∅'; }
    function draw() {
      var fa = conds[selA.value].f, fb = conds[selB.value].f, op = ops[cur];
      var circA = '<circle cx="' + CA[0] + '" cy="' + CA[1] + '" r="' + R + '"/>', circB = '<circle cx="' + CB[0] + '" cy="' + CB[1] + '" r="' + R + '"/>';
      var s = '<defs><clipPath id="' + uid + 'ca">' + circA + '</clipPath><clipPath id="' + uid + 'cb">' + circB + '</clipPath>' +
        '<mask id="' + uid + 'ma"><rect width="' + W + '" height="' + H + '" fill="#fff"/><circle cx="' + CA[0] + '" cy="' + CA[1] + '" r="' + R + '" fill="#000"/></mask>' +
        '<mask id="' + uid + 'mb"><rect width="' + W + '" height="' + H + '" fill="#fff"/><circle cx="' + CB[0] + '" cy="' + CB[1] + '" r="' + R + '" fill="#000"/></mask></defs>';
      s += '<rect class="ex-uni" x="14" y="14" width="' + (W - 28) + '" height="' + (H - 28) + '" rx="10"/>';
      var reg = function (c, attr) { return '<circle class="ex-region" cx="' + c[0] + '" cy="' + c[1] + '" r="' + R + '" ' + attr + '/>'; };
      if (cur === 'cap') s += reg(CA, 'clip-path="url(#' + uid + 'cb)"');
      if (cur === 'cup') s += '<g style="opacity:1">' + reg(CA, 'mask="url(#' + uid + 'mb)"') + reg(CB, '') + '</g>';
      if (cur === 'amb') s += reg(CA, 'mask="url(#' + uid + 'mb)"');
      if (cur === 'bma') s += reg(CB, 'mask="url(#' + uid + 'ma)"');
      s += '<circle class="ex-set" cx="' + CA[0] + '" cy="' + CA[1] + '" r="' + R + '"/><circle class="ex-set" cx="' + CB[0] + '" cy="' + CB[1] + '" r="' + R + '"/>';
      s += '<text class="ex-lbl" x="62" y="70">A</text><text class="ex-lbl" x="350" y="70">B</text><text class="ex-lbl" x="24" y="282">M</text>';
      var used = { ab: 0, a: 0, b: 0, o: 0 }, A = [], B = [], res = [];
      for (var n = 1; n <= 12; n++) {
        var ia = fa(n), ib = fb(n), key = ia && ib ? 'ab' : ia ? 'a' : ib ? 'b' : 'o';
        var p = slots[key][used[key]++], inn = op.f(ia, ib);
        if (ia) A.push(n); if (ib) B.push(n); if (inn) res.push(n);
        s += '<text class="ex-num' + (inn ? ' is-in' : '') + '" x="' + p[0] + '" y="' + p[1] + '">' + n + '</text>';
      }
      svg.innerHTML = s;
      reads.A.textContent = setStr(A);
      reads.B.textContent = setStr(B);
      reads.opl.textContent = op.label;
      reads.res.textContent = setStr(res);
      var bad = A.filter(function (x) { return B.indexOf(x) < 0; });
      reads.sub.textContent = bad.length ? 'nein – ' + bad[0] + ' ∈ A, aber ' + bad[0] + ' ∉ B' : 'ja – jedes Element von A liegt in B';
      reads.hint.textContent = op.label + ' = { x ∈ M | ' + op.logic + ' }' + (res.length ? '' : ' – hier ist das die leere Menge.') + (selA.value === selB.value ? ' Gleiche Bedingungen: A = B.' : '');
      host.querySelectorAll('[data-op]').forEach(function (bt) { bt.classList.toggle('is-on', bt.getAttribute('data-op') === cur); });
    }
    selA.addEventListener('change', draw); selB.addEventListener('change', draw);
    host.querySelectorAll('[data-op]').forEach(function (bt) { bt.addEventListener('click', function () { cur = bt.getAttribute('data-op'); draw(); }); });
    draw();
  }

  /* ---------- Interaktive Skizze: Quantoren auf einem Gitter ---------- */
  function quantorExplorable(host) {
    var N = 6, W = 380, H = 330, ox = 62, oy = 286, st = 48;
    function P(x, y) { return [ox + (x - 1) * st, oy - (y - 1) * st]; }
    var rels = {
      sum7: { label: 'x + y = 7', f: function (x, y) { return x + y === 7; } },
      le: { label: 'x ≤ y', f: function (x, y) { return x <= y; } },
      lt: { label: 'x < y', f: function (x, y) { return x < y; }, note: { ae: ' Auf ℝ wäre diese Aussage wahr (nimm y = x + 1) – in der endlichen Menge M fehlt zu x = 6 ein größeres y.' } },
      div: { label: 'x teilt y', f: function (x, y) { return y % x === 0; } },
      eq: { label: 'x = y', f: function (x, y) { return x === y; } }
    };
    var stm = [
      { k: 'aa', txt: '∀x ∈ M : ∀y ∈ M : ϕ(x, y)', neg: '∃x ∈ M : ∃y ∈ M : ¬ϕ(x, y)' },
      { k: 'ae', txt: '∀x ∈ M : ∃y ∈ M : ϕ(x, y)', neg: '∃x ∈ M : ∀y ∈ M : ¬ϕ(x, y)' },
      { k: 'ea', txt: '∃y ∈ M : ∀x ∈ M : ϕ(x, y)', neg: '∀y ∈ M : ∃x ∈ M : ¬ϕ(x, y)' },
      { k: 'ee', txt: '∃x ∈ M : ∃y ∈ M : ϕ(x, y)', neg: '∀x ∈ M : ∀y ∈ M : ¬ϕ(x, y)' }
    ];
    host.innerHTML =
      '<div class="ex-grid">' +
      '<svg class="ex-svg" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Gitter aller Paare (x, y) mit x, y aus {1, …, 6}"></svg>' +
      '<div class="ex-panel">' +
      '<div class="ex-presets">' + Object.keys(rels).map(function (k) { return '<button type="button" data-rel="' + k + '">ϕ(x, y): ' + rels[k].label + '</button>'; }).join('') + '</div>' +
      '<div class="q-list">' + stm.map(function (s, i) { return '<button type="button" data-q="' + i + '"><span>' + s.txt + '</span><span class="q-badge"></span></button>'; }).join('') + '</div>' +
      '<p class="ex-hint" data-r="hint"></p>' +
      '</div></div>';
    var svg = host.querySelector('svg'), hint = host.querySelector('[data-r=hint]');
    var cur = 'sum7', sel = 1;
    function range() { var a = []; for (var i = 1; i <= N; i++) a.push(i); return a; }
    function evalAll(f) {
      var M = range();
      var colHas = M.map(function (x) { return M.filter(function (y) { return f(x, y); }); });
      var rowAll = M.filter(function (y) { return M.every(function (x) { return f(x, y); }); });
      var firstFalse = null, firstTrue = null;
      M.forEach(function (x) { M.forEach(function (y) { if (f(x, y)) { if (!firstTrue) firstTrue = [x, y]; } else if (!firstFalse) firstFalse = [x, y]; }); });
      return {
        aa: !firstFalse, ae: colHas.every(function (c) { return c.length; }), ea: rowAll.length > 0, ee: !!firstTrue,
        colHas: colHas, rowAll: rowAll, firstFalse: firstFalse, firstTrue: firstTrue
      };
    }
    function mark(x, y, bad) { var p = P(x, y); return '<circle class="ex-qmark' + (bad ? ' is-bad' : '') + '" cx="' + p[0] + '" cy="' + p[1] + '" r="13"/>'; }
    function colBand(x, bad) { var p = P(x, N); return '<rect class="ex-qband' + (bad ? ' is-bad' : '') + '" x="' + (p[0] - 20) + '" y="' + (p[1] - 20) + '" width="40" height="' + ((N - 1) * st + 40) + '" rx="10"/>'; }
    function rowBand(y, bad) { var p = P(1, y); return '<rect class="ex-qband' + (bad ? ' is-bad' : '') + '" x="' + (p[0] - 20) + '" y="' + (p[1] - 20) + '" width="' + ((N - 1) * st + 40) + '" height="40" rx="10"/>'; }
    function draw() {
      var f = rels[cur].f, r = evalAll(f), M = range(), s = '', h = '', bad = false;
      var k = stm[sel].k;
      // Hervorhebungen (unter den Punkten)
      if (k === 'ae') {
        if (r.ae) { M.forEach(function (x) { s += mark(x, r.colHas[x - 1][0], false); }); h = 'Wahr: In jeder Spalte x gibt es mindestens einen goldenen Punkt – markiert ist je ein passendes y. Das y darf von x abhängen.'; }
        else { var x0 = M.filter(function (x) { return !r.colHas[x - 1].length; })[0]; s += colBand(x0, true); bad = true; h = 'Falsch: In der Spalte x = ' + x0 + ' ist kein Punkt golden – für x = ' + x0 + ' gibt es kein passendes y. Das ist der Zeuge für die Negation.'; }
      } else if (k === 'ea') {
        if (r.ea) { s += rowBand(r.rowAll[0], false); h = 'Wahr: Die ganze Zeile y = ' + r.rowAll[0] + ' ist golden – dieses eine y passt für alle x gleichzeitig.'; }
        else { M.forEach(function (y) { var x = M.filter(function (x) { return !f(x, y); })[0]; s += mark(x, y, true); }); bad = true; h = 'Falsch: Keine Zeile ist komplett golden. In jeder Zeile y ist ein Gegenbeispiel x markiert – kein einzelnes y passt für alle x.'; }
      } else if (k === 'aa') {
        if (r.aa) h = 'Wahr: Alle 36 Punkte sind golden.';
        else { s += mark(r.firstFalse[0], r.firstFalse[1], true); bad = true; h = 'Falsch: Ein einziges Gegenbeispiel genügt – ϕ(' + r.firstFalse[0] + ', ' + r.firstFalse[1] + ') ist falsch.'; }
      } else {
        if (r.ee) { s += mark(r.firstTrue[0], r.firstTrue[1], false); h = 'Wahr: Ein Zeuge genügt – ϕ(' + r.firstTrue[0] + ', ' + r.firstTrue[1] + ') ist wahr.'; }
        else { bad = true; h = 'Falsch: Kein einziger Punkt ist golden.'; }
      }
      // Achsen und Punkte
      M.forEach(function (i) {
        var px = P(i, 1), py = P(1, i);
        s += '<text class="ex-num" x="' + px[0] + '" y="' + (oy + 26) + '">' + i + '</text>';
        s += '<text class="ex-num" x="' + (ox - 30) + '" y="' + py[1] + '">' + i + '</text>';
      });
      s += '<text class="ex-lbl" x="' + (ox + (N - 1) * st + 22) + '" y="' + (oy + 30) + '">x</text><text class="ex-lbl" x="' + (ox - 36) + '" y="' + (oy - (N - 1) * st - 26) + '">y</text>';
      M.forEach(function (x) { M.forEach(function (y) { var p = P(x, y); s += '<circle class="ex-qdot' + (f(x, y) ? ' is-true' : '') + '" cx="' + p[0] + '" cy="' + p[1] + '" r="7"/>'; }); });
      svg.innerHTML = s;
      host.querySelectorAll('[data-q]').forEach(function (b, i) {
        var v = r[stm[i].k], badge = b.querySelector('.q-badge');
        badge.textContent = v ? 'wahr' : 'falsch';
        badge.className = 'q-badge ' + (v ? 'is-w' : 'is-f');
        b.classList.toggle('is-on', i === sel);
      });
      if (rels[cur].note && rels[cur].note[k]) h += rels[cur].note[k];
      hint.textContent = h + ' Negation: ¬(' + stm[sel].txt + ') ⇔ ' + stm[sel].neg + '.';
      hint.classList.toggle('is-bad', bad);
      host.querySelectorAll('[data-rel]').forEach(function (b) { b.classList.toggle('is-on', b.getAttribute('data-rel') === cur); });
    }
    host.querySelectorAll('[data-rel]').forEach(function (b) { b.addEventListener('click', function () { cur = b.getAttribute('data-rel'); draw(); }); });
    host.querySelectorAll('[data-q]').forEach(function (b) { b.addEventListener('click', function () { sel = +b.getAttribute('data-q'); draw(); }); });
    draw();
  }

  /* ---------- Interaktive Skizze: Relationen-Labor ---------- */
  function relationExplorable(host) {
    var N = 6, X = [1, 2, 3, 4, 5, 6];
    var presets = {
      teiler: { label: 'Teilerrelation x | y', f: function (x, y) { return y % x === 0; } },
      le: { label: 'x ≤ y', f: function (x, y) { return x <= y; } },
      lt: { label: 'x < y', f: function (x, y) { return x < y; } },
      mod2: { label: 'x ≡ y mod 2', f: function (x, y) { return (x - y) % 2 === 0; } },
      mod3: { label: 'x ≡ y mod 3', f: function (x, y) { return (x - y) % 3 === 0; } },
      eq: { label: 'x = y', f: function (x, y) { return x === y; } },
      leer: { label: 'leer', f: function () { return false; } }
    };
    host.innerHTML =
      '<div class="ex-grid">' +
      '<div class="rel-wrap"><div class="rel-grid" role="grid" aria-label="Relationstabelle: Zeile x, Spalte y"></div><p class="rel-axis">Zeile \\(x\\), Spalte \\(y\\): golden heißt \\(xRy\\)</p></div>' +
      '<div class="ex-panel">' +
      '<div class="ex-presets">' + Object.keys(presets).map(function (k) { return '<button type="button" data-rel="' + k + '">' + presets[k].label + '</button>'; }).join('') + '</div>' +
      '<dl class="ex-read"><dt>reflexiv</dt><dd data-r="refl"></dd><dt>symmetrisch</dt><dd data-r="sym"></dd><dt>anti-symmetrisch</dt><dd data-r="anti"></dd><dt>transitiv</dt><dd data-r="trans"></dd></dl>' +
      '<p class="ex-hint" data-r="hint"></p>' +
      '</div></div>';
    var grid = host.querySelector('.rel-grid');
    var reads = {}; host.querySelectorAll('[data-r]').forEach(function (r) { reads[r.getAttribute('data-r')] = r; });
    var R = [];
    function setPreset(k) { var f = presets[k].f; R = X.map(function (x) { return X.map(function (y) { return f(x, y); }); }); draw(k); }
    function has(x, y) { return R[x - 1][y - 1]; }
    function check() {
      var res = { refl: null, sym: null, anti: null, trans: null, incomparable: null };
      X.forEach(function (x) { if (!res.refl && !has(x, x)) res.refl = x; });
      X.forEach(function (x) { X.forEach(function (y) {
        if (!res.sym && has(x, y) && !has(y, x)) res.sym = [x, y];
        if (!res.anti && x !== y && has(x, y) && has(y, x)) res.anti = [x, y];
        if (!res.incomparable && x < y && !has(x, y) && !has(y, x)) res.incomparable = [x, y];
        X.forEach(function (z) { if (!res.trans && has(x, y) && has(y, z) && !has(x, z)) res.trans = [x, y, z]; });
      }); });
      return res;
    }
    function ok(b, txt) { return '<span class="rel-' + (b ? 'ok' : 'no') + '">' + (b ? '✓ ja' : '✗ nein') + '</span>' + (txt ? ' <span class="rel-why">' + txt + '</span>' : ''); }
    function draw(active) {
      var h = '<span class="rel-h"></span>' + X.map(function (y) { return '<span class="rel-h">' + y + '</span>'; }).join('');
      X.forEach(function (x) {
        h += '<span class="rel-h">' + x + '</span>';
        X.forEach(function (y) {
          h += '<button type="button" class="rel-cell' + (has(x, y) ? ' is-on' : '') + (x === y ? ' is-diag' : '') + '" data-x="' + x + '" data-y="' + y + '" aria-pressed="' + has(x, y) + '" aria-label="(' + x + ', ' + y + ')"></button>';
        });
      });
      grid.innerHTML = h;
      grid.querySelectorAll('.rel-cell').forEach(function (c) {
        c.addEventListener('click', function () {
          var x = +c.getAttribute('data-x'), y = +c.getAttribute('data-y');
          R[x - 1][y - 1] = !R[x - 1][y - 1]; draw(null);
        });
      });
      var r = check();
      reads.refl.innerHTML = ok(!r.refl, r.refl ? '(' + r.refl + ', ' + r.refl + ') fehlt' : '');
      reads.sym.innerHTML = ok(!r.sym, r.sym ? r.sym[0] + 'R' + r.sym[1] + ', aber nicht ' + r.sym[1] + 'R' + r.sym[0] : '');
      reads.anti.innerHTML = ok(!r.anti, r.anti ? r.anti[0] + 'R' + r.anti[1] + ' und ' + r.anti[1] + 'R' + r.anti[0] : '');
      reads.trans.innerHTML = ok(!r.trans, r.trans ? r.trans[0] + 'R' + r.trans[1] + ', ' + r.trans[1] + 'R' + r.trans[2] + ', aber nicht ' + r.trans[0] + 'R' + r.trans[2] : '');
      var hint;
      if (!r.refl && !r.sym && !r.trans) {
        var seen = {}, classes = [];
        X.forEach(function (x) { if (seen[x]) return; var c = X.filter(function (y) { return has(x, y); }); c.forEach(function (y) { seen[y] = 1; }); classes.push('{' + c.join(', ') + '}'); });
        hint = 'Äquivalenzrelation: reflexiv, symmetrisch und transitiv. Die ' + classes.length + ' Klassen ' + classes.join(', ') + ' zerlegen X.' + (!r.anti ? ' (Zugleich eine Halbordnung – das geht nur bei der Gleichheit.)' : '');
      } else if (!r.refl && !r.anti && !r.trans) {
        hint = r.incomparable ? 'Halbordnung, aber keine Totalordnung: ' + r.incomparable[0] + ' und ' + r.incomparable[1] + ' sind nicht vergleichbar.' : 'Totalordnung: eine Halbordnung, in der je zwei Elemente vergleichbar sind.';
      } else if (r.refl && !r.anti && !r.trans && X.every(function (x) { return !has(x, x); })) {
        hint = 'Keine Halbordnung, weil nicht reflexiv – eine sogenannte strikte Ordnung wie „<“.';
      } else {
        hint = 'Weder Halbordnung noch Äquivalenzrelation. Schalte Felder an oder aus, bis alle nötigen Eigenschaften erfüllt sind.';
      }
      reads.hint.textContent = hint;
      host.querySelectorAll('[data-rel]').forEach(function (b) { b.classList.toggle('is-on', b.getAttribute('data-rel') === active); });
    }
    host.querySelectorAll('[data-rel]').forEach(function (b) { b.addEventListener('click', function () { setPreset(b.getAttribute('data-rel')); }); });
    setPreset('teiler');
  }

  /* ---------- Interaktive Skizze: Abbildungs-Labor ---------- */
  function mappingExplorable(host) {
    var W = 360, H = 300, X = [1, 2, 3, 4], NAMES = ['a', 'b', 'c', 'd', 'e'];
    var presets = {
      bij: { label: 'bijektiv', n: 4, f: [1, 3, 0, 2] },
      inj: { label: 'injektiv, nicht surjektiv', n: 5, f: [0, 2, 3, 4] },
      sur: { label: 'surjektiv, nicht injektiv', n: 3, f: [0, 1, 2, 1] },
      none: { label: 'weder noch', n: 4, f: [0, 0, 2, 2] }
    };
    host.innerHTML =
      '<div class="ex-grid">' +
      '<svg class="ex-svg" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Abbildung f von X nach Y als Pfeildiagramm"></svg>' +
      '<div class="ex-panel">' +
      '<div class="ex-presets">' + Object.keys(presets).map(function (k) { return '<button type="button" data-map="' + k + '">' + presets[k].label + '</button>'; }).join('') + '</div>' +
      '<label class="ex-slider">|Y|<input type="range" min="2" max="5" step="1" value="4"><output></output></label>' +
      '<dl class="ex-read"><dt>f(X)</dt><dd data-r="img"></dd><dt>injektiv</dt><dd data-r="inj"></dd><dt>surjektiv</dt><dd data-r="sur"></dd><dt>f⁻¹</dt><dd data-r="inv"></dd></dl>' +
      '<p class="ex-hint" data-r="hint"></p>' +
      '</div></div>';
    var svg = host.querySelector('svg'), slider = host.querySelector('input[type=range]'), out = host.querySelector('output');
    var reads = {}; host.querySelectorAll('[data-r]').forEach(function (r) { reads[r.getAttribute('data-r')] = r; });
    var n = 4, f = [1, 3, 0, 2], sel = null, active = 'bij';
    function py(i, cnt) { var step = cnt > 1 ? Math.min(62, 210 / (cnt - 1)) : 0; return Math.round(160 + (i - (cnt - 1) / 2) * step); }
    function draw() {
      out.value = n;
      var s = '<ellipse class="ex-set" cx="90" cy="160" rx="44" ry="122"/><ellipse class="ex-set" cx="270" cy="160" rx="44" ry="122"/>';
      s += '<text class="ex-lbl" x="80" y="26">X</text><text class="ex-lbl" x="262" y="26">Y</text><text class="ex-lbl" x="174" y="26">f</text>';
      X.forEach(function (x, i) {
        var y1 = py(i, 4), y2 = py(f[i], n), dx = 270 - 90, len = Math.hypot(dx - 28, y2 - y1), ux = (dx - 28) / len, uy = (y2 - y1) / len;
        var ex = 256, ey = y2, hx = ex - ux * 9, hy = ey - uy * 9;
        s += '<line class="ex-arrow" x1="104" y1="' + y1 + '" x2="' + ex + '" y2="' + ey + '"/>';
        s += '<polygon class="ex-arrow-head" points="' + ex + ',' + ey + ' ' + (hx - uy * 4).toFixed(1) + ',' + (hy + ux * 4).toFixed(1) + ' ' + (hx + uy * 4).toFixed(1) + ',' + (hy - ux * 4).toFixed(1) + '"/>';
      });
      var hits = NAMES.slice(0, n).map(function (_, j) { return f.filter(function (v) { return v === j; }).length; });
      X.forEach(function (x, i) {
        s += '<g class="map-node' + (sel === i ? ' is-sel' : '') + '" data-x="' + i + '" tabindex="0" role="button" aria-label="Element ' + x + ' auswählen"><circle cx="90" cy="' + py(i, 4) + '" r="13"/><text x="90" y="' + (py(i, 4) + 5) + '">' + x + '</text></g>';
      });
      NAMES.slice(0, n).forEach(function (nm, j) {
        s += '<g class="map-node map-y' + (hits[j] === 0 ? ' is-miss' : hits[j] > 1 ? ' is-multi' : '') + (sel !== null ? ' is-target' : '') + '" data-y="' + j + '" tabindex="0" role="button" aria-label="Bild ' + nm + ' wählen"><circle cx="270" cy="' + py(j, n) + '" r="13"/><text x="270" y="' + (py(j, n) + 5) + '">' + nm + '</text></g>';
      });
      svg.innerHTML = s;
      svg.querySelectorAll('[data-x]').forEach(function (g) { var a = function () { sel = +g.getAttribute('data-x'); active = null; draw(); }; g.addEventListener('click', a); g.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); a(); } }); });
      svg.querySelectorAll('[data-y]').forEach(function (g) { var a = function () { if (sel === null) return; f[sel] = +g.getAttribute('data-y'); sel = null; active = null; draw(); }; g.addEventListener('click', a); g.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); a(); } }); });
      var img = NAMES.slice(0, n).filter(function (_, j) { return hits[j] > 0; });
      var dup = hits.indexOf(Math.max.apply(null, hits)), miss = hits.indexOf(0);
      var inj = Math.max.apply(null, hits) <= 1, sur = miss < 0;
      reads.img.textContent = '{' + img.join(', ') + '}';
      reads.inj.innerHTML = inj ? '<span class="rel-ok">✓ ja</span>' : '<span class="rel-no">✗ nein</span> <span class="rel-why">' + X.filter(function (_, i) { return f[i] === dup; }).map(function (x) { return 'f(' + x + ')'; }).join(' = ') + ' = ' + NAMES[dup] + '</span>';
      reads.sur.innerHTML = sur ? '<span class="rel-ok">✓ ja</span>' : '<span class="rel-no">✗ nein</span> <span class="rel-why">' + NAMES[miss] + ' wird nicht getroffen</span>';
      reads.inv.textContent = inj && sur ? NAMES.slice(0, n).map(function (nm, j) { return nm + ' ↦ ' + X[f.indexOf(j)]; }).join(', ') : 'existiert nicht';
      var hint = sel !== null ? 'Wähle rechts das Bild von ' + X[sel] + '.' :
        n < 4 ? '|Y| < |X|: Zwei Elemente müssen dasselbe Bild haben – injektiv ist hier unmöglich.' :
        n > 4 ? '|Y| > |X|: Mindestens ein Element von Y bleibt übrig – surjektiv ist hier unmöglich.' :
        '|X| = |Y|: Hier sind injektiv, surjektiv und bijektiv gleichwertig – probiere es aus.';
      reads.hint.textContent = hint;
      host.querySelectorAll('[data-map]').forEach(function (b) { b.classList.toggle('is-on', b.getAttribute('data-map') === active); });
    }
    slider.addEventListener('input', function () { n = +slider.value; f = f.map(function (v, i) { return Math.min(v, n - 1); }); sel = null; active = null; draw(); });
    host.querySelectorAll('[data-map]').forEach(function (b) { b.addEventListener('click', function () { var p = presets[b.getAttribute('data-map')]; n = p.n; slider.value = n; f = p.f.slice(); sel = null; active = b.getAttribute('data-map'); draw(); }); });
    draw();
  }

  /* ---------- Interaktive Skizze: Lagrange – Höhenlinien und Nebenbedingung ---------- */
  function lagrangeExplorable(host) {
    var W = 440, H = 300, u = 92, cx = W / 2, cy = H / 2;
    function P(x, y) { return [cx + x * u, cy - y * u]; }
    function pts(arr) { return arr.map(function (p) { var q = P(p[0], p[1]); return q[0].toFixed(1) + ',' + q[1].toFixed(1); }).join(' '); }
    var funcs = {
      lin: { label: 'f = x + y', f: function (x, y) { return x + y; }, g: function () { return [1, 1]; }, cs: [-2.5, -2, -1.5, -1, -0.5, 0, 0.5, 1, 1.5, 2, 2.5],
        level: function (c) { return [[[-3, c + 3], [3, c - 3]]]; }, t0: 0.3 },
      prod: { label: 'f = x · y', f: function (x, y) { return x * y; }, g: function (x, y) { return [y, x]; }, cs: [-1, -0.5, -0.25, 0.25, 0.5, 1],
        level: function (c) {
          if (Math.abs(c) < 1e-9) return [[[-3, 0], [3, 0]], [[0, -2], [0, 2]]];
          var a = [], b = [];
          for (var i = 0; i <= 120; i++) { var x = 0.05 + 2.4 * i / 120, y = c / x; if (Math.abs(y) < 1.8) { a.push([x, y]); b.push([-x, -y]); } }
          return [a, b];
        }, t0: 0.4 },
      quad: { label: 'f = x² + 2y²', f: function (x, y) { return x * x + 2 * y * y; }, g: function (x, y) { return [2 * x, 4 * y]; }, cs: [0.5, 1, 1.5, 2, 3, 4],
        level: function (c) { var a = []; for (var i = 0; i <= 160; i++) { var s = 2 * Math.PI * i / 160; a.push([Math.sqrt(c) * Math.cos(s), Math.sqrt(c / 2) * Math.sin(s)]); } return [a]; }, t0: 0.6 }
    };
    host.innerHTML =
      '<div class="ex-grid">' +
      '<svg class="ex-svg" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Höhenlinien von f, der Einheitskreis als Nebenbedingung und die Gradienten im Punkt P"></svg>' +
      '<div class="ex-panel">' +
      '<div class="ex-presets">' + Object.keys(funcs).map(function (k) { return '<button type="button" data-fn="' + k + '">' + funcs[k].label + '</button>'; }).join('') + '</div>' +
      '<label class="ex-slider">Punkt P auf dem Kreis<input type="range" min="0" max="360" step="1" value="20"><output></output></label>' +
      '<dl class="ex-read"><dt>P = (x, y)</dt><dd data-r="p"></dd><dt>f(P)</dt><dd data-r="f"></dd><dt>∇f(P)</dt><dd data-r="gf"></dd><dt>∇h(P)</dt><dd data-r="gh"></dd><dt>λ mit ∇f + λ∇h</dt><dd data-r="lam"></dd></dl>' +
      '<p class="ex-hint" data-r="hint"></p>' +
      '</div></div>';
    var svg = host.querySelector('svg'), slider = host.querySelector('input[type=range]'), out = host.querySelector('output');
    var reads = {}; host.querySelectorAll('[data-r]').forEach(function (r) { reads[r.getAttribute('data-r')] = r; });
    var cur = 'lin';
    function arrow(x, y, v, cls) {
      var n = Math.hypot(v[0], v[1]); if (n < 1e-9) return '';
      var L = 0.62, ex = x + v[0] / n * L, ey = y + v[1] / n * L, a = P(x, y), b = P(ex, ey);
      var ang = Math.atan2(b[1] - a[1], b[0] - a[0]), s = 8;
      var h1 = [b[0] - s * Math.cos(ang - 0.4), b[1] - s * Math.sin(ang - 0.4)], h2 = [b[0] - s * Math.cos(ang + 0.4), b[1] - s * Math.sin(ang + 0.4)];
      return '<line class="' + cls + '" x1="' + a[0].toFixed(1) + '" y1="' + a[1].toFixed(1) + '" x2="' + b[0].toFixed(1) + '" y2="' + b[1].toFixed(1) + '"/>' +
        '<polygon class="' + cls + '-head" points="' + b[0].toFixed(1) + ',' + b[1].toFixed(1) + ' ' + h1[0].toFixed(1) + ',' + h1[1].toFixed(1) + ' ' + h2[0].toFixed(1) + ',' + h2[1].toFixed(1) + '"/>';
    }
    function draw() {
      var F = funcs[cur], t = +slider.value * Math.PI / 180, x = Math.cos(t), y = Math.sin(t);
      var c = F.f(x, y), gf = F.g(x, y), gh = [2 * x, 2 * y];
      out.value = slider.value + '°';
      var str = '<line class="ex-axis" x1="0" y1="' + cy + '" x2="' + W + '" y2="' + cy + '"/><line class="ex-axis" x1="' + cx + '" y1="0" x2="' + cx + '" y2="' + H + '"/>';
      F.cs.forEach(function (cc) { F.level(cc).forEach(function (seg) { str += '<polyline class="ex-level" points="' + pts(seg) + '"/>'; }); });
      var circ = []; for (var i = 0; i <= 200; i++) circ.push([Math.cos(2 * Math.PI * i / 200), Math.sin(2 * Math.PI * i / 200)]);
      str += '<polyline class="ex-curve ex-constraint" points="' + pts(circ) + '"/>';
      F.level(c).forEach(function (seg) { str += '<polyline class="ex-level-cur" points="' + pts(seg) + '"/>'; });
      str += arrow(x, y, gh, 'ex-gradh') + arrow(x, y, gf, 'ex-gradf');
      var p = P(x, y);
      var cross = gf[0] * gh[1] - gf[1] * gh[0], par = Math.abs(cross) / (Math.hypot(gf[0], gf[1]) * Math.hypot(gh[0], gh[1]) || 1) < 0.035;
      str += '<circle class="ex-point' + (par ? ' is-good' : '') + '" cx="' + p[0].toFixed(1) + '" cy="' + p[1].toFixed(1) + '" r="5.5"/>';
      str += '<text class="ex-lbl" x="' + (p[0] + (x > 0 ? -22 : 10)).toFixed(1) + '" y="' + (p[1] + (y > 0 ? 18 : -10)).toFixed(1) + '">P</text>';
      str += '<text class="ex-lbl" x="' + (cx + 0.72 * u + 4) + '" y="' + (cy + 0.72 * u + 16) + '">h = x² + y² − 1 = 0</text>';
      svg.innerHTML = str;
      reads.p.textContent = '(' + fmt(x) + '; ' + fmt(y) + ')';
      reads.f.textContent = fmt(c);
      reads.gf.textContent = '(' + fmt(gf[0]) + '; ' + fmt(gf[1]) + ')';
      reads.gh.textContent = '(' + fmt(gh[0]) + '; ' + fmt(gh[1]) + ')';
      reads.lam.textContent = par ? fmt(-(gf[0] * gh[0] + gf[1] * gh[1]) / (gh[0] * gh[0] + gh[1] * gh[1])) : '— ∇f und ∇h nicht parallel';
      reads.hint.textContent = par
        ? '∇f ist parallel zu ∇h: Die Höhenlinie von f berührt den Kreis nur. Das ist ein Kandidat für ein Extremum unter der Nebenbedingung – genau hier hat die Lagrange-Funktion einen kritischen Punkt.'
        : 'Die goldene Höhenlinie schneidet den Kreis. Läuft man auf dem Kreis weiter, wird f in eine Richtung größer und in die andere kleiner – also kein Extremum. Schiebe P, bis die Pfeile parallel sind.';
      reads.hint.classList.toggle('is-good', par);
      host.querySelectorAll('[data-fn]').forEach(function (b) { b.classList.toggle('is-on', b.getAttribute('data-fn') === cur); });
    }
    slider.addEventListener('input', draw);
    host.querySelectorAll('[data-fn]').forEach(function (b) { b.addEventListener('click', function () { cur = b.getAttribute('data-fn'); slider.value = Math.round(funcs[cur].t0 * 57.3); draw(); }); });
    draw();
  }

  /* ---------- Interaktive Skizze: erzeugte σ-Algebra auf einer endlichen Menge ---------- */
  function sigmaExplorable(host) {
    var OM = [1, 2, 3, 4], W = 440, H = 200;
    var presets = {
      eins: { label: 'eine Menge {1}', g: [[1], [], []] },
      zwei: { label: '{1, 2} und {2, 3}', g: [[1, 2], [2, 3], []] },
      zerl: { label: 'Zerlegung {1, 2}, {3, 4}', g: [[1, 2], [3, 4], []] },
      punkte: { label: 'alle Punkte', g: [[1], [2], [3]] },
      leer: { label: 'nichts', g: [[], [], []] }
    };
    var G = [[1, 2], [2, 3], []], active = 'zwei';
    host.innerHTML =
      '<div class="ex-grid">' +
      '<svg class="ex-svg" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Die Menge Ω = {1, 2, 3, 4}, eingefärbt nach den Atomen der erzeugten σ-Algebra"></svg>' +
      '<div class="ex-panel">' +
      '<div class="ex-presets">' + Object.keys(presets).map(function (k) { return '<button type="button" data-sg="' + k + '">' + presets[k].label + '</button>'; }).join('') + '</div>' +
      [0, 1, 2].map(function (r) { return '<div class="sg-row"><span class="sg-name">E<sub>' + (r + 1) + '</sub></span>' + OM.map(function (x) { return '<button type="button" class="sg-el" data-row="' + r + '" data-el="' + x + '">' + x + '</button>'; }).join('') + '</div>'; }).join('') +
      '<dl class="ex-read"><dt>Atome</dt><dd data-r="atoms"></dd><dt>Anzahl der Mengen</dt><dd data-r="count"></dd></dl>' +
      '<p class="sg-list" data-r="list"></p>' +
      '<p class="ex-hint" data-r="hint"></p>' +
      '</div></div>';
    var svg = host.querySelector('svg'), reads = {};
    host.querySelectorAll('[data-r]').forEach(function (r) { reads[r.getAttribute('data-r')] = r; });
    function setTxt(s) { return s.length ? '{' + s.join(', ') + '}' : '∅'; }
    function draw() {
      // Atome: Elemente mit gleicher Zugehörigkeit zu allen Erzeugern
      var sig = {}, atoms = [];
      OM.forEach(function (x) { var k = G.map(function (g) { return g.indexOf(x) >= 0 ? 1 : 0; }).join(''); if (!(k in sig)) { sig[k] = atoms.length; atoms.push([]); } atoms[sig[k]].push(x); });
      var k = atoms.length, sets = [];
      for (var m = 0; m < (1 << k); m++) { var s = []; atoms.forEach(function (a, i) { if (m & (1 << i)) s = s.concat(a); }); sets.push(s.sort()); }
      sets.sort(function (a, b) { return a.length - b.length || (a.join() < b.join() ? -1 : 1); });
      var cls = ['sg-a0', 'sg-a1', 'sg-a2', 'sg-a3'], str = '<rect class="ex-uni" x="20" y="22" width="' + (W - 40) + '" height="' + (H - 44) + '" rx="14"/>';
      str += '<text class="ex-lbl" x="34" y="48">Ω</text>';
      OM.forEach(function (x, i) {
        var a = atoms.findIndex(function (A) { return A.indexOf(x) >= 0; }), px = 85 + i * 90, py = H / 2 + 6;
        str += '<circle class="sg-dot ' + cls[a] + '" cx="' + px + '" cy="' + py + '" r="24"/><text class="ex-num" x="' + px + '" y="' + py + '">' + x + '</text>';
        G.forEach(function (g, r) { if (g.indexOf(x) >= 0) str += '<text class="sg-tag" x="' + px + '" y="' + (py - 34 - r * 13) + '">E' + (r + 1) + '</text>'; });
      });
      svg.innerHTML = str;
      reads.atoms.textContent = atoms.map(setTxt).join(', ');
      reads.count.textContent = '2' + '⁰¹²³⁴'[k] + ' = ' + (1 << k);
      reads.list.textContent = '⟨E⟩σ = { ' + sets.map(setTxt).join(', ') + ' }';
      reads.hint.textContent = k === 1 ? 'Ohne echte Erzeuger bleibt nur die triviale σ-Algebra {∅, Ω}.' :
        k === 4 ? 'Jedes Element ist ein eigenes Atom: Die erzeugte σ-Algebra ist die ganze Potenzmenge mit 16 Mengen.' :
        'Auf einer endlichen Menge besteht ⟨E⟩σ genau aus allen Vereinigungen von Atomen. Atome sind die kleinsten Stücke, die die Erzeuger nicht mehr trennen – darum hat ⟨E⟩σ genau 2^(Anzahl Atome) Mengen.';
      host.querySelectorAll('.sg-el').forEach(function (b) { b.classList.toggle('is-on', G[+b.getAttribute('data-row')].indexOf(+b.getAttribute('data-el')) >= 0); });
      host.querySelectorAll('[data-sg]').forEach(function (b) { b.classList.toggle('is-on', b.getAttribute('data-sg') === active); });
    }
    host.querySelectorAll('.sg-el').forEach(function (b) { b.addEventListener('click', function () {
      var r = +b.getAttribute('data-row'), x = +b.getAttribute('data-el'), i = G[r].indexOf(x);
      if (i >= 0) G[r].splice(i, 1); else G[r].push(x);
      active = null; draw();
    }); });
    host.querySelectorAll('[data-sg]').forEach(function (b) { b.addEventListener('click', function () { active = b.getAttribute('data-sg'); G = presets[active].g.map(function (g) { return g.slice(); }); draw(); }); });
    draw();
  }

  /* ---------- Interaktive Skizze: Verknüpfungstafel-Labor (§ 5) ---------- */
  function verknExplorable(host) {
    var E = [0, 1, 2];
    var presets = {
      plus: { label: '+ mod 3', f: function (a, b) { return (a + b) % 3; } },
      mal: { label: '· mod 3', f: function (a, b) { return (a * b) % 3; } },
      max: { label: 'max', f: function (a, b) { return Math.max(a, b); } },
      minus: { label: 'a − b mod 3', f: function (a, b) { return ((a - b) % 3 + 3) % 3; } },
      links: { label: 'a ∗ b = a', f: function (a) { return a; } }
    };
    var T, active = 'plus';
    function load(k) { active = k; T = E.map(function (a) { return E.map(function (b) { return presets[k].f(a, b); }); }); }
    load('plus');
    host.innerHTML =
      '<div class="ex-grid">' +
      '<div><table class="vk-table" aria-label="Verknüpfungstafel"><thead><tr><th>∗</th>' + E.map(function (b) { return '<th>' + b + '</th>'; }).join('') + '</tr></thead><tbody>' +
      E.map(function (a) { return '<tr><th>' + a + '</th>' + E.map(function (b) { return '<td><button type="button" class="vk-cell" data-a="' + a + '" data-b="' + b + '"></button></td>'; }).join('') + '</tr>'; }).join('') +
      '</tbody></table><p class="vk-note">Eintrag anklicken: 0 → 1 → 2 → 0</p></div>' +
      '<div class="ex-panel">' +
      '<div class="ex-presets">' + Object.keys(presets).map(function (k) { return '<button type="button" data-vk="' + k + '">' + presets[k].label + '</button>'; }).join('') + '</div>' +
      '<dl class="ex-read"><dt>assoziativ</dt><dd data-r="ass"></dd><dt>kommutativ</dt><dd data-r="kom"></dd><dt>Neutralelement</dt><dd data-r="neu"></dd><dt>invertierbar</dt><dd data-r="inv"></dd></dl>' +
      '<p class="ex-hint" data-r="hint"></p>' +
      '</div></div>';
    var reads = {}; host.querySelectorAll('[data-r]').forEach(function (r) { reads[r.getAttribute('data-r')] = r; });
    var ok = function (t) { return '<span class="rel-ok">✓ ja</span>' + (t ? ' <span class="rel-why">' + t + '</span>' : ''); };
    var no = function (t) { return '<span class="rel-no">✗ nein</span> <span class="rel-why">' + t + '</span>'; };
    function draw() {
      host.querySelectorAll('.vk-cell').forEach(function (c) { c.textContent = T[+c.getAttribute('data-a')][+c.getAttribute('data-b')]; });
      var op = function (a, b) { return T[a][b]; }, ass = null, kom = null, e = null, inv = [];
      E.forEach(function (a) { E.forEach(function (b) { E.forEach(function (c) { if (!ass && op(op(a, b), c) !== op(a, op(b, c))) ass = [a, b, c]; }); }); });
      E.forEach(function (a) { E.forEach(function (b) { if (!kom && op(a, b) !== op(b, a)) kom = [a, b]; }); });
      E.forEach(function (x) { if (e === null && E.every(function (g) { return op(g, x) === g && op(x, g) === g; })) e = x; });
      if (e !== null) E.forEach(function (g) { if (E.some(function (h) { return op(g, h) === e && op(h, g) === e; })) inv.push(g); });
      reads.ass.innerHTML = ass ? no('(' + ass[0] + '∗' + ass[1] + ')∗' + ass[2] + ' = ' + op(op(ass[0], ass[1]), ass[2]) + ', aber ' + ass[0] + '∗(' + ass[1] + '∗' + ass[2] + ') = ' + op(ass[0], op(ass[1], ass[2]))) : ok('alle 27 Tripel geprüft');
      reads.kom.innerHTML = kom ? no(kom[0] + '∗' + kom[1] + ' = ' + op(kom[0], kom[1]) + ', aber ' + kom[1] + '∗' + kom[0] + ' = ' + op(kom[1], kom[0])) : ok('Tafel spiegelbildlich zur Diagonale');
      reads.neu.innerHTML = e !== null ? ok('e = ' + e + ': Zeile und Spalte von ' + e + ' wiederholen die Kopfzeile') : no('keine Zeile wiederholt die Kopfzeile');
      reads.inv.innerHTML = e === null ? '<span class="rel-why">ohne Neutralelement nicht definiert</span>' : (inv.length ? '{' + inv.join(', ') + '}' : '∅') + (inv.length < 3 ? ' <span class="rel-why">' + E.filter(function (g) { return inv.indexOf(g) < 0; }).join(', ') + (inv.length < 2 ? ' haben' : ' hat') + ' kein Inverses</span>' : '');
      var stufe = ass ? 'keine Halbgruppe – die Verknüpfung ist nicht assoziativ.' : e === null ? 'eine Halbgruppe, aber kein Monoid.' : inv.length < 3 ? 'ein Monoid, aber keine Gruppe.' : (kom ? 'eine Gruppe, aber nicht abelsch.' : 'eine abelsche Gruppe.');
      reads.hint.textContent = '({0, 1, 2}, ∗) ist ' + stufe + (inv.length === 3 && !ass ? ' In einer Gruppentafel kommt jedes Element in jeder Zeile und Spalte genau einmal vor.' : '');
      host.querySelectorAll('[data-vk]').forEach(function (b) { b.classList.toggle('is-on', b.getAttribute('data-vk') === active); });
    }
    host.querySelectorAll('.vk-cell').forEach(function (c) { c.addEventListener('click', function () { var a = +c.getAttribute('data-a'), b = +c.getAttribute('data-b'); T[a][b] = (T[a][b] + 1) % 3; active = null; draw(); }); });
    host.querySelectorAll('[data-vk]').forEach(function (b) { b.addEventListener('click', function () { load(b.getAttribute('data-vk')); draw(); }); });
    draw();
  }

  /* ---------- Interaktive Skizze: offene Menge aus dyadischen Würfeln (Lemma 18.11) ---------- */
  function dyadicExplorable(host) {
    var W = 360, S = 320, off = 20, cx = 1, cy = 1, r = 0.93;
    host.innerHTML =
      '<div class="ex-grid">' +
      '<svg class="ex-svg" viewBox="0 0 ' + W + ' ' + W + '" role="img" aria-label="Kreisscheibe, gefüllt mit dyadischen Quadraten verschiedener Größe"></svg>' +
      '<div class="ex-panel">' +
      '<label class="ex-slider">Stufe k<input type="range" min="1" max="6" step="1" value="3"><output></output></label>' +
      '<dl class="ex-read"><dt>neue Würfel auf Stufe k</dt><dd data-r="neu"></dd><dt>Würfel insgesamt</dt><dd data-r="ges"></dd><dt>überdeckter Anteil von U</dt><dd data-r="ant"></dd></dl>' +
      '<p class="ex-hint" data-r="hint"></p>' +
      '</div></div>';
    var svg = host.querySelector('svg'), slider = host.querySelector('input'), out = host.querySelector('output'), reads = {};
    host.querySelectorAll('[data-r]').forEach(function (x) { reads[x.getAttribute('data-r')] = x; });
    function inside(x, y) { return (x - cx) * (x - cx) + (y - cy) * (y - cy) < r * r; }
    function draw() {
      var K = +slider.value, chosen = [], sc = S / 2;
      out.value = 'k = ' + K + ' · Kante 1/' + Math.pow(2, K);
      for (var k = 0; k <= K; k++) {
        var s = Math.pow(2, -k), n = Math.round(2 / s);
        for (var i = 0; i < n; i++) for (var j = 0; j < n; j++) {
          var x0 = i * s, y0 = j * s;
          if (!(inside(x0, y0) && inside(x0 + s, y0) && inside(x0, y0 + s) && inside(x0 + s, y0 + s))) continue;
          var covered = chosen.some(function (q) { return x0 >= q.x - 1e-12 && y0 >= q.y - 1e-12 && x0 + s <= q.x + q.s + 1e-12 && y0 + s <= q.y + q.s + 1e-12; });
          if (!covered) chosen.push({ x: x0, y: y0, s: s, k: k });
        }
      }
      var str = '<rect class="ex-uni" x="' + off + '" y="' + off + '" width="' + S + '" height="' + S + '"/>';
      chosen.forEach(function (q) {
        str += '<rect class="dy-q dy-k' + Math.min(q.k, 6) + '" x="' + (off + q.x * sc).toFixed(2) + '" y="' + (off + (2 - q.y - q.s) * sc).toFixed(2) + '" width="' + (q.s * sc).toFixed(2) + '" height="' + (q.s * sc).toFixed(2) + '"/>';
      });
      str += '<circle class="dy-u" cx="' + (off + cx * sc) + '" cy="' + (off + (2 - cy) * sc) + '" r="' + (r * sc) + '"/>';
      str += '<text class="ex-lbl" x="' + (off + 8) + '" y="' + (off + 20) + '">U</text>';
      svg.innerHTML = str;
      var neu = chosen.filter(function (q) { return q.k === K; }).length, area = chosen.reduce(function (a, q) { return a + q.s * q.s; }, 0);
      reads.neu.textContent = neu;
      reads.ges.textContent = chosen.length;
      reads.ant.textContent = Math.round(1000 * area / (Math.PI * r * r)) / 10 + ' %';
      reads.hint.textContent = 'Je zwei gewählte Würfel sind disjunkt, und jeder Punkt von U liegt ab einer Stufe in einem Würfel, weil U offen ist: Um jeden Punkt passt eine kleine Kugel, und in die passt ein kleiner Würfel. Der Rand selbst wird nie erreicht – er gehört nicht zu U.';
    }
    slider.addEventListener('input', draw);
    draw();
  }

  /* ---------- Interaktive Skizze: Untervektorraum-Detektiv (§ 6) ---------- */
  function uvrExplorable(host) {
    var W = 360, c = 180, u = 40, eps = 1e-9;
    var P = function (x, y) { return [c + x * u, c - y * u]; };
    var n2 = function (x) { var r = Math.round(x * 100) / 100; return String(r).replace('.', ','); };
    var vec = function (v) { return '(' + n2(v[0]) + ', ' + n2(v[1]) + ')'; };
    var R = function (a, b) { return a + Math.random() * (b - a); };
    var r1 = function (x) { return Math.round(x * 2) / 2; };
    var sets = {
      gerade: { label: '2x − 3y = 0', tex: 'U = \\{(x, y) : 2x - 3y = 0\\}', has: function (x, y) { return Math.abs(2 * x - 3 * y) < eps; },
        sample: function () { var s = [-1, -0.5, 0.5, 1][Math.floor(Math.random() * 4)]; return [3 * s, 2 * s]; }, fail: null,
        note: 'Gerade durch den Ursprung – Blatt 6, Aufgabe 2 (a).' },
      versch: { label: 'y = x + 1', tex: 'U = \\{(x, y) : y = x + 1\\}', has: function (x, y) { return Math.abs(y - x - 1) < eps; },
        sample: function () { var x = r1(R(-3, 2)); return [x, x + 1]; }, fail: { k: 'U1' },
        note: 'Eine verschobene Gerade ist ein affiner Unterraum (Definition 6.6), aber kein UVR.' },
      achsen: { label: 'xy = 0', tex: 'U = \\{(x, y) : xy = 0\\}', has: function (x, y) { return Math.abs(x * y) < eps; },
        sample: function () { var t = r1(R(-3, 3)) || 1; return Math.random() < .5 ? [t, 0] : [0, t]; }, fail: { k: 'U2', u: [2, 0], w: [0, 2] },
        note: 'Die Vereinigung zweier UVR ist im Allgemeinen kein UVR.' },
      halb: { label: 'x ≥ 0', tex: 'U = \\{(x, y) : x \\ge 0\\}', has: function (x) { return x >= -eps; },
        sample: function () { return [r1(R(0, 2.5)), r1(R(-2.5, 2.5))]; }, fail: { k: 'U3', u: [2, 1], l: -1 },
        note: 'Addieren geht, aber mit λ = −1 fällt man aus der Halbebene.' },
      quadrant: { label: 'x, y ≥ 0', tex: 'U = \\{(x, y) : x \\ge 0,\\ y \\ge 0\\}', has: function (x, y) { return x >= -eps && y >= -eps; },
        sample: function () { return [r1(R(0, 2)), r1(R(0, 2))]; }, fail: { k: 'U3', u: [1.5, 1], l: -1 },
        note: 'Ein „Kegel“: abgeschlossen unter + und unter λ ≥ 0, aber nicht unter negativen Skalaren.' },
      parabel: { label: 'y = x²/4', tex: 'U = \\{(x, y) : y = \\tfrac14 x^2\\}', has: function (x, y) { return Math.abs(y - x * x / 4) < eps; },
        sample: function () { var x = r1(R(-3, 3)); return [x, x * x / 4]; }, fail: { k: 'U2', u: [2, 1], w: [-2, 1] },
        note: 'Gekrümmte Mengen sind nie UVR – ein UVR des ℝ² ist {0}, eine Gerade durch 0 oder ganz ℝ².' },
      gitter: { label: 'ℤ²', tex: 'U = \\mathbb{Z}^2', has: function (x, y) { return Math.abs(x - Math.round(x)) < eps && Math.abs(y - Math.round(y)) < eps; },
        sample: function () { return [Math.round(R(-2, 2)), Math.round(R(-2, 2))]; }, fail: { k: 'U3', u: [1, 0], l: 0.5 },
        note: 'ℤ² ist eine Gruppe unter +, aber Skalare aus ℝ führen hinaus. Über dem „Körper“ ℤ gäbe es kein Problem – ℤ ist aber kein Körper.' },
      null: { label: '{0}', tex: 'U = \\{0\\}', has: function (x, y) { return Math.abs(x) < eps && Math.abs(y) < eps; },
        sample: function () { return [0, 0]; }, fail: null, note: 'Der kleinste UVR. Er enthält nur den Nullvektor.' },
      ebene: { label: 'ℝ²', tex: 'U = \\mathbb{R}^2', has: function () { return true; },
        sample: function () { return [r1(R(-2, 2)), r1(R(-2, 2))]; }, fail: null, note: 'Der ganze Raum ist immer ein UVR von sich selbst.' }
    };
    host.innerHTML =
      '<div class="ex-grid">' +
      '<svg class="ex-svg" viewBox="0 0 ' + W + ' ' + W + '" role="img" aria-label="Koordinatenebene mit der gewählten Teilmenge U und Test-Vektoren"></svg>' +
      '<div class="ex-panel">' +
      '<div class="ex-presets">' + Object.keys(sets).map(function (k) { return '<button type="button" data-uv="' + k + '">' + sets[k].label + '</button>'; }).join('') + '</div>' +
      '<dl class="ex-read"><dt>(U1) 0 ∈ U</dt><dd data-r="u1"></dd><dt>(U2) u + w ∈ U</dt><dd data-r="u2"></dd><dt>(U3) λu ∈ U</dt><dd data-r="u3"></dd></dl>' +
      '<p class="ex-hint" data-r="hint"></p>' +
      '<div class="ex-presets"><button type="button" data-probe>Zufallsprobe ziehen</button></div>' +
      '<p class="uv-probe" data-r="probe"></p>' +
      '</div></div>';
    var svg = host.querySelector('svg'), reads = {}, active = 'gerade', probe = null;
    host.querySelectorAll('[data-r]').forEach(function (r) { reads[r.getAttribute('data-r')] = r; });
    function ln(p, q, cls) { return '<line class="' + cls + '" x1="' + p[0].toFixed(1) + '" y1="' + p[1].toFixed(1) + '" x2="' + q[0].toFixed(1) + '" y2="' + q[1].toFixed(1) + '"/>'; }
    function arrow(v, cls, lbl) {
      var p = P(0, 0), q = P(v[0], v[1]), dx = q[0] - p[0], dy = q[1] - p[1], n = Math.hypot(dx, dy);
      if (n < 1) return '<circle class="' + cls + '-head" cx="' + q[0] + '" cy="' + q[1] + '" r="4"/>';
      var ux = dx / n, uy = dy / n, hx = q[0] - ux * 10, hy = q[1] - uy * 10;
      return ln(p, q, cls) + '<polygon class="' + cls + '-head" points="' + q[0].toFixed(1) + ',' + q[1].toFixed(1) + ' ' + (hx - uy * 4.5).toFixed(1) + ',' + (hy + ux * 4.5).toFixed(1) + ' ' + (hx + uy * 4.5).toFixed(1) + ',' + (hy - ux * 4.5).toFixed(1) + '"/>' +
        (lbl ? '<text class="ex-lbl" x="' + (q[0] + 6).toFixed(1) + '" y="' + (q[1] - 6).toFixed(1) + '">' + lbl + '</text>' : '');
    }
    function region(k) {
      var s = '', A = function (x, y) { return P(x, y).map(function (t) { return t.toFixed(1); }).join(','); };
      if (k === 'gerade') s = ln(P(-4.5, -3), P(4.5, 3), 'uv-set');
      if (k === 'versch') s = ln(P(-5, -4), P(3.5, 4.5), 'uv-set');
      if (k === 'achsen') s = ln(P(-4.5, 0), P(4.5, 0), 'uv-set') + ln(P(0, -4.5), P(0, 4.5), 'uv-set');
      if (k === 'halb') s = '<polygon class="uv-area" points="' + A(0, -4.5) + ' ' + A(4.5, -4.5) + ' ' + A(4.5, 4.5) + ' ' + A(0, 4.5) + '"/>' + ln(P(0, -4.5), P(0, 4.5), 'uv-set');
      if (k === 'quadrant') s = '<polygon class="uv-area" points="' + A(0, 0) + ' ' + A(4.5, 0) + ' ' + A(4.5, 4.5) + ' ' + A(0, 4.5) + '"/>' + ln(P(0, 0), P(4.5, 0), 'uv-set') + ln(P(0, 0), P(0, 4.5), 'uv-set');
      if (k === 'parabel') { var pts = []; for (var x = -4.2; x <= 4.21; x += 0.1) pts.push(A(x, x * x / 4)); s = '<polyline class="uv-set" fill="none" points="' + pts.join(' ') + '"/>'; }
      if (k === 'gitter') for (var i = -4; i <= 4; i++) for (var j = -4; j <= 4; j++) { var q = P(i, j); s += '<circle class="uv-dot" cx="' + q[0] + '" cy="' + q[1] + '" r="2.6"/>'; }
      if (k === 'null') { var o = P(0, 0); s = '<circle class="uv-dot" cx="' + o[0] + '" cy="' + o[1] + '" r="5"/>'; }
      if (k === 'ebene') s = '<rect class="uv-area" x="0" y="0" width="' + W + '" height="' + W + '"/>';
      return s;
    }
    var ok = function (t) { return '<span class="rel-ok">✓ ja</span>' + (t ? ' <span class="rel-why">' + t + '</span>' : ''); };
    var no = function (t) { return '<span class="rel-no">✗ nein</span> <span class="rel-why">' + t + '</span>'; };
    function draw() {
      var S = sets[active], s = '';
      for (var i = -4; i <= 4; i++) { s += ln(P(i, -4.5), P(i, 4.5), i === 0 ? 'ex-axis' : 'ex-line') + ln(P(-4.5, i), P(4.5, i), i === 0 ? 'ex-axis' : 'ex-line'); }
      s += region(active);
      var f = S.fail, show = probe || (f && f.k !== 'U1' ? f : null);
      if (show) {
        if (show.u) s += arrow(show.u, 'uv-v', 'u');
        if (show.w) {
          var sum = [show.u[0] + show.w[0], show.u[1] + show.w[1]];
          s += arrow(show.w, 'uv-v', 'w') + arrow(sum, S.has(sum[0], sum[1]) ? 'uv-good' : 'uv-bad', 'u + w');
        }
        if (show.l !== undefined) { var lu = [show.l * show.u[0], show.l * show.u[1]]; s += arrow(lu, S.has(lu[0], lu[1]) ? 'uv-good' : 'uv-bad', n2(show.l) + 'u'); }
      }
      if (f && f.k === 'U1') { var o = P(0, 0); s += '<circle class="uv-miss" cx="' + o[0] + '" cy="' + o[1] + '" r="7"/>'; }
      svg.innerHTML = s;
      var k = f ? f.k : null;
      reads.u1.innerHTML = k === 'U1' ? no('(0, 0) erfüllt die Bedingung nicht') : ok();
      if (k === 'U1') { reads.u2.innerHTML = '<span class="rel-why">muss man nicht mehr prüfen</span>'; reads.u3.innerHTML = '<span class="rel-why">muss man nicht mehr prüfen</span>'; }
      else {
        var su = f && f.w ? [f.u[0] + f.w[0], f.u[1] + f.w[1]] : null, lu2 = f && f.l !== undefined ? [f.l * f.u[0], f.l * f.u[1]] : null;
        reads.u2.innerHTML = k === 'U2' ? no('u = ' + vec(f.u) + ', w = ' + vec(f.w) + ' liegen in U, u + w = ' + vec(su) + ' nicht') : ok(active === 'halb' || active === 'quadrant' || active === 'gitter' ? 'Summen bleiben drin' : '');
        reads.u3.innerHTML = k === 'U3' ? no('u = ' + vec(f.u) + ' liegt in U, ' + n2(f.l) + '·u = ' + vec(lu2) + ' nicht') : (k === 'U2' ? '<span class="rel-why">ein Fehler reicht schon</span>' : ok());
      }
      reads.hint.innerHTML = (f ? '<strong>Kein UVR.</strong> ' : '<strong>Ein UVR.</strong> ') + S.note;
      host.querySelectorAll('[data-uv]').forEach(function (b) { b.classList.toggle('is-on', b.getAttribute('data-uv') === active); });
      if (!probe) reads.probe.textContent = 'Eine Zufallsprobe zieht zwei Vektoren u, w aus U und einen Skalar λ. Gelb: Ergebnis liegt in U, rot: nicht.';
    }
    host.querySelector('[data-probe]').addEventListener('click', function () {
      var S = sets[active], a = S.sample(), b = S.sample(), l = [-1.5, -1, -0.5, 0.5, 1.5, 2][Math.floor(Math.random() * 6)];
      probe = { u: a, w: b, l: l };
      var sum = [a[0] + b[0], a[1] + b[1]], lu = [l * a[0], l * a[1]], okS = S.has(sum[0], sum[1]), okL = S.has(lu[0], lu[1]);
      draw();
      reads.probe.innerHTML = 'u = ' + vec(a) + ', w = ' + vec(b) + ', λ = ' + n2(l) + ': u + w ' + (okS ? '∈' : '∉') + ' U, λu ' + (okL ? '∈' : '∉') + ' U. ' +
        (okS && okL && S.fail ? '<span class="rel-why">Diese Probe hat den Fehler nicht gefunden – Proben beweisen nichts, ein Gegenbeispiel widerlegt.</span>' : '');
    });
    host.querySelectorAll('[data-uv]').forEach(function (b) { b.addEventListener('click', function () { active = b.getAttribute('data-uv'); probe = null; draw(); }); });
    draw();
  }

  /* ---------- Interaktive Skizze: Gauß-Werkstatt (§ 7) ---------- */
  function gaussExplorable(host) {
    function gcd(a, b) { a = Math.abs(a); b = Math.abs(b); while (b) { var t = a % b; a = b; b = t; } return a || 1; }
    /* Körper: ℚ (Brüche) oder 𝔽ₚ (Restklassen) */
    function fieldQ() {
      var Q = function (p, q) { if (q === undefined) q = 1; if (q < 0) { p = -p; q = -q; } var g = gcd(p, q); return { p: p / g, q: q / g }; };
      return { name: 'ℚ', of: function (x) { return Q(x); }, add: function (a, b) { return Q(a.p * b.q + b.p * a.q, a.q * b.q); }, mul: function (a, b) { return Q(a.p * b.p, a.q * b.q); },
        inv: function (a) { return Q(a.q, a.p); }, neg: function (a) { return Q(-a.p, a.q); }, isZ: function (a) { return a.p === 0; }, isOne: function (a) { return a.p === 1 && a.q === 1; },
        str: function (a) { return a.q === 1 ? String(a.p).replace('-', '−') : (a.p < 0 ? '−' : '') + Math.abs(a.p) + '/' + a.q; } };
    }
    function fieldP(p) {
      var m = function (x) { return ((x % p) + p) % p; };
      return { name: '𝔽' + '₀₁₂₃₄₅₆₇₈₉'[p], p: p, of: m, add: function (a, b) { return m(a + b); }, mul: function (a, b) { return m(a * b); },
        inv: function (a) { for (var x = 1; x < p; x++) if (m(a * x) === 1) return x; return 0; }, neg: function (a) { return m(-a); },
        isZ: function (a) { return a === 0; }, isOne: function (a) { return a === 1; }, str: function (a) { return String(a); } };
    }
    var presets = {
      eindeutig: { label: 'eindeutig lösbar', K: 0, rhs: 1, m: [[2, 1, -1, 1], [1, -1, 2, 5], [3, 2, 1, 10]] },
      frei: { label: 'freie Variable', K: 0, rhs: 1, m: [[1, 2, -1, 3], [2, 4, 1, 9], [1, 2, 2, 6]] },
      unloesbar: { label: 'unlösbar', K: 0, rhs: 1, m: [[1, 1, 1, 2], [1, 2, 3, 3], [2, 3, 4, 7]] },
      blatt: { label: 'Blatt 7, A1 (a)', K: 0, rhs: 1, m: [[1, -4, 0, 0, 7, 0], [0, 0, 1, 0, -2, 0], [0, 0, 0, 1, 3, 0], [0, 0, 0, 0, 0, 0]] },
      f7: { label: 'LGS über 𝔽₇', K: 7, rhs: 1, m: [[3, 1, 2, 4], [1, 5, 6, 0], [2, 2, 1, 3]] },
      inv: { label: 'Inverse (A | E) über ℚ', K: 0, rhs: 3, m: [[2, 1, 1, 1, 0, 0], [1, 1, 0, 0, 1, 0], [1, 0, 2, 0, 0, 1]] },
      invp: { label: 'Inverse über 𝔽₅', K: 5, rhs: 3, m: [[1, 2, 0, 1, 0, 0], [3, 1, 4, 0, 1, 0], [0, 2, 2, 0, 0, 1]] },
      sing: { label: 'nicht invertierbar', K: 0, rhs: 2, m: [[1, 2, 1, 0], [2, 4, 0, 1]] }
    };
    host.innerHTML =
      '<div class="gauss">' +
      '<div class="ex-presets">' + Object.keys(presets).map(function (k) { return '<button type="button" data-gp="' + k + '">' + presets[k].label + '</button>'; }).join('') + '<button type="button" data-gp="zufall">Zufallssystem</button></div>' +
      '<p class="gauss-field"></p>' +
      '<div class="gauss-wrap"><table class="gauss-m" aria-label="Matrix, die umgeformt wird"></table></div>' +
      '<p class="gauss-op" aria-live="polite"></p>' +
      '<div class="ex-presets"><button type="button" class="is-on" data-gs="next">Nächster Schritt →</button><button type="button" data-gs="all">Bis zum Ende</button><button type="button" data-gs="reset">Von vorn</button></div>' +
      '<div class="gauss-res" aria-live="polite"></div></div>';
    var tbl = host.querySelector('.gauss-m'), opEl = host.querySelector('.gauss-op'), resEl = host.querySelector('.gauss-res'), fEl = host.querySelector('.gauss-field');
    var F, start, rhs, M, rows, cols, left, r, c, changed, done, steps, phase;
    function load(pr) { F = pr.K ? fieldP(pr.K) : fieldQ(); rhs = pr.rhs; start = pr.m.map(function (row) { return row.slice(); }); reset(); }
    function reset() {
      M = start.map(function (row) { return row.map(F.of); });
      rows = M.length; cols = M[0].length; left = cols - rhs; r = 0; c = 0; changed = -1; done = false; steps = 0; phase = null;
      fEl.textContent = 'Gerechnet wird über ' + F.name + (F.p ? ' – also modulo ' + F.p + ', Inverse z. B. ' + [1, 2, 3].filter(function (x) { return x < F.p; }).map(function (x) { return x + '⁻¹ = ' + F.inv(x); }).join(', ') : '') + '.';
      opEl.textContent = rhs > 1 ? 'Ausgangsmatrix (A | E). Ziel: links die Einheitsmatrix – dann steht rechts A⁻¹ (Satz 7.13).' : 'Ausgangsmatrix (A | b). Klicke auf „Nächster Schritt“.';
      resEl.innerHTML = ''; draw();
    }
    function step() {
      if (done) return false;
      var s = F.str;
      if (phase) {
        while (phase.i < rows && (phase.i === phase.row || F.isZ(M[phase.i][phase.col]))) phase.i++;
        if (phase.i < rows) {
          var i = phase.i, f = F.neg(M[i][phase.col]);
          M[i] = M[i].map(function (x, j) { return F.add(x, F.mul(f, M[phase.row][j])); });
          changed = i; opEl.innerHTML = '<b>A<sub>' + (phase.row + 1) + ',' + (i + 1) + ',' + s(f) + '</b>: das ' + s(f) + '-Fache von Zeile ' + (phase.row + 1) + ' zu Zeile ' + (i + 1) + ' addieren – in der Spalte des Kopfes entsteht eine 0.';
          phase.i++; steps++; draw(); return true;
        }
        phase = null; r++; c++;
      }
      while (c < left && r < rows) {
        var p = -1;
        for (var k = r; k < rows; k++) if (!F.isZ(M[k][c])) { p = k; break; }
        if (p < 0) { c++; continue; }
        if (p !== r) { var t = M[p]; M[p] = M[r]; M[r] = t; changed = r; opEl.innerHTML = '<b>V<sub>' + (r + 1) + ',' + (p + 1) + '</b>: Zeilen ' + (r + 1) + ' und ' + (p + 1) + ' tauschen, damit oben ein Eintrag ≠ 0 steht.'; steps++; draw(); return true; }
        if (!F.isOne(M[r][c])) {
          var l = F.inv(M[r][c]); M[r] = M[r].map(function (x) { return F.mul(x, l); });
          changed = r; opEl.innerHTML = '<b>M<sub>' + (r + 1) + ',' + s(l) + '</b>: Zeile ' + (r + 1) + ' mit ' + s(l) + ' multiplizieren – der Kopf wird 1' + (F.p ? ' (denn ' + s(F.inv(l)) + ' · ' + s(l) + ' = 1 in ' + F.name + ')' : '') + '.'; phase = { row: r, col: c, i: 0 }; steps++; draw(); return true;
        }
        phase = { row: r, col: c, i: 0 }; return step();
      }
      done = true; changed = -1; finish(); draw(); return false;
    }
    function heads() { var h = []; M.forEach(function (row) { for (var j = 0; j < cols; j++) if (!F.isZ(row[j])) { h.push(j); break; } }); return h; }
    function finish() {
      var H = heads(), s = F.str, vec = function (v) { return '(' + v.map(s).join(', ') + ')'; };
      var Hl = H.filter(function (h) { return h < left; }), rr = Hl.length;
      var kz = 'r = ' + rr + (rr ? ', ' + Hl.map(function (h, i) { return 'j' + '₁₂₃₄₅₆'[i] + ' = ' + (h + 1); }).join(', ') : '');
      var html = '<p><b>Fertig</b> nach ' + steps + ' Umformungen. Kennzahlen des linken Teils: ' + kz + '.</p>';
      if (rhs > 1) {
        if (rr === left && left === rows) {
          html += '<p class="gauss-ok">Links steht die Einheitsmatrix, also ist A invertierbar, und rechts steht <b>A⁻¹</b>:</p><table class="gauss-m gauss-inv">' +
            M.map(function (row) { return '<tr>' + row.slice(left).map(function (x) { return '<td>' + s(x) + '</td>'; }).join('') + '</tr>'; }).join('') + '</table>' +
            '<p>Probe: A · A⁻¹ = E – rechne eine Zeile nach.</p>';
        } else html += '<p class="gauss-bad">Der Zeilenrang ist r = ' + rr + ' < ' + left + ': Links entsteht nicht die Einheitsmatrix, A ist <b>nicht invertierbar</b> (Satz 7.16).</p>';
        resEl.innerHTML = html; return;
      }
      var n = cols - 1, unl = H.indexOf(n) >= 0;
      var S = []; for (var j = 0; j < n; j++) if (H.indexOf(j) < 0) S.push(j);
      if (unl) html += '<p class="gauss-bad">Ein Kopf steht in der b-Spalte: Die Zeile heißt 0 = 1. Das System ist <b>unlösbar</b>, 𝓛 = ∅ (Satz 7.5).</p>';
      else {
        var w = []; for (j = 0; j < n; j++) w.push(F.of(0));
        H.forEach(function (h, i) { w[h] = M[i][n]; });
        html += '<p>Spezielle Lösung (b auf die Kopfspalten verteilen): w = ' + vec(w) + '.</p>';
        if (!S.length) html += '<p class="gauss-ok">Keine freie Spalte, S = ∅: <b>eindeutig lösbar</b>, 𝓛 = {' + vec(w) + '}.</p>';
        else {
          var vs = S.map(function (l) { var v = []; for (var j = 0; j < n; j++) v.push(F.of(0)); v[l] = F.of(1); H.forEach(function (h, i) { v[h] = F.neg(M[i][l]); }); return { l: l, v: v }; });
          html += '<p>Freie Spalten S = {' + S.map(function (l) { return l + 1; }).join(', ') + '}, dazu ' + vs.map(function (o) { return 'v' + (o.l + 1) + ' = ' + vec(o.v); }).join(', ') + ' (Satz 7.4).</p>';
          html += '<p class="gauss-ok">𝓛 = w + {' + vs.map(function (o, i) { return 'λ' + '₁₂₃₄₅'[i] + '·v' + (o.l + 1); }).join(' + ') + '} – ' + (F.p ? 'genau ' + F.p + '^' + S.length + ' = ' + Math.pow(F.p, S.length) + ' Lösungen.' : 'unendlich viele Lösungen über ℝ.') + '</p>';
        }
      }
      resEl.innerHTML = html;
    }
    function draw() {
      var H = done ? heads() : [];
      tbl.innerHTML = M.map(function (row, i) {
        return '<tr class="' + (i === changed ? 'is-changed' : '') + '"><th>Z' + (i + 1) + '</th>' + row.map(function (x, j) {
          return '<td class="' + (j === left ? 'is-b ' : '') + (done && H[i] === j ? 'is-head' : '') + '">' + F.str(x) + '</td>';
        }).join('') + '</tr>';
      }).join('');
    }
    function random() {
      var R = function (a, b) { return a + Math.floor(Math.random() * (b - a + 1)); }, x = [R(-3, 3), R(-3, 3), R(-3, 3)], m = [];
      for (var i = 0; i < 3; i++) { var row = [R(-3, 3), R(-3, 3), R(-3, 3)]; if (row.every(function (v) { return !v; })) row[i] = 1; row.push(row[0] * x[0] + row[1] * x[1] + row[2] * x[2]); m.push(row); }
      return { K: 0, rhs: 1, m: m };
    }
    host.querySelectorAll('[data-gp]').forEach(function (b) { b.addEventListener('click', function () { var k = b.getAttribute('data-gp'); host.querySelectorAll('[data-gp]').forEach(function (x) { x.classList.toggle('is-on', x === b); }); load(k === 'zufall' ? random() : presets[k]); }); });
    host.querySelector('[data-gs="next"]').addEventListener('click', step);
    host.querySelector('[data-gs="all"]').addEventListener('click', function () { var g = 0; while (step() && g++ < 300) {} });
    host.querySelector('[data-gs="reset"]').addEventListener('click', reset);
    host.querySelector('[data-gp="eindeutig"]').classList.add('is-on');
    load(presets.eindeutig);
  }

  /* ---------- Interaktive Skizze: Basis-Labor im R² (§ 8) ---------- */
  function basisExplorable(host) {
    var W = 360, c = 180, u = 36;
    host.innerHTML = '<div class="ex-grid"><svg class="ex-svg" viewBox="0 0 ' + W + ' ' + W + '" role="img" aria-label="Zwei Vektoren v1 und v2, das von ihnen aufgespannte Gitter und ein Vektor w"></svg>' +
      '<div class="ex-panel"><div class="ex-cells">' +
      [['a', 'v₁ x'], ['b', 'v₁ y'], ['cc', 'v₂ x'], ['d', 'v₂ y']].map(function (k) { return '<label>' + k[1] + '<input type="range" min="-3" max="3" step="0.5" data-k="' + k[0] + '"><output data-o="' + k[0] + '"></output></label>'; }).join('') +
      '</div><div class="ex-presets"><button type="button" data-bp="std">Einheitsvektoren</button><button type="button" data-bp="schief">schiefe Basis</button><button type="button" data-bp="abh">linear abhängig</button></div>' +
      '<dl class="ex-read"><dt>linear unabhängig?</dt><dd data-r="lu"></dd><dt>Spann</dt><dd data-r="span"></dd><dt>w = (3, 2) in Koordinaten</dt><dd data-r="koord"></dd></dl><p class="ex-hint" data-r="hint"></p></div></div>';
    var svg = host.querySelector('svg'), ins = {}, outs = {}, reads = {};
    host.querySelectorAll('input').forEach(function (i) { ins[i.getAttribute('data-k')] = i; });
    host.querySelectorAll('output').forEach(function (o) { outs[o.getAttribute('data-o')] = o; });
    host.querySelectorAll('[data-r]').forEach(function (x) { reads[x.getAttribute('data-r')] = x; });
    var P = function (x, y) { return [c + x * u, c - y * u]; };
    var ln = function (p, q, cls) { return '<line class="' + cls + '" x1="' + p[0].toFixed(1) + '" y1="' + p[1].toFixed(1) + '" x2="' + q[0].toFixed(1) + '" y2="' + q[1].toFixed(1) + '"/>'; };
    var arrow = function (v, cls, lbl) {
      var p = P(0, 0), q = P(v[0], v[1]), dx = q[0] - p[0], dy = q[1] - p[1], n = Math.hypot(dx, dy);
      if (n < 1) return '<circle class="' + cls + '-head" cx="' + q[0] + '" cy="' + q[1] + '" r="4"/>';
      var ux = dx / n, uy = dy / n, hx = q[0] - ux * 10, hy = q[1] - uy * 10;
      return ln(p, q, cls) + '<polygon class="' + cls + '-head" points="' + q[0].toFixed(1) + ',' + q[1].toFixed(1) + ' ' + (hx - uy * 4.5).toFixed(1) + ',' + (hy + ux * 4.5).toFixed(1) + ' ' + (hx + uy * 4.5).toFixed(1) + ',' + (hy - ux * 4.5).toFixed(1) + '"/>' +
        '<text class="ex-lbl" x="' + (q[0] + 6).toFixed(1) + '" y="' + (q[1] - 6).toFixed(1) + '">' + lbl + '</text>';
    };
    var f2 = function (x) { var r = Math.round(x * 100) / 100; return String(r).replace('.', ',').replace('-', '−'); };
    function draw() {
      var a = +ins.a.value, b = +ins.b.value, cc = +ins.cc.value, d = +ins.d.value;
      ['a', 'b', 'cc', 'd'].forEach(function (k) { outs[k].value = f2(+ins[k].value); });
      var det = a * d - b * cc, s = '';
      for (var i = -5; i <= 5; i++) s += ln(P(i, -5.5), P(i, 5.5), 'ex-line') + ln(P(-5.5, i), P(5.5, i), 'ex-line');
      s += ln(P(0, -5.5), P(0, 5.5), 'ex-axis') + ln(P(-5.5, 0), P(5.5, 0), 'ex-axis');
      var w = [3, 2];
      if (Math.abs(det) > 1e-9) {
        for (var k = -8; k <= 8; k++) {
          s += ln(P(k * a - 9 * cc, k * b - 9 * d), P(k * a + 9 * cc, k * b + 9 * d), 'bs-grid') + ln(P(k * cc - 9 * a, k * d - 9 * b), P(k * cc + 9 * a, k * d + 9 * b), 'bs-grid');
        }
        var l1 = (w[0] * d - w[1] * cc) / det, l2 = (a * w[1] - b * w[0]) / det;
        s += '<polyline class="bs-path" fill="none" points="' + [P(0, 0), P(l1 * a, l1 * b), P(w[0], w[1])].map(function (p) { return p[0].toFixed(1) + ',' + p[1].toFixed(1); }).join(' ') + '"/>';
        reads.lu.innerHTML = '<span class="rel-ok">✓ ja</span> <span class="rel-why">det = ' + f2(det) + ' ≠ 0</span>';
        reads.span.textContent = 'ganz ℝ² – eine Basis';
        reads.koord.textContent = 'w = ' + f2(l1) + '·v₁ + ' + f2(l2) + '·v₂';
        reads.hint.textContent = 'Zwei linear unabhängige Vektoren im ℝ² bilden eine Basis (Folgerung 8.10, dim ℝ² = 2). Die Koordinaten von w sind eindeutig: der goldene Weg geht erst entlang v₁, dann entlang v₂.';
      } else {
        var dir = Math.hypot(a, b) > 1e-9 ? [a, b] : [cc, d];
        if (Math.hypot(dir[0], dir[1]) > 1e-9) s += ln(P(-9 * dir[0], -9 * dir[1]), P(9 * dir[0], 9 * dir[1]), 'uv-set');
        reads.lu.innerHTML = '<span class="rel-no">✗ nein</span> <span class="rel-why">det = 0</span>';
        reads.span.textContent = Math.hypot(dir[0], dir[1]) > 1e-9 ? 'nur eine Gerade durch 0' : 'nur {0}';
        reads.koord.textContent = 'w liegt (meist) nicht im Spann';
        reads.hint.textContent = 'Ein Vektor ist Vielfaches des anderen (oder null): Proposition 8.5 – die Menge ist linear abhängig und erzeugt nicht den ganzen ℝ².';
      }
      s += arrow([a, b], 'uv-v', 'v₁') + arrow([cc, d], 'uv-v', 'v₂');
      var q = P(w[0], w[1]); s += '<circle class="uv-dot" cx="' + q[0] + '" cy="' + q[1] + '" r="5"/><text class="ex-lbl" x="' + (q[0] + 8) + '" y="' + (q[1] + 16) + '">w</text>';
      svg.innerHTML = s;
    }
    var presets = { std: [1, 0, 0, 1], schief: [2, 0.5, 0.5, 1.5], abh: [1, 2, -0.5, -1] };
    function set(v) { ['a', 'b', 'cc', 'd'].forEach(function (k, i) { ins[k].value = v[i]; }); draw(); }
    host.querySelectorAll('input').forEach(function (i) { i.addEventListener('input', draw); });
    host.querySelectorAll('[data-bp]').forEach(function (b) { b.addEventListener('click', function () { set(presets[b.getAttribute('data-bp')]); }); });
    set(presets.schief);
  }

  /* ---------- Interaktive Skizze: Treppen unter dem Graphen (Satz 19.7) ---------- */
  function treppeExplorable(host) {
    var W = 440, H = 300, x0 = 36, y0 = 270, sx = 96, sy = 62;
    var f = function (x) { return 1.6 + 1.25 * Math.sin(1.3 * x) + 0.35 * x; };
    host.innerHTML = '<div class="ex-grid"><svg class="ex-svg" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Graph einer Funktion f auf [0, 4] mit der einfachen Funktion phi k darunter"></svg>' +
      '<div class="ex-panel"><label class="ex-slider">Stufe k<input type="range" min="1" max="6" step="1" value="4"><output></output></label>' +
      '<dl class="ex-read"><dt>Streifenhöhe</dt><dd data-r="h"></dd><dt>Werte von φₖ</dt><dd data-r="n"></dd><dt>∫ φₖ dλ</dt><dd data-r="i"></dd><dt>∫ f dλ</dt><dd data-r="f"></dd></dl><p class="ex-hint" data-r="hint"></p></div></div>';
    var svg = host.querySelector('svg'), sl = host.querySelector('input'), out = host.querySelector('output'), reads = {};
    host.querySelectorAll('[data-r]').forEach(function (x) { reads[x.getAttribute('data-r')] = x; });
    var X = function (x) { return x0 + x * sx; }, Y = function (y) { return y0 - y * sy; };
    var N = 800, dx = 4 / N, total = 0; for (var i = 0; i < N; i++) total += f((i + 0.5) * dx) * dx;
    var de = function (v) { return (Math.round(v * 1000) / 1000).toFixed(3).replace('.', ','); };
    function draw() {
      var k = +sl.value, h = Math.pow(2, -k), s = '', integral = 0, vals = {};
      out.value = 'k = ' + k;
      for (var t = 0; t <= 4; t++) s += '<line class="ex-line" x1="' + X(0) + '" y1="' + Y(t) + '" x2="' + X(4) + '" y2="' + Y(t) + '"/>';
      var cur = null, segStart = 0;
      var phi = function (x) { var v = f(x); return v >= k ? k : Math.floor(v / h) * h; };
      for (i = 0; i <= N; i++) {
        var x = i * dx, v = i < N ? phi(x + dx / 2) : null;
        if (v !== cur) {
          if (cur !== null && cur > 0) s += '<rect class="tr-bar" x="' + X(segStart).toFixed(2) + '" y="' + Y(cur).toFixed(2) + '" width="' + (X(x) - X(segStart)).toFixed(2) + '" height="' + (cur * sy).toFixed(2) + '"/>';
          cur = v; segStart = x;
        }
        if (i < N) { integral += v * dx; vals[v] = 1; }
      }
      var pts = []; for (i = 0; i <= 160; i++) { var xx = i * 4 / 160; pts.push(X(xx).toFixed(1) + ',' + Y(f(xx)).toFixed(1)); }
      s += '<polyline class="ex-sol" points="' + pts.join(' ') + '"/>';
      s += '<line class="ex-axis" x1="' + X(0) + '" y1="' + Y(0) + '" x2="' + X(4) + '" y2="' + Y(0) + '"/><line class="ex-axis" x1="' + X(0) + '" y1="' + Y(0) + '" x2="' + X(0) + '" y2="' + Y(4.2) + '"/>';
      for (t = 0; t <= 4; t++) s += '<text class="ex-lbl" x="' + (X(t) - 4) + '" y="' + (y0 + 18) + '">' + t + '</text>';
      s += '<text class="ex-lbl" x="' + (X(3.55)) + '" y="' + (Y(f(3.55)) - 10) + '">f</text>';
      svg.innerHTML = s;
      reads.h.textContent = '2^(−' + k + ') = ' + String(h).replace('.', ',');
      reads.n.textContent = Object.keys(vals).length + ' verschiedene';
      reads.i.textContent = de(integral);
      reads.f.textContent = de(total);
      var fmax = 0; for (i = 0; i <= N; i++) fmax = Math.max(fmax, f(i * dx));
      reads.hint.textContent = (fmax < k
        ? 'Hier ist f < k überall, also ist der Abstand zwischen φₖ und f kleiner als die Streifenhöhe: Fehler ' + de(total - integral) + ' < 4 · 2^(−k) = ' + String(4 * h).replace('.', ',') + '. '
        : 'Wo f ≥ k ist, wird φₖ bei k abgeschnitten (die Menge Cₖ = {f ≥ k}) – deshalb ist der Fehler bei kleinem k noch groß. ')
        + 'Beim Schritt k → k+1 wird jeder Streifen halbiert: Die Treppe kann nur höher werden, die Integrale wachsen monoton.';
    }
    sl.addEventListener('input', draw); draw();
  }

  /* ---------- Interaktive Skizze: Maße mit Dichten (Kap. 19, Satz 19.16 bis 19.18) ---------- */
  function dichteExplorable(host) {
    var W = 440, H = 280, x0 = 34, y0 = 244, sx = 76, sy = 70, XMAX = 5.1;
    host.innerHTML = '<div class="ex-presets dz-maps"><button type="button" data-dt="exp">Exponentialverteilung</button><button type="button" data-dt="gleich">Gleichverteilung auf [0, 2]</button><button type="button" data-dt="dirac">Punktmasse δ₁</button></div>' +
      '<div class="ex-grid"><svg class="ex-svg" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Dichte phi und die Fläche über dem Intervall von a bis b, das ist nu von a bis b"></svg>' +
      '<div class="ex-panel"><label class="ex-slider" data-al>Parameter α<input type="range" min="0.25" max="3" step="0.25" value="1" data-k="al"><output data-o="al"></output></label>' +
      '<label class="ex-slider">linker Rand a<input type="range" min="0" max="5" step="0.05" value="0.5" data-k="a"><output data-o="a"></output></label>' +
      '<label class="ex-slider">rechter Rand b<input type="range" min="0" max="5" step="0.05" value="2" data-k="b"><output data-o="b"></output></label>' +
      '<dl class="ex-read"><dt>ν([a, b]) = ∫ φ dλ</dt><dd data-r="nu"></dd><dt>λ([a, b])</dt><dd data-r="la"></dd><dt>ν(ℝ)</dt><dd data-r="tot"></dd><dt>Erwartungswert</dt><dd data-r="ew"></dd></dl>' +
      '<p class="ex-hint" data-r="hint"></p></div></div>';
    var svg = host.querySelector('svg'), ins = {}, outs = {}, R = {}, mode = 'exp';
    host.querySelectorAll('input').forEach(function (i) { ins[i.getAttribute('data-k')] = i; });
    host.querySelectorAll('output').forEach(function (o) { outs[o.getAttribute('data-o')] = o; });
    host.querySelectorAll('[data-r]').forEach(function (x) { R[x.getAttribute('data-r')] = x; });
    var X = function (x) { return x0 + x * sx; }, Y = function (y) { return y0 - y * sy; };
    var de = function (v, d) { return v.toFixed(d === undefined ? 3 : d).replace('.', ','); };
    function draw() {
      var al = +ins.al.value, a = +ins.a.value, b = +ins.b.value;
      if (a > b) { var t = a; a = b; b = t; }
      outs.al.value = de(al, 2); outs.a.value = de(+ins.a.value, 2); outs.b.value = de(+ins.b.value, 2);
      host.querySelector('[data-al]').classList.toggle('is-off', mode !== 'exp'); ins.al.disabled = mode !== 'exp';
      var phi = mode === 'exp' ? function (x) { return x < 0 ? 0 : al * Math.exp(-al * x); } : function (x) { return x >= 0 && x <= 2 ? 0.5 : 0; };
      var s = '';
      for (var k = 1; k <= 3; k++) s += '<line class="ex-line" x1="' + X(0) + '" y1="' + Y(k) + '" x2="' + X(XMAX) + '" y2="' + Y(k) + '"/><text class="ex-lbl" x="' + (x0 - 16) + '" y="' + (Y(k) + 4) + '">' + k + '</text>';
      var nu, ew, tot = '1';
      if (mode !== 'dirac') {
        var pts = [], area = [X(a).toFixed(1) + ',' + Y(0)];
        for (var i = 0; i <= 300; i++) { var x = i * XMAX / 300; pts.push(X(x).toFixed(1) + ',' + Y(Math.min(phi(x), 3.4)).toFixed(1)); }
        for (i = 0; i <= 120; i++) { x = a + (b - a) * i / 120; area.push(X(x).toFixed(1) + ',' + Y(Math.min(phi(x), 3.4)).toFixed(1)); }
        area.push(X(b).toFixed(1) + ',' + Y(0));
        s += '<polygon class="dt-area" points="' + area.join(' ') + '"/><polyline class="ex-sol" points="' + pts.join(' ') + '"/>';
        if (mode === 'exp') { nu = Math.exp(-al * a) - Math.exp(-al * b); ew = 1 / al; }
        else { nu = Math.max(0, Math.min(b, 2) - Math.max(a, 0)) / 2; ew = 1; }
        s += '<line class="dt-mean" x1="' + X(ew) + '" y1="' + Y(0) + '" x2="' + X(ew) + '" y2="' + Y(3.3) + '"/><text class="ex-lbl dt-mean-lbl" x="' + (X(ew) + 4) + '" y="' + Y(3.15) + '">EX</text>';
        s += '<text class="ex-lbl" x="' + (X(mode === 'exp' ? Math.min(0.12 + 0.6 / al, 4) : 2.1)) + '" y="' + (Y(Math.min(phi(mode === 'exp' ? 0.12 + 0.6 / al : 1.9), 3.2)) - 8) + '">φ</text>';
      } else {
        nu = a <= 1 && 1 <= b ? 1 : 0; ew = 1;
        if (nu) s += '<rect class="dt-area" x="' + X(a) + '" y="' + Y(0.06) + '" width="' + Math.max(1.5, X(b) - X(a)) + '" height="' + (0.06 * sy) + '"/>';
        s += '<line class="ex-sol" x1="' + X(1) + '" y1="' + Y(0) + '" x2="' + X(1) + '" y2="' + Y(3) + '"/><polygon class="dt-tip" points="' + X(1) + ',' + (Y(3) - 8) + ' ' + (X(1) - 6) + ',' + (Y(3) + 3) + ' ' + (X(1) + 6) + ',' + (Y(3) + 3) + '"/>';
        s += '<text class="ex-lbl" x="' + (X(1) + 10) + '" y="' + Y(2.8) + '">Masse 1 im Punkt 1</text>';
      }
      s += '<line class="dt-ab" x1="' + X(a) + '" y1="' + Y(0) + '" x2="' + X(a) + '" y2="' + (y0 + 22) + '"/><line class="dt-ab" x1="' + X(b) + '" y1="' + Y(0) + '" x2="' + X(b) + '" y2="' + (y0 + 22) + '"/>';
      s += '<text class="ex-lbl dt-ab-lbl" x="' + (X(a) - 4) + '" y="' + (y0 + 32) + '">a</text><text class="ex-lbl dt-ab-lbl" x="' + (X(b) - 4) + '" y="' + (y0 + 32) + '">b</text>';
      s += '<line class="ex-axis" x1="' + X(0) + '" y1="' + Y(0) + '" x2="' + X(XMAX) + '" y2="' + Y(0) + '"/><line class="ex-axis" x1="' + X(0) + '" y1="' + Y(0) + '" x2="' + X(0) + '" y2="' + Y(3.4) + '"/>';
      for (k = 0; k <= 5; k++) s += '<text class="ex-lbl" x="' + (X(k) - 4) + '" y="' + (y0 + 17) + '">' + k + '</text>';
      svg.innerHTML = s;
      R.nu.textContent = de(nu); R.la.textContent = de(b - a, 2); R.tot.textContent = tot; R.ew.textContent = de(ew, 2);
      var punkt = Math.abs(b - a) < 1e-9;
      if (mode === 'dirac') R.hint.textContent = punkt && Math.abs(a - 1) < 1e-9
        ? 'Hier ist λ({1}) = 0, aber δ₁({1}) = 1. Also ist δ₁ nicht absolutstetig bezüglich λ (Definition 19.17) – und deshalb gibt es keine Dichte φ mit δ₁ = φ · λ. Ein Integral über eine Nullmenge ist immer 0 (Satz 19.15).'
        : 'Das Dirac-Maß legt die ganze Masse in einen Punkt. Schiebe a und b beide auf 1: Dann siehst du, warum δ₁ keine Dichte bezüglich λ haben kann.';
      else if (punkt) R.hint.textContent = 'a = b: Ein einzelner Punkt ist eine λ-Nullmenge, und die Fläche darüber ist 0. Genau das heißt ν ≪ λ: Jede λ-Nullmenge ist auch eine ν-Nullmenge. Radon–Nikodym (Satz 19.18) sagt, dass das für σ-endliche Maße schon reicht, um eine Dichte zu haben.';
      else R.hint.textContent = mode === 'exp'
        ? 'ν_α([a, b]) = e^(−αa) − e^(−αb): die goldene Fläche unter φ_α. Die Gesamtfläche ist immer 1, also ist ν_α ein Wahrscheinlichkeitsmaß. Größeres α: Die Masse sitzt näher bei 0, der Erwartungswert 1/α wird kleiner.'
        : 'Gleichverteilung: Die Dichte ist 1/2 auf [0, 2]. Hier ist ν(A) = λ(A ∩ [0, 2]) / 2 – das Maß misst nur, wie viel von A in [0, 2] liegt.';
    }
    host.querySelectorAll('input').forEach(function (i) { i.addEventListener('input', draw); });
    host.querySelectorAll('[data-dt]').forEach(function (b) {
      b.addEventListener('click', function () { mode = b.getAttribute('data-dt'); host.querySelectorAll('[data-dt]').forEach(function (x) { x.classList.toggle('is-on', x === b); }); draw(); });
    });
    host.querySelector('[data-dt="exp"]').classList.add('is-on');
    draw();
  }

  /* ---------- Interaktive Skizze: Grenzwert und Integral vertauschen? (Kap. 19.3, Sätze 19.19–19.22) ---------- */
  function konvergenzExplorable(host) {
    var W = 440, H = 280, x0 = 40, x1 = 424, yT = 20, y0 = 236;
    var P = {
      buckel: { name: 'Wandernder Buckel', xmax: 12, ymax: 1.6, kmax: 10,
        f: function (k, x) { return x >= k && x < k + 1 ? 1 : 0; }, lim: function () { return 0; },
        steps: function (k) { return [[0, 0], [k, 0], [k, 1], [k + 1, 1], [k + 1, 0], [12, 0]]; },
        maj: function (x) { return x >= 1 ? 1 : 0; }, I: function () { return 1; }, If: 0, Imaj: Infinity, levi: false,
        txt: 'Die Funktionen χ[k, k+1] wandern nach rechts. In jedem festen Punkt ist irgendwann f_k(x) = 0, also f = 0 – aber jedes ∫ f_k ist 1. Die kleinste Majorante sup_k f_k = χ[1, ∞) ist nicht integrierbar: Satz 19.21 ist nicht anwendbar, und tatsächlich ist lim ∫ f_k = 1 ≠ 0 = ∫ f. Die Masse „entwischt nach unendlich“.' },
      spitze: { name: 'Wachsende Spitze', xmax: 1, ymax: 21, kmax: 20,
        f: function (k, x) { return x > 0 && x < 1 / k ? k : 0; }, lim: function () { return 0; },
        steps: function (k) { return [[0, 0], [0, k], [1 / k, k], [1 / k, 0], [1, 0]]; },
        maj: function (x) { return x > 0 ? Math.floor(1 / x) : 0; }, I: function () { return 1; }, If: 0, Imaj: Infinity, levi: false,
        txt: 'f_k = k · χ(0, 1/k): immer schmaler, immer höher, Fläche immer 1. Punktweise gilt f_k → 0. Die Majorante sup_k f_k ≈ 1/x hat unendliches Integral – keine integrierbare Majorante, also wieder lim ∫ f_k = 1 ≠ 0. Die Masse „entwischt in einen Punkt“.' },
      potenz: { name: 'xᵏ mit Majorante 1', xmax: 1, ymax: 1.25, kmax: 30,
        f: function (k, x) { return Math.pow(x, k); }, lim: function (x) { return x < 1 ? 0 : 1; },
        maj: function () { return 1; }, I: function (k) { return 1 / (k + 1); }, If: 0, Imaj: 1, levi: false,
        txt: 'xᵏ → 0 für x < 1, nur im Punkt 1 bleibt der Wert 1 – das ist eine Nullmenge, also f = 0 fast überall. Hier gibt es die integrierbare Majorante F = 1 auf [0, 1]. Satz 19.21 greift: ∫ xᵏ dx = 1/(k+1) → 0 = ∫ f.' },
      levi: { name: 'Monoton: min(k, 1/√x)', xmax: 1, ymax: 10.5, kmax: 10,
        f: function (k, x) { return x > 0 ? Math.min(k, 1 / Math.sqrt(x)) : k; }, lim: function (x) { return x > 0 ? 1 / Math.sqrt(x) : 99; },
        maj: null, I: function (k) { return 2 - 1 / k; }, If: 2, Imaj: 2, levi: true,
        txt: 'Die Folge wächst monoton, und ihre Integrale 2 − 1/k bleiben unter M = 2. Nach Beppo Levi (Satz 19.19) ist der Grenzwert 1/√x integrierbar, obwohl er bei 0 unbeschränkt ist, und ∫₀¹ dx/√x = lim (2 − 1/k) = 2. Als Riemann-Integral wäre das nur uneigentlich zu haben.' },
      sinc: { name: 'sin x / x', xmax: 40, ymax: 1.15, ymin: -0.4, kmax: 12,
        f: function (k, x) { return x <= k * Math.PI ? (x === 0 ? 1 : Math.sin(x) / x) : 0; }, lim: function (x) { return x === 0 ? 1 : Math.sin(x) / x; },
        maj: function (x) { return x === 0 ? 1 : Math.abs(Math.sin(x) / x); }, I: null, If: Math.PI / 2, Imaj: Infinity, levi: false, sinc: true,
        txt: 'Hier ist f_k = sin x / x auf (0, kπ], sonst 0. Die Integrale ∫ f_k pendeln sich bei π/2 ein – das uneigentliche Riemann-Integral existiert. Aber ∫ |f_k| wächst wie (2/π) · ln k ohne Grenze: |sin x / x| ist nicht integrierbar. sin x / x ist also nicht Lebesgue-integrierbar – nur die Auslöschung von + und − rettet den Grenzwert.' }
    };
    host.innerHTML = '<div class="ex-presets dz-maps">' + Object.keys(P).map(function (k) { return '<button type="button" data-kv="' + k + '">' + P[k].name + '</button>'; }).join('') + '</div>' +
      '<div class="ex-grid"><svg class="ex-svg" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Eine Funktionenfolge f_k, ihr Grenzwert f und eine Majorante; die Fläche unter f_k ist golden"></svg>' +
      '<div class="ex-panel"><label class="ex-slider">Folgenglied k<input type="range" min="1" max="10" step="1" value="1" data-k="k"><output data-o="k"></output></label>' +
      '<div class="ex-presets kv-play"><button type="button" data-play>▶ k laufen lassen</button></div>' +
      '<dl class="ex-read"><dt>∫ f_k</dt><dd data-r="ik"></dd><dt>∫ f (Grenzfunktion)</dt><dd data-r="if"></dd><dt data-r="majl">∫ Majorante</dt><dd data-r="im"></dd><dt>Satz 19.21 anwendbar?</dt><dd data-r="ok"></dd></dl>' +
      '<p class="ex-hint" data-r="hint"></p></div></div>';
    var svg = host.querySelector('svg'), kin = host.querySelector('[data-k="k"]'), kout = host.querySelector('[data-o="k"]'), R = {}, mode = 'buckel', timer = null;
    host.querySelectorAll('[data-r]').forEach(function (x) { R[x.getAttribute('data-r')] = x; });
    var de = function (v, d) { return isFinite(v) ? v.toFixed(d === undefined ? 3 : d).replace('.', ',') : '∞'; };
    function sincInt(k, abs) { var n = 1200 * k, h = k * Math.PI / n, s = 0; for (var i = 0; i <= n; i++) { var x = i * h, v = x === 0 ? 1 : Math.sin(x) / x; if (abs) v = Math.abs(v); s += (i === 0 || i === n ? 0.5 : 1) * v; } return s * h; }
    function draw() {
      var p = P[mode], k = +kin.value, ymin = p.ymin || 0;
      kout.value = k;
      var X = function (x) { return x0 + (x1 - x0) * x / p.xmax; }, Y = function (y) { return y0 - (y0 - yT) * (Math.max(ymin, Math.min(y, p.ymax)) - ymin) / (p.ymax - ymin); };
      var s = '', N = 480, i, x, pts, area;
      var steps = p.ymax > 5 ? (p.ymax > 15 ? 5 : 2) : (p.ymax > 1.3 ? 0.5 : 0.25);
      for (var t = steps; t <= p.ymax; t += steps) s += '<line class="ex-line" x1="' + x0 + '" y1="' + Y(t) + '" x2="' + x1 + '" y2="' + Y(t) + '"/><text class="ex-lbl" x="' + (x0 - 6) + '" y="' + (Y(t) + 4) + '" text-anchor="end">' + String(+t.toFixed(2)).replace('.', ',') + '</text>';
      if (p.maj) {
        pts = []; for (i = 0; i <= N; i++) { x = p.xmax * i / N; pts.push(X(x).toFixed(1) + ',' + Y(p.maj(x)).toFixed(1)); }
        s += '<polyline class="kv-maj" points="' + pts.join(' ') + '"/>';
      }
      var fp = p.steps ? p.steps(k) : [];
      if (!p.steps) for (i = 0; i <= N; i++) { x = p.xmax * i / N; fp.push([x, p.f(k, x)]); }
      pts = fp.map(function (q) { return X(q[0]).toFixed(1) + ',' + Y(q[1]).toFixed(1); });
      area = [X(0) + ',' + Y(0)].concat(pts, [X(p.xmax) + ',' + Y(0)]);
      s += '<polygon class="kv-area" points="' + area.join(' ') + '"/><polyline class="ex-sol" points="' + pts.join(' ') + '"/>';
      pts = []; for (i = 0; i <= N; i++) { x = p.xmax * i / N; pts.push(X(x).toFixed(1) + ',' + Y(p.lim(x)).toFixed(1)); }
      s += '<polyline class="kv-lim" points="' + pts.join(' ') + '"/>';
      s += '<line class="ex-axis" x1="' + x0 + '" y1="' + Y(0) + '" x2="' + x1 + '" y2="' + Y(0) + '"/><line class="ex-axis" x1="' + x0 + '" y1="' + yT + '" x2="' + x0 + '" y2="' + y0 + '"/>';
      var ticks = p.sinc ? [[0, '0'], [Math.PI * 4, '4π'], [Math.PI * 8, '8π'], [Math.PI * 12, '12π']] : p.xmax === 1 ? [[0, '0'], [0.5, '½'], [1, '1']] : [[0, '0'], [4, '4'], [8, '8'], [12, '12']];
      ticks.forEach(function (tk) { s += '<text class="ex-lbl" x="' + X(tk[0]) + '" y="' + (y0 + 18) + '" text-anchor="middle">' + tk[1] + '</text>'; });
      s += '<g class="kv-legend" transform="translate(' + (x1 - 168) + ',' + (yT + 2) + ')"><rect x="0" y="0" width="168" height="' + (p.maj ? 54 : 38) + '" rx="6"/>' +
        '<line class="ex-sol" x1="10" y1="14" x2="30" y2="14"/><text class="ex-lbl" x="36" y="18">f_k (Fläche golden)</text>' +
        '<line class="kv-lim" x1="10" y1="30" x2="30" y2="30"/><text class="ex-lbl" x="36" y="34">Grenzfunktion f</text>' +
        (p.maj ? '<line class="kv-maj" x1="10" y1="46" x2="30" y2="46"/><text class="ex-lbl" x="36" y="50">kleinste Majorante</text>' : '') + '</g>';
      svg.innerHTML = s;
      var ik = p.sinc ? sincInt(k, false) : p.I(k);
      R.ik.textContent = de(ik);
      R['if'].textContent = p.sinc ? 'nicht integrierbar (uneigentlich: π/2)' : de(p.If);
      R.majl.textContent = p.sinc ? '∫ |f_k|' : p.levi ? 'Schranke M' : '∫ Majorante';
      R.im.textContent = p.sinc ? de(sincInt(k, true)) + ' → ∞' : de(p.Imaj, p.levi ? 0 : 3);
      R.ok.textContent = p.levi ? 'nicht nötig – Beppo Levi (19.19)' : (isFinite(p.Imaj) ? 'ja → lim ∫ f_k = ∫ f' : 'nein');
      R.ok.className = (p.levi || isFinite(p.Imaj)) ? 'kv-ja' : 'kv-nein';
      R.hint.textContent = p.txt;
    }
    function stop() { if (timer) { clearInterval(timer); timer = null; } host.querySelector('[data-play]').textContent = '▶ k laufen lassen'; }
    host.querySelector('[data-play]').addEventListener('click', function () {
      if (timer) { stop(); return; }
      if (+kin.value >= +kin.max) kin.value = 1;
      this.textContent = '❚❚ anhalten'; draw();
      timer = setInterval(function () { if (+kin.value >= +kin.max) { stop(); return; } kin.value = +kin.value + 1; draw(); }, 650);
    });
    kin.addEventListener('input', function () { stop(); draw(); });
    host.querySelectorAll('[data-kv]').forEach(function (b) {
      b.addEventListener('click', function () {
        stop(); mode = b.getAttribute('data-kv'); kin.max = P[mode].kmax; kin.value = 1;
        host.querySelectorAll('[data-kv]').forEach(function (x) { x.classList.toggle('is-on', x === b); }); draw();
      });
    });
    host.querySelector('[data-kv="buckel"]').classList.add('is-on');
    draw();
  }

  /* ---------- Interaktive Skizze: Borel–Cantelli-Scheibenwischer (Blatt 8, Aufgabe 1) ---------- */
  function borelExplorable(host) {
    var W = 440, H = 270, L = 30, Rr = 410, M = 220;
    host.innerHTML = '<div class="ex-presets dz-maps"><button type="button" data-bc="dya">Scheibenwischer: Σ λ(Aₖ) = ∞</button><button type="button" data-bc="sum">kürzer werdend: Σ λ(Aₖ) &lt; ∞</button></div>' +
      '<div class="ex-grid"><svg class="ex-svg" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Die Mengen A1 bis AK in [0, 1] und darunter für jeden Punkt die Zahl der Treffer"></svg>' +
      '<div class="ex-panel"><label class="ex-slider">Anzahl K der Mengen<input type="range" min="1" max="255" step="1" value="15" data-k="K"><output data-o="K"></output></label>' +
      '<label class="ex-slider">Punkt x<input type="range" min="0" max="1" step="0.005" value="0.62" data-k="x"><output data-o="x"></output></label>' +
      '<div class="ex-presets"><button type="button" data-play>▶ abspielen</button></div>' +
      '<dl class="ex-read"><dt>λ(A_K)</dt><dd data-r="l"></dd><dt>Σ λ(Aₖ) bis K</dt><dd data-r="s"></dd><dt>x getroffen bis K</dt><dd data-r="t"></dd></dl><p class="ex-hint" data-r="hint"></p></div></div>';
    var svg = host.querySelector('svg'), ins = {}, outs = {}, R = {}, mode = 'dya', timer = null;
    host.querySelectorAll('input').forEach(function (i) { ins[i.getAttribute('data-k')] = i; });
    host.querySelectorAll('output').forEach(function (o) { outs[o.getAttribute('data-o')] = o; });
    host.querySelectorAll('[data-r]').forEach(function (x) { R[x.getAttribute('data-r')] = x; });
    var P = function (t) { return L + t * (Rr - L); };
    var de = function (v, d) { return v.toFixed(d === undefined ? 3 : d).replace('.', ','); };
    function sets(K) {
      var out = [], pos = 0;
      for (var k = 1; k <= K; k++) {
        if (mode === 'dya') { var n = Math.floor(Math.log2(k)), j = k - Math.pow(2, n); out.push([j / Math.pow(2, n), (j + 1) / Math.pow(2, n)]); }
        else { var len = 3.5 / ((k + 1) * (k + 1)); if (pos + len > 1) pos = 0; out.push([pos, pos + len]); pos += len; }
      }
      return out;
    }
    function draw() {
      var K = +ins.K.value, x = +ins.x.value, A = sets(K), s = '', sum = 0, hits = 0, cnt = [], cmax = 1;
      outs.K.value = K; outs.x.value = de(x, 3);
      A.forEach(function (I) { sum += I[1] - I[0]; if (I[0] <= x && x <= I[1]) hits++; });
      for (var i = 0; i < M; i++) { var t = (i + 0.37) / M, c = 0; A.forEach(function (I) { if (I[0] <= t && t <= I[1]) c++; }); cnt.push(c); cmax = Math.max(cmax, c); }
      var unit = Math.min(22, 150 / cmax);
      s += '<text class="ex-lbl" x="' + L + '" y="18">die Mengen A₁, …, A_K (die neueste golden)</text>';
      var from = Math.max(0, K - 6);
      for (var k = from; k < K; k++) {
        var I = A[k], y = 30 + (k - from) * 7, cur = k === K - 1;
        s += '<line class="' + (cur ? 'bc-cur' : 'bc-old') + '" x1="' + P(I[0]).toFixed(1) + '" y1="' + y + '" x2="' + Math.max(P(I[1]), P(I[0]) + 1.5).toFixed(1) + '" y2="' + y + '"/>';
      }
      var base = 240;
      s += '<text class="ex-lbl" x="' + L + '" y="' + (base - 160) + '">Trefferzahl jedes Punktes</text>';
      for (i = 0; i < M; i++) if (cnt[i]) s += '<rect class="bc-bar" x="' + P(i / M).toFixed(2) + '" y="' + (base - cnt[i] * unit).toFixed(2) + '" width="' + ((Rr - L) / M + 0.3).toFixed(2) + '" height="' + (cnt[i] * unit).toFixed(2) + '"/>';
      s += '<line class="ex-axis" x1="' + L + '" y1="' + base + '" x2="' + Rr + '" y2="' + base + '"/>';
      s += '<line class="dt-ab" x1="' + P(x) + '" y1="24" x2="' + P(x) + '" y2="' + (base + 6) + '"/><text class="ex-lbl dt-ab-lbl" x="' + (P(x) - 3) + '" y="' + (base + 20) + '">x</text>';
      s += '<text class="ex-lbl" x="' + (L - 4) + '" y="' + (base + 20) + '">0</text><text class="ex-lbl" x="' + (Rr - 4) + '" y="' + (base + 20) + '">1</text>';
      svg.innerHTML = s;
      R.l.textContent = de(A[K - 1][1] - A[K - 1][0], 4); R.s.textContent = de(sum, 3); R.t.textContent = hits + '-mal';
      R.hint.textContent = mode === 'dya'
        ? 'Auf jeder Stufe läuft der Wischer einmal über ganz [0, 1]. Die Längen gehen gegen 0, aber jede Stufe trägt 1 zur Summe bei. Deshalb wird jeder Punkt immer wieder getroffen: Die Trefferzahl wächst ohne Schranke, limsup Aₖ = [0, 1] (Aufgabe 1 c).'
        : 'Die Längen 3,5/(k+1)² sind summierbar (Summe ≈ 2,26). Der Wischer schafft nur gut zwei Durchgänge, danach kommt kaum noch etwas dazu – die Trefferzahlen bleiben klein. Borel–Cantelli: Fast jeder Punkt wird nur endlich oft getroffen, λ(limsup Aₖ) = 0.';
    }
    host.querySelectorAll('input').forEach(function (i) { i.addEventListener('input', draw); });
    host.querySelectorAll('[data-bc]').forEach(function (b) {
      b.addEventListener('click', function () { mode = b.getAttribute('data-bc'); host.querySelectorAll('[data-bc]').forEach(function (x) { x.classList.toggle('is-on', x === b); }); draw(); });
    });
    var play = host.querySelector('[data-play]');
    play.addEventListener('click', function () {
      if (timer) { clearInterval(timer); timer = null; play.textContent = '▶ abspielen'; return; }
      if (+ins.K.value >= 255) ins.K.value = 1;
      play.textContent = '❚❚ anhalten';
      timer = setInterval(function () {
        var K = +ins.K.value + 1;
        if (K > 255) { clearInterval(timer); timer = null; play.textContent = '▶ abspielen'; return; }
        ins.K.value = K; draw();
      }, 60);
    });
    host.querySelector('[data-bc="dya"]').classList.add('is-on');
    draw();
  }

  /* ---------- Interaktive Skizze: Rang-Waage (§ 9, Dimensionsformel) ---------- */
  function rangExplorable(host) {
    var presets = {
      voll: { label: 'voller Rang', m: [[1, 2, 0], [0, 1, 1], [1, 0, 2]] },
      blatt: { label: '3 × 4, Rang 2', m: [[1, 2, 1, 0], [2, 4, 0, 2], [3, 6, 1, 2]] },
      skript: { label: 'Beispiel 2 × 3', m: [[1, 2, 3], [4, 5, 6]] },
      eins: { label: 'Rang 1', m: [[1, -1, 2], [-2, 2, -4], [3, -3, 6]] }
    };
    host.innerHTML = '<div class="rk">' +
      '<div class="ex-presets">' + Object.keys(presets).map(function (k) { return '<button type="button" data-rp="' + k + '">' + presets[k].label + '</button>'; }).join('') + '<button type="button" data-rp="zufall">Zufallsmatrix</button></div>' +
      '<p class="rk-tip">Klicke in die Einträge und ändere sie – alles wird sofort neu berechnet.</p>' +
      '<div class="rk-row"><div class="rk-mat" aria-label="Matrix A"></div><div class="rk-arrow" aria-hidden="true">→</div><div class="rk-zsf" aria-label="normierte Zeilenstufenform"></div></div>' +
      '<div class="rk-scale" aria-live="polite"></div>' +
      '<dl class="ex-read rk-read"></dl><p class="ex-hint rk-hint"></p></div>';
    var matEl = host.querySelector('.rk-mat'), zsfEl = host.querySelector('.rk-zsf'), scale = host.querySelector('.rk-scale'), read = host.querySelector('.rk-read'), hint = host.querySelector('.rk-hint');
    var A;
    var fr = function (x) {
      if (Math.abs(x - Math.round(x)) < 1e-9) return String(Math.round(x)).replace('-', '−');
      for (var q = 2; q <= 12; q++) { var p = x * q; if (Math.abs(p - Math.round(p)) < 1e-9) return (p < 0 ? '−' : '') + Math.abs(Math.round(p)) + '/' + q; }
      return x.toFixed(2).replace('.', ',');
    };
    function rref(M) {
      var R = M.map(function (r) { return r.slice(); }), m = R.length, n = R[0].length, r = 0, piv = [];
      for (var c = 0; c < n && r < m; c++) {
        var p = -1; for (var i = r; i < m; i++) if (Math.abs(R[i][c]) > 1e-9) { p = i; break; }
        if (p < 0) continue;
        var t = R[p]; R[p] = R[r]; R[r] = t;
        var l = R[r][c]; R[r] = R[r].map(function (x) { return x / l; });
        for (i = 0; i < m; i++) if (i !== r && Math.abs(R[i][c]) > 1e-9) { var f = R[i][c]; R[i] = R[i].map(function (x, j) { return x - f * R[r][j]; }); }
        piv.push(c); r++;
      }
      return { R: R, piv: piv };
    }
    function build() {
      matEl.innerHTML = '<table class="mx mx-edit">' + A.map(function (row, i) {
        return '<tr>' + row.map(function (x, j) { return '<td><input type="number" min="-9" max="9" step="1" value="' + x + '" data-i="' + i + '" data-j="' + j + '" aria-label="Eintrag ' + (i + 1) + ',' + (j + 1) + '"></td>'; }).join('') + '</tr>';
      }).join('') + '</table>';
      matEl.querySelectorAll('input').forEach(function (inp) {
        inp.addEventListener('input', function () { var v = parseInt(inp.value, 10); A[+inp.getAttribute('data-i')][+inp.getAttribute('data-j')] = isNaN(v) ? 0 : Math.max(-9, Math.min(9, v)); calc(); });
      });
      calc();
    }
    function calc() {
      var m = A.length, n = A[0].length, res = rref(A), r = res.piv.length, k = n - r;
      zsfEl.innerHTML = '<table class="mx">' + res.R.map(function (row) {
        return '<tr>' + row.map(function (x, j) { return '<td class="' + (res.piv.indexOf(j) >= 0 ? 'is-piv' : 'is-free') + '">' + fr(x) + '</td>'; }).join('') + '</tr>';
      }).join('') + '</table>';
      var boxes = '';
      for (var j = 0; j < n; j++) boxes += '<span class="rk-box ' + (res.piv.indexOf(j) >= 0 ? 'is-im' : 'is-ker') + '">x' + '₁₂₃₄₅₆'[j] + '</span>';
      scale.innerHTML = '<div class="rk-boxes">' + boxes + '</div><p class="rk-eq"><b>' + n + '</b> = dim ker φ<sub>A</sub> <b class="rk-k">' + k + '</b> + rg A <b class="rk-r">' + r + '</b></p>';
      read.innerHTML = '<dt>Rang (Zeilen- = Spaltenrang)</dt><dd>' + r + '</dd><dt>dim ker φ<sub>A</sub> = n − rg A</dt><dd>' + k + '</dd><dt>dim im φ<sub>A</sub></dt><dd>' + r + '</dd>' +
        '<dt>injektiv?</dt><dd>' + (k === 0 ? '<span class="rel-ok">✓ ja</span>' : '<span class="rel-no">✗ nein</span>') + '</dd><dt>surjektiv auf K' + '¹²³⁴⁵'[m - 1] + '?</dt><dd>' + (r === m ? '<span class="rel-ok">✓ ja</span>' : '<span class="rel-no">✗ nein</span>') + '</dd>';
      hint.textContent = k === 0
        ? 'Jede Spalte hat einen Kopf: keine freie Variable, der Kern ist {0}. Die Dimensionsformel (Satz 9.9) sagt dann dim im = n.'
        : 'Die ' + k + ' Spalte' + (k > 1 ? 'n' : '') + ' ohne Kopf gehören zu freien Variablen – jede liefert einen Basisvektor des Kerns (Satz 9.17: dim 𝓛 = n − rg A). Die Kopfspalten von A selbst bilden eine Basis des Bildes.';
    }
    function random() {
      var R = function (a, b) { return a + Math.floor(Math.random() * (b - a + 1)); }, m = 3, n = R(3, 4), rk = R(1, 3), B = [], C = [];
      for (var i = 0; i < m; i++) { var row = []; for (var j = 0; j < rk; j++) row.push(R(-2, 2)); B.push(row); }
      for (i = 0; i < rk; i++) { row = []; for (j = 0; j < n; j++) row.push(R(-2, 2)); C.push(row); }
      var M = B.map(function (b) { var row = []; for (var j = 0; j < n; j++) { var s = 0; for (var t = 0; t < rk; t++) s += b[t] * C[t][j]; row.push(Math.max(-9, Math.min(9, s))); } return row; });
      return M;
    }
    host.querySelectorAll('[data-rp]').forEach(function (b) {
      b.addEventListener('click', function () {
        host.querySelectorAll('[data-rp]').forEach(function (x) { x.classList.toggle('is-on', x === b); });
        var k = b.getAttribute('data-rp'); A = k === 'zufall' ? random() : presets[k].m.map(function (r) { return r.slice(); }); build();
      });
    });
    host.querySelector('[data-rp="blatt"]').classList.add('is-on');
    A = presets.blatt.m.map(function (r) { return r.slice(); }); build();
  }

  /* ---------- Interaktive Skizze: Basiswechsel-Labor (§ 10, Darstellungsmatrizen) ---------- */
  function darstellungExplorable(host) {
    var W = 360, c = 180, u = 34;
    var maps = {
      sym: { label: 'Symmetrische Matrix', A: [[2, 1], [1, 2]] },
      spieg: { label: 'Spiegelung an y = x', A: [[0, 1], [1, 0]] },
      scher: { label: 'Scherung', A: [[1, 1], [0, 1]] },
      dreh: { label: 'Drehung um 90°', A: [[0, -1], [1, 0]] }
    };
    host.innerHTML = '<div class="ex-presets dz-maps">' + Object.keys(maps).map(function (k) { return '<button type="button" data-dm="' + k + '">' + maps[k].label + '</button>'; }).join('') + '</div>' +
      '<div class="ex-grid"><svg class="ex-svg" viewBox="0 0 ' + W + ' ' + W + '" role="img" aria-label="Basis b1, b2, ihr Gitter und die Bilder phi(b1), phi(b2)"></svg>' +
      '<div class="ex-panel"><div class="ex-cells">' +
      [['a', 'b₁ x'], ['b', 'b₁ y'], ['cc', 'b₂ x'], ['d', 'b₂ y']].map(function (k) { return '<label>' + k[1] + '<input type="range" min="-3" max="3" step="0.5" data-k="' + k[0] + '"><output data-o="' + k[0] + '"></output></label>'; }).join('') +
      '</div><div class="ex-presets"><button type="button" data-db="std">Standardbasis</button><button type="button" data-db="eigen">„gute“ Basis</button><button type="button" data-db="schief">schiefe Basis</button></div>' +
      '</div></div><div class="dz-mats"></div><p class="ex-hint" data-r="hint"></p>';
    var svg = host.querySelector('svg'), ins = {}, outs = {}, mats = host.querySelector('.dz-mats'), hint = host.querySelector('[data-r="hint"]'), cur = 'sym';
    host.querySelectorAll('input').forEach(function (i) { ins[i.getAttribute('data-k')] = i; });
    host.querySelectorAll('output').forEach(function (o) { outs[o.getAttribute('data-o')] = o; });
    var P = function (x, y) { return [c + x * u, c - y * u]; };
    var ln = function (p, q, cls) { return '<line class="' + cls + '" x1="' + p[0].toFixed(1) + '" y1="' + p[1].toFixed(1) + '" x2="' + q[0].toFixed(1) + '" y2="' + q[1].toFixed(1) + '"/>'; };
    var arrow = function (v, cls, lbl) {
      var p = P(0, 0), q = P(v[0], v[1]), dx = q[0] - p[0], dy = q[1] - p[1], n = Math.hypot(dx, dy);
      if (n < 1) return '';
      var ux = dx / n, uy = dy / n, hx = q[0] - ux * 10, hy = q[1] - uy * 10;
      return ln(p, q, cls) + '<polygon class="' + cls + '-head" points="' + q[0].toFixed(1) + ',' + q[1].toFixed(1) + ' ' + (hx - uy * 4.5).toFixed(1) + ',' + (hy + ux * 4.5).toFixed(1) + ' ' + (hx + uy * 4.5).toFixed(1) + ',' + (hy - ux * 4.5).toFixed(1) + '"/>' +
        '<text class="ex-lbl ' + cls + '-lbl" x="' + Math.max(4, Math.min(W - 44, q[0] + (ux < -0.3 ? -40 : 6))).toFixed(1) + '" y="' + Math.max(14, Math.min(W - 6, q[1] + (uy > 0.3 ? 16 : -6))).toFixed(1) + '">' + lbl + '</text>';
    };
    var f2 = function (x) {
      if (Math.abs(x) < 1e-9) x = 0;
      if (Math.abs(x - Math.round(x)) < 1e-9) return String(Math.round(x)).replace('-', '−');
      for (var q = 2; q <= 16; q++) { var p = x * q; if (Math.abs(p - Math.round(p)) < 1e-6) return (p < 0 ? '−' : '') + Math.abs(Math.round(p)) + '/' + q; }
      return x.toFixed(2).replace('.', ',').replace('-', '−');
    };
    var mx = function (M, cls) { return '<table class="mx ' + (cls || '') + '">' + M.map(function (r) { return '<tr>' + r.map(function (x) { return '<td>' + f2(x) + '</td>'; }).join('') + '</tr>'; }).join('') + '</table>'; };
    function draw() {
      var a = +ins.a.value, b = +ins.b.value, cc = +ins.cc.value, d = +ins.d.value, A = maps[cur].A;
      ['a', 'b', 'cc', 'd'].forEach(function (k) { outs[k].value = f2(+ins[k].value); });
      var det = a * d - b * cc, s = '';
      var phi = function (v) { return [A[0][0] * v[0] + A[0][1] * v[1], A[1][0] * v[0] + A[1][1] * v[1]]; };
      var ext = 1; [[a, b], [cc, d], phi([a, b]), phi([cc, d])].forEach(function (v) { ext = Math.max(ext, Math.abs(v[0]), Math.abs(v[1])); });
      u = Math.max(9, Math.min(34, (c - 26) / ext));  /* automatischer Zoom: alle Pfeile bleiben im Bild */
      var R = Math.ceil(c / u) + 1;
      for (var i = -R; i <= R; i++) s += ln(P(i, -R), P(i, R), 'ex-line') + ln(P(-R, i), P(R, i), 'ex-line');
      s += ln(P(0, -R), P(0, R), 'ex-axis') + ln(P(-R, 0), P(R, 0), 'ex-axis');
      if (Math.abs(det) < 1e-9) {
        svg.innerHTML = s + arrow([a, b], 'uv-v', 'b₁') + arrow([cc, d], 'uv-v', 'b₂');
        mats.innerHTML = '<p class="dz-warn">b₁ und b₂ sind linear abhängig – das ist keine Basis, also gibt es keine Darstellungsmatrix bezüglich (b₁, b₂).</p>';
        hint.textContent = 'Wähle zwei Vektoren, die nicht auf einer Geraden liegen.';
        return;
      }
      var G = Math.ceil(3 * R / Math.max(0.5, Math.min(Math.hypot(a, b), Math.hypot(cc, d))));
      for (var k = -G; k <= G; k++) s += ln(P(k * a - G * cc, k * b - G * d), P(k * a + G * cc, k * b + G * d), 'bs-grid') + ln(P(k * cc - G * a, k * d - G * b), P(k * cc + G * a, k * d + G * b), 'bs-grid');
      var p1 = phi([a, b]), p2 = phi([cc, d]);
      s += arrow([a, b], 'uv-v', 'b₁') + arrow([cc, d], 'uv-v', 'b₂') + arrow(p1, 'dz-img', 'φ(b₁)') + arrow(p2, 'dz-img', 'φ(b₂)');
      svg.innerHTML = s;
      var T = [[a, cc], [b, d]], Ti = [[d / det, -cc / det], [-b / det, a / det]];
      var mul = function (X, Y) { return [[X[0][0] * Y[0][0] + X[0][1] * Y[1][0], X[0][0] * Y[0][1] + X[0][1] * Y[1][1]], [X[1][0] * Y[0][0] + X[1][1] * Y[1][0], X[1][0] * Y[0][1] + X[1][1] * Y[1][1]]]; };
      var M = mul(Ti, mul(A, T)), diag = Math.abs(M[0][1]) < 1e-9 && Math.abs(M[1][0]) < 1e-9;
      mats.innerHTML = '<div class="dz-eq"><span class="dz-cap">M<sub>𝓑</sub><sup>𝓑</sup>(φ)</span>=<span class="dz-cap">T<sup>−1</sup></span>' + mx(Ti) + '·' + mx(A, 'mx-gold') + '·' + mx(T) + '=' + mx(M, diag ? 'mx-diag' : 'mx-res') + '</div>' +
        '<p class="dz-cols">Spalte 1: φ(b₁) = ' + f2(M[0][0]) + '·b₁ + ' + f2(M[1][0]) + '·b₂ · Spalte 2: φ(b₂) = ' + f2(M[0][1]) + '·b₁ + ' + f2(M[1][1]) + '·b₂</p>';
      hint.textContent = diag
        ? 'Diagonal! In dieser Basis streckt φ die Basisvektoren nur: φ(b₁) = ' + f2(M[0][0]) + '·b₁, φ(b₂) = ' + f2(M[1][1]) + '·b₂. Genau solche Basen sucht man später mit Eigenvektoren.'
        : 'Dieselbe Abbildung φ, nur in anderen Koordinaten: Die Spalten von M sind die 𝓑-Koordinaten von φ(b₁) und φ(b₂) (Definition 10.6). Die Formel T⁻¹AT ist der Satz vom Basiswechsel (10.16) mit T = T^𝓑_𝓔.' + (cur === 'dreh' || cur === 'scher' ? ' Für diese Abbildung gibt es übrigens keine Basis des ℝ², in der M diagonal wird.' : '');
    }
    var bases = { std: [1, 0, 0, 1], eigen: [1, 1, -1, 1], schief: [2, 0.5, 0.5, 1.5] };
    function setB(v) { ['a', 'b', 'cc', 'd'].forEach(function (k, i) { ins[k].value = v[i]; }); draw(); }
    host.querySelectorAll('input').forEach(function (i) { i.addEventListener('input', draw); });
    host.querySelectorAll('[data-db]').forEach(function (b) { b.addEventListener('click', function () { setB(bases[b.getAttribute('data-db')]); }); });
    host.querySelectorAll('[data-dm]').forEach(function (b) {
      b.addEventListener('click', function () {
        cur = b.getAttribute('data-dm'); host.querySelectorAll('[data-dm]').forEach(function (x) { x.classList.toggle('is-on', x === b); });
        bases.eigen = { sym: [1, 1, -1, 1], spieg: [1, 1, 1, -1], scher: [1, 0, 0, 1], dreh: [1, 0, 0, 1] }[cur];
        draw();
      });
    });
    host.querySelector('[data-dm="sym"]').classList.add('is-on');
    setB(bases.schief);
  }

  function buildExplorable(host) {
    var kind = host.getAttribute('data-explorable');
    if (kind === 'gauss') gaussExplorable(host);
    if (kind === 'basis') basisExplorable(host);
    if (kind === 'rang') rangExplorable(host);
    if (kind === 'darstellung') darstellungExplorable(host);
    if (kind === 'treppe') treppeExplorable(host);
    if (kind === 'dichte') dichteExplorable(host);
    if (kind === 'borel') borelExplorable(host);
    if (kind === 'konvergenz') konvergenzExplorable(host);
    if (kind === 'volumen') volumenExplorable(host);
    if (kind === 'uvr') uvrExplorable(host);
    if (kind === 'verkn') verknExplorable(host);
    if (kind === 'dyadic') dyadicExplorable(host);
    if (kind === 'lagrange') lagrangeExplorable(host);
    if (kind === 'sigma') sigmaExplorable(host);
    if (kind === 'matrix') matrixExplorable(host);
    if (kind === 'ode') odeExplorable(host);
    if (kind === 'cobweb') cobwebExplorable(host);
    if (kind === 'implicit') implicitExplorable(host);
    if (kind === 'truth') truthExplorable(host);
    if (kind === 'venn') vennExplorable(host);
    if (kind === 'quantor') quantorExplorable(host);
    if (kind === 'relation') relationExplorable(host);
    if (kind === 'mapping') mappingExplorable(host);
  }
  document.querySelectorAll('[data-explorable]').forEach(function (host) { lazy(host, function () { buildExplorable(host); math(host); }); });

  /* =========================================================
     Locker üben: Reiter, Zufallsaufgaben, Karteikarten, Beweis-Werkstatt
     ========================================================= */
  function rnd(a, b) { return a + Math.floor(Math.random() * (b - a + 1)); }
  function pick(arr) { return arr[Math.floor(Math.random() * arr.length)]; }
  function de(x) { var r = Math.round(x * 1000) / 1000; return String(r).replace('.', ','); }
  function frac(p, q) { // gekürzter Bruch als LaTeX
    var g = function (a, b) { return b ? g(b, a % b) : Math.abs(a); }, d = g(p, q) || 1; p /= d; q /= d;
    if (q < 0) { p = -p; q = -q; }
    return q === 1 ? String(p) : (p < 0 ? '-' : '') + '\\tfrac{' + Math.abs(p) + '}{' + q + '}';
  }
  function parseNum(raw) {
    raw = String(raw).trim().replace(/\s+/g, '').replace(',', '.');
    var m = raw.match(/^(-?\d+(?:\.\d+)?)\/(\d+(?:\.\d+)?)$/);
    if (m) return parseFloat(m[1]) / parseFloat(m[2]);
    return /^-?\d+(\.\d+)?$/.test(raw) ? parseFloat(raw) : NaN;
  }
  function coef(p, q) { var f = frac(p, q); return f === '1' ? '' : f === '-1' ? '-' : f; }
  function toFrac(x) { for (var q = 1; q <= 200; q++) { var p = Math.round(x * q); if (Math.abs(x * q - p) < 1e-9) return [p, q]; } return null; }
  function deTex(x) { var f = toFrac(x); return f && f[1] > 1 ? (f[0] < 0 ? '-' : '') + '\\tfrac{' + Math.abs(f[0]) + '}{' + f[1] + '}' : de(x); }
  function dePlain(x) { var f = toFrac(x); return f && f[1] > 1 ? f[0] + '/' + f[1] + ' ≈ ' + String(Math.round(x * 100) / 100).replace('.', ',') : de(x); }
  function setStr(a) { return a.length ? '\\{' + a.join(', ') + '\\}' : '\\emptyset'; }

  /* ---------- Aufgabengeneratoren ---------- */
  var GEN = {
    la: [
      { id: 'wahr', label: 'Wahrheitswerte', make: function () {
        var F = [['p \\wedge q', function (p, q) { return p && q; }], ['p \\vee q', function (p, q) { return p || q; }], ['p \\Rightarrow q', function (p, q) { return !p || q; }],
          ['p \\Leftrightarrow q', function (p, q) { return p === q; }], ['\\neg p \\vee q', function (p, q) { return !p || q; }], ['\\neg (p \\wedge q)', function (p, q) { return !(p && q); }],
          ['(p \\Rightarrow q) \\wedge p', function (p, q) { return (!p || q) && p; }], ['p \\vee \\neg q', function (p, q) { return p || !q; }], ['\\neg p \\Rightarrow \\neg q', function (p, q) { return p || !q; }]];
        var f = pick(F), p = Math.random() < .5, q = Math.random() < .5, v = f[1](p, q);
        return { q: 'Sei \\(p\\) ' + (p ? 'wahr' : 'falsch') + ' und \\(q\\) ' + (q ? 'wahr' : 'falsch') + '. Welchen Wahrheitswert hat \\(' + f[0] + '\\)?',
          choices: ['wahr', 'falsch'], answer: v ? 'wahr' : 'falsch', why: 'Setze \\(p = ' + (p ? 'w' : 'f') + '\\) und \\(q = ' + (q ? 'w' : 'f') + '\\) ein und werte von innen nach außen aus: Ergebnis ' + (v ? 'w' : 'f') + '.' };
      } },
      { id: 'mod', label: 'Rechnen modulo n', make: function () {
        var n = rnd(2, 9), a = rnd(-30, 99), r = ((a % n) + n) % n, qq = (a - r) / n;
        return { q: 'Welcher Rest \\(r\\) mit \\(0 \\le r < ' + n + '\\) gehört zu \\(' + a + '\\), also \\(' + a + ' + ' + n + '\\mathbb{Z} = r + ' + n + '\\mathbb{Z}\\)?', num: r,
          why: '\\(' + a + ' = ' + qq + ' \\cdot ' + n + ' + ' + r + '\\), also ist der Rest \\(' + r + '\\).' + (a < 0 ? ' Bei negativen Zahlen ist der Rest trotzdem nie negativ.' : '') };
      } },
      { id: 'kongr', label: 'Kongruent?', make: function () {
        var n = rnd(2, 9), a = rnd(-20, 60), b = Math.random() < .5 ? a + n * rnd(-5, 5) : a + rnd(1, n - 1) + n * rnd(-3, 3), d = a - b, ok = d % n === 0;
        return { q: 'Gilt \\(' + a + ' \\equiv ' + b + ' \\pmod{' + n + '}\\)?', choices: ['ja', 'nein'], answer: ok ? 'ja' : 'nein',
          why: '\\(' + a + ' - (' + b + ') = ' + d + '\\) ist ' + (ok ? '' : 'nicht ') + 'durch \\(' + n + '\\) teilbar.' };
      } },
      { id: 'mengen', label: 'Mengen', make: function () {
        var U = [1, 2, 3, 4, 5, 6, 7, 8], A = U.filter(function () { return Math.random() < .45; }), B = U.filter(function () { return Math.random() < .45; });
        var ops = [['A \\cap B', A.filter(function (x) { return B.indexOf(x) >= 0; })], ['A \\cup B', U.filter(function (x) { return A.indexOf(x) >= 0 || B.indexOf(x) >= 0; })], ['A \\setminus B', A.filter(function (x) { return B.indexOf(x) < 0; })], ['B \\setminus A', B.filter(function (x) { return A.indexOf(x) < 0; })]];
        var o = pick(ops);
        return { q: 'Sei \\(A = ' + setStr(A) + '\\) und \\(B = ' + setStr(B) + '\\). Wie viele Elemente hat \\(' + o[0] + '\\)?', num: o[1].length, why: '\\(' + o[0] + ' = ' + setStr(o[1]) + '\\), also \\(' + o[1].length + '\\) Elemente.' };
      } },
      { id: 'zaehlen', label: 'Zählen', make: function () {
        var t = rnd(0, 2);
        if (t === 0) { var n = rnd(1, 6); return { q: 'Wie viele Elemente hat die Potenzmenge einer Menge mit \\(' + n + '\\) Elementen?', num: Math.pow(2, n), why: '\\(|\\mathcal{P}(A)| = 2^{' + n + '} = ' + Math.pow(2, n) + '\\).' }; }
        if (t === 1) { var m = rnd(2, 6), k = rnd(2, 6); return { q: '\\(|A| = ' + m + '\\), \\(|B| = ' + k + '\\). Wie viele Elemente hat \\(A \\times B\\)?', num: m * k, why: '\\(|A \\times B| = ' + m + ' \\cdot ' + k + ' = ' + m * k + '\\).' }; }
        var nn = rnd(3, 6), kk = rnd(1, nn - 1), c = 1; for (var i = 0; i < kk; i++) c = c * (nn - i) / (i + 1);
        return { q: 'Berechne \\(\\binom{' + nn + '}{' + kk + '}\\).', num: c, why: '\\(\\binom{' + nn + '}{' + kk + '} = \\frac{' + nn + '!}{' + kk + '!\\,' + (nn - kk) + '!} = ' + c + '\\).' };
      } },
      { id: 'abb', label: 'Abbildungen', make: function () {
        var Y = ['a', 'b', 'c', 'd'].slice(0, rnd(2, 4)), f = [1, 2, 3].map(function () { return pick(Y); });
        var inj = f[0] !== f[1] && f[0] !== f[2] && f[1] !== f[2], sur = Y.every(function (y) { return f.indexOf(y) >= 0; });
        var ask = pick(['injektiv', 'surjektiv']), v = ask === 'injektiv' ? inj : sur;
        var why = ask === 'injektiv' ? (inj ? 'Alle drei Bilder sind verschieden.' : 'Zwei Elemente haben dasselbe Bild.') : (sur ? 'Jedes Element von \\(Y\\) wird getroffen.' : 'Nicht jedes Element von \\(Y\\) wird getroffen.');
        return { q: '\\(f\\colon \\{1, 2, 3\\} \\to ' + setStr(Y) + '\\) mit \\(f(1) = ' + f[0] + '\\), \\(f(2) = ' + f[1] + '\\), \\(f(3) = ' + f[2] + '\\). Ist \\(f\\) ' + ask + '?', choices: ['ja', 'nein'], answer: v ? 'ja' : 'nein', why: why };
      } },
      { id: 'rel', label: 'Relationen', make: function () {
        var X = [1, 2, 3], R = [];
        X.forEach(function (x) { X.forEach(function (y) { if (Math.random() < (x === y ? .7 : .35)) R.push([x, y]); }); });
        var has = function (x, y) { return R.some(function (p) { return p[0] === x && p[1] === y; }); };
        var props = { reflexiv: X.every(function (x) { return has(x, x); }), symmetrisch: R.every(function (p) { return has(p[1], p[0]); }) };
        var ask = pick(['reflexiv', 'symmetrisch']);
        return { q: 'Ist die Relation \\(R = \\{' + R.map(function (p) { return '(' + p[0] + ', ' + p[1] + ')'; }).join(', ') + '\\}\\) auf \\(\\{1, 2, 3\\}\\) ' + ask + '?', choices: ['ja', 'nein'], answer: props[ask] ? 'ja' : 'nein',
          why: ask === 'reflexiv' ? 'Reflexiv heißt: \\((1,1)\\), \\((2,2)\\) und \\((3,3)\\) liegen alle in \\(R\\).' : 'Symmetrisch heißt: Zu jedem Paar \\((x, y)\\) in \\(R\\) liegt auch \\((y, x)\\) in \\(R\\).' };
      } },
      { id: 'zninv', label: 'Inverse in ℤ/pℤ', make: function () {
        var p = pick([5, 7, 11, 13]), a = rnd(2, p - 1), x = 1; while ((a * x) % p !== 1) x++;
        return { q: 'Welches \\(x \\in \\{1, \\dots, ' + (p - 1) + '\\}\\) erfüllt \\(\\bar ' + a + ' \\cdot \\bar x = \\bar 1\\) in \\(\\mathbb{Z}/' + p + '\\mathbb{Z}\\)?', num: x,
          why: '\\(' + a + ' \\cdot ' + x + ' = ' + a * x + ' = ' + Math.floor(a * x / p) + ' \\cdot ' + p + ' + 1\\), also ist \\(\\bar ' + x + '\\) das Inverse von \\(\\bar ' + a + '\\). Weil \\(' + p + '\\) prim ist, hat jedes Element außer \\(\\bar 0\\) ein Inverses (Satz 5.12).' };
      } },
      { id: 'zngruppe', label: 'Gruppe oder nicht?', make: function () {
        var n = rnd(2, 12), prime = [2, 3, 5, 7, 11].indexOf(n) >= 0, k = 2; while (!prime && n % k) k++;
        return { q: 'Ist \\((\\mathbb{Z}/' + n + '\\mathbb{Z} \\setminus \\{\\bar 0\\}, \\cdot)\\) eine Gruppe?', choices: ['ja', 'nein'], answer: prime ? 'ja' : 'nein',
          why: prime ? '\\(' + n + '\\) ist prim, also ist \\(\\mathbb{Z}/' + n + '\\mathbb{Z}\\) ein Körper (Satz 5.12), und die Elemente \\(\\neq \\bar 0\\) bilden eine Gruppe.' :
            '\\(' + n + ' = ' + k + ' \\cdot ' + n / k + '\\), also \\(\\bar ' + k + ' \\cdot \\overline{' + n / k + '} = \\bar 0\\). Das Produkt zweier Elemente der Menge fällt aus ihr heraus – die Multiplikation ist dort nicht einmal eine Verknüpfung.' };
      } },
      { id: 'matmul', label: 'Matrixprodukt', make: function () {
        var v = function () { return rnd(-3, 3); }, A = [[v(), v()], [v(), v()]], B = [[v(), v()], [v(), v()]], i = rnd(0, 1), k = rnd(0, 1);
        var c = A[i][0] * B[0][k] + A[i][1] * B[1][k], tex = function (M) { return '\\begin{pmatrix} ' + M[0][0] + ' & ' + M[0][1] + ' \\\\ ' + M[1][0] + ' & ' + M[1][1] + ' \\end{pmatrix}'; };
        return { q: 'Sei \\(A = ' + tex(A) + '\\) und \\(B = ' + tex(B) + '\\). Wie lautet der Eintrag \\(c_{' + (i + 1) + (k + 1) + '}\\) von \\(C = AB\\)?', num: c,
          why: 'Zeile ' + (i + 1) + ' von \\(A\\) mal Spalte ' + (k + 1) + ' von \\(B\\): \\(' + A[i][0] + ' \\cdot ' + (B[0][k] < 0 ? '(' + B[0][k] + ')' : B[0][k]) + ' + ' + (A[i][1] < 0 ? '(' + A[i][1] + ')' : A[i][1]) + ' \\cdot ' + (B[1][k] < 0 ? '(' + B[1][k] + ')' : B[1][k]) + ' = ' + c + '\\).' };
      } },
      { id: 'uvr', label: 'UVR oder nicht?', make: function () {
        var nz = function () { var v = 0; while (!v) v = rnd(-4, 4); return v; };
        var t = rnd(0, 3), a = nz(), b = nz(), cst = Math.random() < .5 ? 0 : nz();
        var lin = function (x, y) { return a + 'x ' + (b < 0 ? '- ' + (-b) : '+ ' + b) + 'y'; };
        if (t === 0) return { q: 'Ist \\(U = \\{(x, y) \\in \\mathbb{R}^2 : ' + lin() + ' = ' + cst + '\\}\\) ein Untervektorraum des \\(\\mathbb{R}^2\\)?', choices: ['ja', 'nein'], answer: cst === 0 ? 'ja' : 'nein',
          why: cst === 0 ? 'Eine Gerade durch den Ursprung: \\(0\\) erfüllt die Gleichung, und Summen und Vielfache von Lösungen sind wieder Lösungen (die Gleichung ist linear, rechts steht \\(0\\)).' : '\\((0, 0)\\) erfüllt die Gleichung nicht, denn \\(0 \\neq ' + cst + '\\). (U1) ist verletzt – \\(U\\) ist eine verschobene Gerade, ein affiner Unterraum.' };
        if (t === 1) return { q: 'Ist \\(U = \\{(x, y) \\in \\mathbb{R}^2 : x \\cdot y = 0\\}\\) ein Untervektorraum?', choices: ['ja', 'nein'], answer: 'nein',
          why: '\\((1, 0)\\) und \\((0, 1)\\) liegen in \\(U\\), ihre Summe \\((1, 1)\\) nicht: (U2) ist verletzt. Die Null liegt drin, Vielfache auch – ein Fehler reicht.' };
        if (t === 2) { var s = pick([['x \\ge 0', 'nein', '\\((1, 0) \\in U\\), aber \\(-1 \\cdot (1, 0) = (-1, 0) \\notin U\\): (U3) ist verletzt.'], ['x = ' + Math.abs(a) + 'y', 'ja', 'Eine Gerade durch den Ursprung – alle drei Bedingungen gelten.'], ['y = x^2', 'nein', '\\((1, 1) \\in U\\), aber \\(2 \\cdot (1, 1) = (2, 2)\\) nicht, denn \\(2 \\neq 4\\): (U3) ist verletzt.'], ['x, y \\in \\mathbb{Z}', 'nein', '\\((1, 0) \\in U\\), aber \\(\\tfrac12 (1, 0) \\notin U\\): (U3) ist verletzt.']]);
          return { q: 'Ist \\(U = \\{(x, y) \\in \\mathbb{R}^2 : ' + s[0] + '\\}\\) ein Untervektorraum?', choices: ['ja', 'nein'], answer: s[1], why: s[2] }; }
        var z = Math.random() < .5 ? 0 : nz();
        return { q: 'Ist \\(U = \\{(x, y, z) \\in \\mathbb{R}^3 : x ' + (a < 0 ? '- ' + (-a) : '+ ' + a) + 'y ' + (b < 0 ? '- ' + (-b) : '+ ' + b) + 'z = ' + z + '\\}\\) ein Untervektorraum des \\(\\mathbb{R}^3\\)?', choices: ['ja', 'nein'], answer: z === 0 ? 'ja' : 'nein',
          why: z === 0 ? 'Eine Ebene durch den Ursprung (homogene lineare Gleichung) – Kern einer linearen Abbildung, also UVR.' : 'Der Nullvektor erfüllt die Gleichung nicht (\\(0 \\neq ' + z + '\\)) – wie Blatt 6, Aufgabe 2 (b).' };
      } },
      { id: 'lin', label: 'Linear?', make: function () {
        var a = rnd(-3, 3) || 2, b = rnd(1, 4), F = [
          ['(' + a + 'x + ' + b + 'y,\\ x)', true, 'Jede Komponente ist eine Linearkombination von \\(x\\) und \\(y\\) ohne Konstante – das ist ein Matrix-Vektor-Produkt, also linear (Proposition 6.11).'],
          ['(y,\\ x)', true, 'Vertauschen der Koordinaten ist die Matrix \\(\\begin{pmatrix} 0 & 1 \\\\ 1 & 0 \\end{pmatrix}\\), also linear – eine Spiegelung.'],
          ['(x + ' + b + ',\\ y)', false, '\\(f(0, 0) = (' + b + ', 0) \\neq (0, 0)\\). Eine lineare Abbildung bildet \\(0\\) auf \\(0\\) ab (Lemma 6.9). Das ist eine Verschiebung, also nur affin-linear.'],
          ['(x^2,\\ y)', false, '\\(f(2, 0) = (4, 0)\\), aber \\(2 f(1, 0) = (2, 0)\\). Quadrate zerstören die Verträglichkeit mit Vielfachen.'],
          ['(xy,\\ 0)', false, '\\(f(1, 1) = (1, 0)\\), aber \\(f(2, 2) = (4, 0) \\neq 2 f(1, 1)\\).'],
          ['(0,\\ 0)', true, 'Die Nullabbildung ist linear – sie ist der Nullvektor in \\(\\operatorname{Hom}(\\mathbb{R}^2, \\mathbb{R}^2)\\).'],
          ['(|x|,\\ y)', false, '\\(f(-1, 0) = (1, 0)\\), aber \\(-f(1, 0) = (-1, 0)\\).']];
        var f = pick(F);
        return { q: 'Ist \\(f\\colon \\mathbb{R}^2 \\to \\mathbb{R}^2\\), \\(f(x, y) = ' + f[0] + '\\) linear?', choices: ['ja', 'nein'], answer: f[1] ? 'ja' : 'nein', why: f[2] };
      } },
      { id: 'kennz', label: 'Lösungen zählen', make: function () {
        var p = pick([2, 3, 5, 7]), n = rnd(3, 6), r = rnd(1, n), unl = Math.random() < .25;
        if (unl) return { q: 'Die erweiterte Koeffizientenmatrix eines LGS über \\(\\mathbb{F}_' + p + '\\) mit ' + n + ' Unbekannten hat in normierter ZSF ' + r + ' Köpfe in den Variablenspalten und einen weiteren Kopf in der \\(b\\)-Spalte. Wie viele Lösungen gibt es?', num: 0,
          why: 'Ein Kopf in der \\(b\\)-Spalte bedeutet die Zeile \\(0 = 1\\): Das System ist unlösbar (Satz 7.5), also 0 Lösungen.' };
        return { q: 'Ein LGS über \\(\\mathbb{F}_' + p + '\\) mit ' + n + ' Unbekannten hat in normierter ZSF \\(r = ' + r + '\\) Zeilenköpfe, keiner davon in der \\(b\\)-Spalte. Wie viele Lösungen hat es?', num: Math.pow(p, n - r),
          why: 'Es gibt \\(|S| = n - r = ' + (n - r) + '\\) freie Variablen, jede kann \\(' + p + '\\) Werte annehmen: \\(' + p + '^{' + (n - r) + '} = ' + Math.pow(p, n - r) + '\\) Lösungen.' };
      } },
      { id: 'dimker', label: 'Dimensionsformel', make: function () {
        var n = rnd(3, 7), m = rnd(2, 6), r = rnd(1, Math.min(m, n)), ask = pick(['ker', 'im', 'n']);
        if (ask === 'ker') return { q: 'Eine lineare Abbildung \\(\\varphi\\colon \\mathbb{R}^{' + n + '} \\to \\mathbb{R}^{' + m + '}\\) hat \\(\\dim \\operatorname{im} \\varphi = ' + r + '\\). Welche Dimension hat \\(\\ker \\varphi\\)?', num: n - r,
          why: 'Dimensionsformel (Satz 9.9): \\(' + n + ' = \\dim \\ker \\varphi + ' + r + '\\), also \\(\\dim \\ker \\varphi = ' + (n - r) + '\\).' };
        if (ask === 'im') return { q: 'Eine Matrix \\(A \\in \\mathcal{M}_{' + m + ' \\times ' + n + ', \\mathbb{R}}\\) hat einen Lösungsraum \\(\\{x : Ax = 0\\}\\) der Dimension ' + (n - r) + '. Welchen Rang hat \\(A\\)?', num: r,
          why: 'Satz 9.17: \\(\\dim \\mathcal{L} = n - \\operatorname{rg} A\\), also \\(\\operatorname{rg} A = ' + n + ' - ' + (n - r) + ' = ' + r + '\\).' };
        return { q: 'Für \\(\\varphi\\colon V \\to \\mathbb{R}^{' + m + '}\\) gilt \\(\\dim \\ker \\varphi = ' + (n - r) + '\\) und \\(\\dim \\operatorname{im} \\varphi = ' + r + '\\). Welche Dimension hat \\(V\\)?', num: n,
          why: '\\(\\dim V = \\dim \\ker \\varphi + \\dim \\operatorname{im} \\varphi = ' + (n - r) + ' + ' + r + ' = ' + n + '\\).' };
      } },
      { id: 'koord', label: 'Koordinaten in einer Basis', make: function () {
        var b1, b2, det;
        do { b1 = [rnd(-2, 2), rnd(-2, 2)]; b2 = [rnd(-2, 2), rnd(-2, 2)]; det = b1[0] * b2[1] - b1[1] * b2[0]; } while (Math.abs(det) !== 1);
        var l = rnd(-3, 3), mu = rnd(-3, 3), v = [l * b1[0] + mu * b2[0], l * b1[1] + mu * b2[1]], which = rnd(0, 1);
        var t = function (x) { return '(' + x[0] + ', ' + x[1] + ')'; };
        return { q: 'Sei \\(\\mathcal B = (b_1, b_2)\\) mit \\(b_1 = ' + t(b1) + '\\), \\(b_2 = ' + t(b2) + '\\). Wie lautet die ' + (which ? 'zweite' : 'erste') + ' \\(\\mathcal B\\)-Koordinate von \\(v = ' + t(v) + '\\)?', num: which ? mu : l,
          why: 'Löse \\(\\lambda b_1 + \\mu b_2 = v\\), also das LGS mit den Spalten \\(b_1, b_2\\). Ergebnis: \\(\\lambda = ' + l + '\\), \\(\\mu = ' + mu + '\\), d. h. \\(\\Phi_{\\mathcal B}(v) = (' + l + ', ' + mu + ')\\). Probe: \\(' + l + ' \\cdot ' + t(b1) + ' + ' + mu + ' \\cdot ' + t(b2) + ' = ' + t(v) + '\\).' };
      } },
      { id: 'invp', label: 'Inverse über 𝔽ₚ', make: function () {
        var p = pick([5, 7]), m = function (x) { return ((x % p) + p) % p; }, A, det;
        do { A = [[rnd(0, p - 1), rnd(0, p - 1)], [rnd(0, p - 1), rnd(0, p - 1)]]; det = m(A[0][0] * A[1][1] - A[0][1] * A[1][0]); } while (!det);
        var di = 1; while (m(det * di) !== 1) di++;
        var B = [[m(di * A[1][1]), m(-di * A[0][1])], [m(-di * A[1][0]), m(di * A[0][0])]], i = rnd(0, 1), k = rnd(0, 1);
        var tex = function (M) { return '\\begin{pmatrix} ' + M[0][0] + ' & ' + M[0][1] + ' \\\\ ' + M[1][0] + ' & ' + M[1][1] + ' \\end{pmatrix}'; };
        return { q: 'Sei \\(A = ' + tex(A) + '\\) über \\(\\mathbb{F}_' + p + '\\). Welcher Eintrag steht in \\(A^{-1}\\) an der Stelle \\((' + (i + 1) + ', ' + (k + 1) + ')\\)? (Antwort aus \\(\\{0, \\dots, ' + (p - 1) + '\\}\\))', num: B[i][k],
          why: '\\(\\det A = ' + A[0][0] + ' \\cdot ' + A[1][1] + ' - ' + A[0][1] + ' \\cdot ' + A[1][0] + ' = ' + det + '\\) in \\(\\mathbb{F}_' + p + '\\), und \\(' + det + '^{-1} = ' + di + '\\). Für \\(2 \\times 2\\)-Matrizen ist \\(A^{-1} = (\\det A)^{-1}\\begin{pmatrix} d & -b \\\\ -c & a \\end{pmatrix}\\), hier \\(A^{-1} = ' + tex(B) + '\\). Mit Gauß auf \\((A \\mid E_2)\\) kommt dasselbe heraus.' };
      } },
      { id: 'linunab', label: 'Linear unabhängig?', make: function () {
        var v = function () { return rnd(-4, 4); }, a = [v(), v()], b = [v(), v()];
        if (Math.random() < .4) { var t = pick([-2, -1, 2, 3]); b = [t * a[0], t * a[1]]; }
        var det = a[0] * b[1] - a[1] * b[0], ok = det !== 0;
        return { q: 'Sind \\(v_1 = (' + a[0] + ', ' + a[1] + ')\\) und \\(v_2 = (' + b[0] + ', ' + b[1] + ')\\) im \\(\\mathbb{R}^2\\) linear unabhängig?', choices: ['ja', 'nein'], answer: ok ? 'ja' : 'nein',
          why: ok ? 'Keiner ist ein Vielfaches des anderen: \\(' + a[0] + ' \\cdot ' + (b[1] < 0 ? '(' + b[1] + ')' : b[1]) + ' - ' + (a[1] < 0 ? '(' + a[1] + ')' : a[1]) + ' \\cdot ' + (b[0] < 0 ? '(' + b[0] + ')' : b[0]) + ' = ' + det + ' \\neq 0\\). Zwei unabhängige Vektoren im \\(\\mathbb{R}^2\\) bilden sogar eine Basis.'
            : (a[0] === 0 && a[1] === 0 || b[0] === 0 && b[1] === 0 ? 'Einer der Vektoren ist der Nullvektor – eine Menge mit \\(0\\) ist immer linear abhängig.' : 'Die Vektoren liegen auf einer Geraden: \\(' + a[0] + ' \\cdot ' + (b[1] < 0 ? '(' + b[1] + ')' : b[1]) + ' - ' + (a[1] < 0 ? '(' + a[1] + ')' : a[1]) + ' \\cdot ' + (b[0] < 0 ? '(' + b[0] + ')' : b[0]) + ' = 0\\), einer ist ein Vielfaches des anderen.') };
      } }
    ],
    a3: [
      { id: 'einfach', label: 'Integral einfacher Funktionen', make: function () {
        var c1 = rnd(1, 6), c2 = rnd(1, 6), a = rnd(0, 2), l1 = rnd(1, 3), l2 = rnd(1, 4), b = a + l1, e = b + l2;
        if (Math.random() < .3) { var p = rnd(0, 6); return { q: 'Berechne \\(\\int (' + c1 + '\\chi_{[' + a + ', ' + b + ')} + ' + c2 + '\\chi_{[' + b + ', ' + e + ')})\\, d\\delta_{' + p + '}\\) (Dirac-Maß in \\(' + p + '\\)).', num: p >= a && p < b ? c1 : (p >= b && p < e ? c2 : 0),
          why: 'Beim Dirac-Maß zählt nur der Punkt \\(' + p + '\\): \\(\\int \\varphi\\, d\\delta_{' + p + '} = \\varphi(' + p + ')\\).' }; }
        return { q: 'Berechne \\(\\int (' + c1 + '\\chi_{[' + a + ', ' + b + ')} + ' + c2 + '\\chi_{[' + b + ', ' + e + ')})\\, d\\lambda\\).', num: c1 * l1 + c2 * l2,
          why: '\\(' + c1 + ' \\cdot \\lambda([' + a + ', ' + b + ')) + ' + c2 + ' \\cdot \\lambda([' + b + ', ' + e + ')) = ' + c1 + ' \\cdot ' + l1 + ' + ' + c2 + ' \\cdot ' + l2 + ' = ' + (c1 * l1 + c2 * l2) + '\\) (Definition 19.8).' };
      } },
      { id: 'iter', label: 'Fixpunktiteration', make: function () {
        var A = pick([[1, 2], [1, 3], [-1, 2], [1, 4]]), b = rnd(-3, 3) || 1, x0 = rnd(-2, 4);
        var x1 = A[0] * x0 / A[1] + b, x2 = A[0] * x1 / A[1] + b, g = '\\(g(x) = ' + coef(A[0], A[1]) + 'x ' + (b < 0 ? '- ' + (-b) : '+ ' + b) + '\\)';
        if (Math.random() < .5) return { q: 'Für ' + g + ' und \\(x_0 = ' + x0 + '\\): Berechne \\(x_2\\) der Iteration \\(x_{n+1} = g(x_n)\\).', num: x2, why: '\\(x_1 = g(' + x0 + ') = ' + deTex(x1) + '\\), \\(x_2 = g(x_1) = ' + deTex(x2) + '\\). Brüche wie 7/4 kannst du direkt eingeben.' };
        var fp = b / (1 - A[0] / A[1]);
        return { q: 'Welchen Fixpunkt hat ' + g + '?', num: fp, why: 'Aus \\(x = g(x)\\) folgt \\(x^* = \\frac{b}{1 - a} = \\frac{' + b + '}{1 - (' + frac(A[0], A[1]) + ')} = ' + deTex(fp) + '\\).' };
      } },
      { id: 'kontr', label: 'Kontraktion?', make: function () {
        var a = pick([[1, 2], [3, 4], [-2, 3], [5, 4], [-3, 2], [1, 1], [-1, 1], [2, 5]]), lam = Math.abs(a[0] / a[1]), ok = lam < 1;
        return { q: 'Ist \\(g(x) = ' + coef(a[0], a[1]) + 'x + 1\\) eine Kontraktion auf \\(\\mathbb{R}\\)?', choices: ['ja', 'nein'], answer: ok ? 'ja' : 'nein',
          why: '\\(|g(x) - g(y)| = ' + frac(Math.abs(a[0]), a[1]) + '\\,|x - y|\\). ' + (ok ? 'Mit \\(\\lambda = ' + frac(Math.abs(a[0]), a[1]) + ' < 1\\) ist \\(g\\) eine Kontraktion.' : 'Die Konstante ist \\(\\ge 1\\) – keine Kontraktion.') };
      } },
      { id: 'norm', label: 'Matrixnormen', make: function () {
        var v = function () { return (rnd(-6, 6)) / 10; }, M = [[v(), v()], [v(), v()]], zeile = Math.random() < .5;
        var r = [Math.abs(M[0][0]) + Math.abs(M[0][1]), Math.abs(M[1][0]) + Math.abs(M[1][1])], s = [Math.abs(M[0][0]) + Math.abs(M[1][0]), Math.abs(M[0][1]) + Math.abs(M[1][1])];
        var val = Math.max.apply(null, zeile ? r : s), tex = '\\begin{pmatrix} ' + de(M[0][0]) + ' & ' + de(M[0][1]) + ' \\\\ ' + de(M[1][0]) + ' & ' + de(M[1][1]) + ' \\end{pmatrix}';
        return { q: 'Berechne die ' + (zeile ? 'Zeilensummennorm \\(\\|A\\|_\\infty\\)' : 'Spaltensummennorm \\(\\|A\\|_1\\)') + ' von \\(A = ' + tex + '\\).', num: Math.round(val * 10) / 10,
          why: (zeile ? 'Betragssummen der Zeilen: ' + de(r[0]) + ' und ' + de(r[1]) : 'Betragssummen der Spalten: ' + de(s[0]) + ' und ' + de(s[1])) + '. Das Maximum ist ' + de(val) + (val < 1 ? ' – kleiner als 1, also ist \\(x \\mapsto Ax + b\\) eine Kontraktion.' : '.') };
      } },
      { id: 'impl', label: 'Implizite Ableitung', make: function () {
        var T = pick([[3, 4, 5], [4, 3, 5], [6, 8, 10], [5, 12, 13], [8, 6, 10]]), sx = pick([1, -1]), sy = pick([1, -1]), x = sx * T[0], y = sy * T[1];
        return { q: 'Die Gleichung \\(x^2 + y^2 = ' + T[2] * T[2] + '\\) legt nahe \\((' + x + ', ' + y + ')\\) eine Funktion \\(y = g(x)\\) fest. Wie groß ist \\(g\'(' + x + ')\\)?', num: -x / y,
          why: '\\(g\'(x) = -\\frac{\\partial_x F}{\\partial_y F} = -\\frac{2x}{2y} = -\\frac{' + x + '}{' + y + '} = ' + deTex(-x / y) + '\\).' };
      } },
      { id: 'apriori', label: 'Fehlerschranke', make: function () {
        var L = pick([[1, 2], [1, 3], [1, 4]]), d = rnd(1, 3), n = rnd(1, 3), lam = L[0] / L[1], val = Math.pow(lam, n) / (1 - lam) * d;
        return { q: 'Kontraktion mit \\(\\lambda = ' + frac(L[0], L[1]) + '\\) und \\(\\|x_1 - x_0\\| = ' + d + '\\). Welche Schranke liefert die A-priori-Abschätzung für \\(\\|x_' + n + ' - x^*\\|\\)?', num: val,
          why: '\\(\\frac{\\lambda^' + n + '}{1 - \\lambda}\\,\\|x_1 - x_0\\| = ' + deTex(val) + '\\).' };
      } },
      { id: 'neumann', label: 'Neumann-Reihe', make: function () {
        var t = pick([[1, 2], [1, 3], [1, 4], [-1, 2], [2, 3], [-1, 3]]), val = 1 / (1 - t[0] / t[1]);
        return { q: 'Für \\(t = ' + frac(t[0], t[1]) + '\\): Welchen Wert hat \\(\\sum_{k=0}^{\\infty} t^k = (1 - t)^{-1}\\)?', num: val,
          why: '\\(\\frac{1}{1 - t} = ' + deTex(val) + '\\) – die eindimensionale Neumann-Reihe, also die geometrische Reihe.' };
      } },
      { id: 'umkehr', label: 'Umkehrfunktion', make: function () {
        var M, det;
        do { M = [[rnd(-3, 3), rnd(-3, 3)], [rnd(-3, 3), rnd(-3, 3)]]; det = M[0][0] * M[1][1] - M[0][1] * M[1][0]; } while (det === 0 || Math.abs(det) > 4);
        var inv = [[M[1][1] / det, -M[0][1] / det], [-M[1][0] / det, M[0][0] / det]], pos = pick([[0, 0, 'links oben'], [0, 1, 'rechts oben'], [1, 0, 'links unten'], [1, 1, 'rechts unten']]);
        var tex = function (A) { return '\\begin{pmatrix} ' + A[0][0] + ' & ' + A[0][1] + ' \\\\ ' + A[1][0] + ' & ' + A[1][1] + ' \\end{pmatrix}'; };
        return { q: 'Es gilt \\(F(p) = q\\) und \\(J_F(p) = ' + tex(M) + '\\). Welchen Eintrag hat \\(J_{F^{-1}}(q)\\) ' + pos[2] + '?', num: inv[pos[0]][pos[1]],
          why: '\\(J_{F^{-1}}(q) = J_F(p)^{-1} = \\frac{1}{' + det + '}\\begin{pmatrix} ' + M[1][1] + ' & ' + (-M[0][1]) + ' \\\\ ' + (-M[1][0]) + ' & ' + M[0][0] + ' \\end{pmatrix}\\): Diagonale tauschen, Nebendiagonale mit Vorzeichenwechsel, durch \\(\\det = ' + det + '\\) teilen. Der gesuchte Eintrag ist \\(' + deTex(inv[pos[0]][pos[1]]) + '\\).' };
      } },
      { id: 'lagrange', label: 'Lagrange', make: function () {
        if (Math.random() < .5) {
          var T = pick([[3, 4, 5], [4, 3, 5], [6, 8, 10], [5, 12, 13], [8, 6, 10]]), r = rnd(1, 3), mx = Math.random() < .5;
          return { q: 'Bestimme das ' + (mx ? 'Maximum' : 'Minimum') + ' von \\(f(x, y) = ' + T[0] + 'x + ' + T[1] + 'y\\) unter der Nebenbedingung \\(x^2 + y^2 = ' + r * r + '\\).', num: (mx ? 1 : -1) * r * T[2],
            why: '\\(\\nabla f = (' + T[0] + ', ' + T[1] + ')\\) muss parallel zu \\(\\nabla h = (2x, 2y)\\) sein, also \\((x, y) = \\pm\\frac{' + r + '}{' + T[2] + '}(' + T[0] + ', ' + T[1] + ')\\). Einsetzen gibt \\(f = \\pm ' + r + ' \\cdot \\frac{' + T[0] * T[0] + ' + ' + T[1] * T[1] + '}{' + T[2] + '} = \\pm ' + r * T[2] + '\\). ' + (mx ? 'Maximum' : 'Minimum') + ': \\(' + (mx ? '' : '-') + r * T[2] + '\\).' };
        }
        var s = pick([2, 4, 6, 8, 10, 3, 5]);
        return { q: 'Bestimme das Maximum von \\(f(x, y) = xy\\) unter der Nebenbedingung \\(x + y = ' + s + '\\).', num: s * s / 4,
          why: '\\(L = xy + \\lambda(x + y - ' + s + ')\\): \\(y + \\lambda = 0\\), \\(x + \\lambda = 0\\), also \\(x = y = \\frac{' + s + '}{2}\\) und \\(f = \\frac{' + s * s + '}{4} = ' + deTex(s * s / 4) + '\\). Dass es ein Maximum ist, sieht man an \\(f = x(' + s + ' - x)\\), einer nach unten geöffneten Parabel.' };
      } },
      { id: 'sigma', label: 'σ-Algebren', make: function () {
        var n = rnd(3, 5), OM = []; for (var i = 1; i <= n; i++) OM.push(i);
        var gens = [OM.filter(function () { return Math.random() < .5; }), OM.filter(function () { return Math.random() < .4; })];
        var sig = {}, atoms = [];
        OM.forEach(function (x) { var k = gens.map(function (g) { return g.indexOf(x) >= 0 ? 1 : 0; }).join(''); if (!(k in sig)) { sig[k] = atoms.length; atoms.push([]); } atoms[sig[k]].push(x); });
        var S = function (a) { return a.length ? '\\{' + a.join(', ') + '\\}' : '\\emptyset'; };
        return { q: 'Sei \\(\\Omega = \\{1, \\dots, ' + n + '\\}\\), \\(A = ' + S(gens[0]) + '\\) und \\(B = ' + S(gens[1]) + '\\). Wie viele Mengen enthält die erzeugte σ-Algebra \\(\\langle \\{A, B\\} \\rangle^\\sigma\\)?', num: Math.pow(2, atoms.length),
          why: 'Zerlege \\(\\Omega\\) in Atome – Elemente, die \\(A\\) und \\(B\\) nicht trennen: ' + atoms.map(S).join(', ') + '. Jede Menge der σ-Algebra ist eine Vereinigung von Atomen, also gibt es \\(2^{' + atoms.length + '} = ' + Math.pow(2, atoms.length) + '\\) Stück.' };
      } },
      { id: 'volumen', label: 'Volumen linearer Bilder', make: function () {
        var M, det;
        do { M = [[rnd(-3, 3), rnd(-3, 3)], [rnd(-3, 3), rnd(-3, 3)]]; det = M[0][0] * M[1][1] - M[0][1] * M[1][0]; } while (det === 0);
        var tex = '\\begin{pmatrix} ' + M[0][0] + ' & ' + M[0][1] + ' \\\\ ' + M[1][0] + ' & ' + M[1][1] + ' \\end{pmatrix}';
        if (Math.random() < .35) return { q: 'Ein Dreieck hat die Ecken \\((0, 0)\\), \\((' + M[0][0] + ', ' + M[1][0] + ')\\) und \\((' + M[0][1] + ', ' + M[1][1] + ')\\). Wie groß ist seine Fläche?', num: Math.abs(det) / 2,
          why: 'Das Dreieck ist das Bild des Standarddreiecks (Fläche \\(\\tfrac12\\)) unter \\(T = ' + tex + '\\). Also Fläche \\(= \\tfrac12 |\\det T| = \\tfrac12 \\cdot ' + Math.abs(det) + ' = ' + deTex(Math.abs(det) / 2) + '\\).' };
        var p = rnd(1, 3), q = rnd(1, 3), v = [rnd(-4, 4), rnd(-4, 4)];
        return { q: 'Sei \\(T = ' + tex + '\\). Berechne \\(\\lambda\\bigl(T([0, ' + p + '] \\times [0, ' + q + ']) + (' + v[0] + ', ' + v[1] + ')\\bigr)\\).', num: Math.abs(det) * p * q,
          why: 'Die Verschiebung ändert das Maß nicht, \\(T\\) multipliziert es mit \\(|\\det T| = |' + det + '| = ' + Math.abs(det) + '\\): \\(' + Math.abs(det) + ' \\cdot ' + (p * q) + ' = ' + (Math.abs(det) * p * q) + '\\).' };
      } }
    ]
  };

  function trainerUebung(host) {
    var gens = GEN[host.getAttribute('data-fach')] || [];
    host.innerHTML = '<div class="tr-topics"><button type="button" class="is-on" data-t="">Gemischt</button>' + gens.map(function (g) { return '<button type="button" data-t="' + g.id + '">' + g.label + '</button>'; }).join('') + '</div>' +
      '<div class="tr-card"><p class="tr-topic"></p><p class="tr-q"></p><form class="tr-form" autocomplete="off"></form><div class="tr-fb" aria-live="polite"></div></div>' +
      '<div class="tr-bar"><span class="tr-streak"></span><button type="button" class="btn btn-ghost tr-new">Neue Aufgabe <span class="arr" aria-hidden="true">↻</span></button></div>';
    var topic = '', cur = null, done = false, streak = 0, total = 0;
    var elTopic = host.querySelector('.tr-topic'), elQ = host.querySelector('.tr-q'), form = host.querySelector('.tr-form'), fb = host.querySelector('.tr-fb'), elStreak = host.querySelector('.tr-streak');
    function next() {
      var pool = topic ? gens.filter(function (g) { return g.id === topic; }) : gens, g = pick(pool);
      cur = g.make(); cur.label = g.label; done = false;
      elTopic.textContent = g.label; elQ.innerHTML = cur.q; fb.innerHTML = ''; fb.className = 'tr-fb';
      if (cur.choices) form.innerHTML = cur.choices.map(function (c) { return '<button type="button" class="tr-choice" data-c="' + c + '">' + c + '</button>'; }).join('');
      else form.innerHTML = '<input type="text" inputmode="decimal" aria-label="Antwort" placeholder="Zahl oder Bruch, z. B. 3/4" /><button type="submit" class="btn btn-primary">Prüfen</button>';
      form.querySelectorAll('.tr-choice').forEach(function (b) { b.addEventListener('click', function () { check(b.getAttribute('data-c'), b); }); });
      math(host);
    }
    function check(val, btn) {
      if (done) return;
      var ok;
      if (cur.choices) ok = val === cur.answer;
      else { var v = parseNum(val); if (isNaN(v)) { fb.className = 'tr-fb is-hint'; fb.textContent = 'Gib eine Zahl ein – auch als Bruch wie 3/4 oder mit Komma wie 0,75.'; return; } ok = Math.abs(v - cur.num) < (Math.abs(cur.num - Math.round(cur.num)) < 1e-9 ? 1e-6 : 0.0051); }
      done = true; total++; streak = ok ? streak + 1 : 0;
      if (btn) btn.classList.add(ok ? 'is-ok' : 'is-no');
      form.querySelectorAll('button, input').forEach(function (e) { if (!e.classList.contains('tr-new')) e.disabled = true; });
      fb.className = 'tr-fb ' + (ok ? 'is-ok' : 'is-no');
      fb.innerHTML = '<strong>' + (ok ? 'Richtig!' : 'Nicht ganz.') + '</strong> ' + (ok ? '' : 'Richtig wäre: ' + (cur.choices ? cur.answer : dePlain(cur.num)) + '. ') + cur.why;
      elStreak.textContent = streak >= 2 ? streak + ' richtig in Folge' : total + (total === 1 ? ' Aufgabe' : ' Aufgaben') + ' geübt';
      math(fb);
    }
    form.addEventListener('submit', function (e) { e.preventDefault(); var i = form.querySelector('input'); if (i) check(i.value, null); });
    host.querySelector('.tr-new').addEventListener('click', next);
    host.querySelectorAll('[data-t]').forEach(function (b) { b.addEventListener('click', function () { topic = b.getAttribute('data-t'); host.querySelectorAll('[data-t]').forEach(function (x) { x.classList.toggle('is-on', x === b); }); next(); }); });
    elStreak.textContent = 'Locker üben – ohne Punkte, ohne Uhr';
    next();
  }

  /* ---------- Karteikarten (Leitner-Prinzip, Stand nur im Browser) ---------- */
  function kartenUebung(host) {
    var cards = readPool(host); if (!cards.length) return;
    var KEY = 'karten:' + PAGE, boxes = load(KEY) || {};
    var kap = Array.from(new Set(cards.map(function (c) { return c.k; })));
    host.innerHTML = '<div class="tr-topics"><button type="button" class="is-on" data-k="">Alle Kapitel</button>' + kap.map(function (k) { return '<button type="button" data-k="' + k + '">Kapitel ' + k + '</button>'; }).join('') + '</div>' +
      '<div class="kk-card" tabindex="0" role="button" aria-label="Karte umdrehen"><div class="kk-inner"><div class="kk-face kk-front"><span class="kk-tag"></span><p class="kk-term"></p><span class="kk-hint">Tippen zum Umdrehen</span></div>' +
      '<div class="kk-face kk-back"><span class="kk-tag"></span><p class="kk-def"></p></div></div></div>' +
      '<div class="kk-actions"><button type="button" class="btn btn-ghost kk-again">Nochmal</button><button type="button" class="btn btn-primary kk-know">Kann ich</button></div>' +
      '<div class="kk-meta"><span class="kk-prog"></span><button type="button" class="lp-reset kk-reset">Karteikarten zurücksetzen</button></div>';
    var card = host.querySelector('.kk-card'), filter = '', cur = null, last = null;
    function id(c) { return c.k + ':' + c.f; }
    function pool() { return cards.filter(function (c) { return !filter || c.k === filter; }); }
    function next() {
      var p = pool(), minBox = Math.min.apply(null, p.map(function (c) { return boxes[id(c)] || 0; }));
      var cand = p.filter(function (c) { return (boxes[id(c)] || 0) <= minBox + (Math.random() < .25 ? 1 : 0) && c !== last; });
      cur = pick(cand.length ? cand : p); last = cur;
      card.classList.remove('is-flipped');
      host.querySelectorAll('.kk-tag').forEach(function (t) { t.textContent = 'Kapitel ' + cur.k; });
      host.querySelector('.kk-term').innerHTML = cur.f; host.querySelector('.kk-def').innerHTML = cur.b;
      math(card); progress();
    }
    function progress() {
      var p = pool(), sure = p.filter(function (c) { return (boxes[id(c)] || 0) >= 2; }).length;
      host.querySelector('.kk-prog').textContent = sure + ' von ' + p.length + ' Karten sitzen sicher';
    }
    function flip() { card.classList.toggle('is-flipped'); }
    card.addEventListener('click', flip);
    card.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); flip(); } });
    host.querySelector('.kk-know').addEventListener('click', function () { boxes[id(cur)] = Math.min((boxes[id(cur)] || 0) + 1, 3); store(KEY, boxes); next(); });
    host.querySelector('.kk-again').addEventListener('click', function () { boxes[id(cur)] = 0; store(KEY, boxes); next(); });
    host.querySelector('.kk-reset').addEventListener('click', function () { boxes = {}; store(KEY, boxes); next(); });
    host.querySelectorAll('[data-k]').forEach(function (b) { b.addEventListener('click', function () { filter = b.getAttribute('data-k'); host.querySelectorAll('[data-k]').forEach(function (x) { x.classList.toggle('is-on', x === b); }); next(); }); });
    next();
  }

  /* ---------- Beweis-Werkstatt: Schritte in die richtige Reihenfolge bringen ---------- */
  function beweisUebung(host) {
    var proofs = readPool(host); if (!proofs.length) return;
    var idx = 0, placed = [], pool = [], checked = false;
    host.innerHTML = '<div class="tr-topics">' + proofs.map(function (p, i) { return '<button type="button" data-p="' + i + '"' + (i === 0 ? ' class="is-on"' : '') + '>' + p.title + '</button>'; }).join('') + '</div>' +
      '<div class="bw-claim"></div><p class="bw-lead">Tippe die Schritte in der richtigen Reihenfolge an. Ein Tipp auf einen eingesetzten Schritt legt ihn zurück.</p>' +
      '<ol class="bw-proof"></ol><div class="bw-pool"></div>' +
      '<div class="bw-actions"><button type="button" class="btn btn-primary bw-check">Prüfen</button><button type="button" class="btn btn-ghost bw-show">Lösung zeigen</button><button type="button" class="btn btn-ghost bw-reset">Neu mischen</button></div>' +
      '<div class="tr-fb" aria-live="polite"></div>';
    var elClaim = host.querySelector('.bw-claim'), elProof = host.querySelector('.bw-proof'), elPool = host.querySelector('.bw-pool'), fb = host.querySelector('.tr-fb');
    function start(i) {
      idx = i; placed = []; checked = false;
      var n = proofs[i].steps.length;
      do { pool = shuffle(proofs[i].steps.map(function (_, k) { return k; })); } while (n > 1 && pool.every(function (v, k) { return v === k; }));
      elClaim.innerHTML = '<span class="bw-tag">Behauptung</span> ' + proofs[i].claim;
      fb.innerHTML = ''; fb.className = 'tr-fb'; render();
    }
    function render() {
      var steps = proofs[idx].steps;
      elProof.innerHTML = placed.map(function (k, pos) { var cls = checked ? (k === pos ? ' is-ok' : ' is-no') : ''; return '<li><button type="button" class="bw-step' + cls + '" data-placed="' + pos + '">' + steps[k] + '</button></li>'; }).join('') +
        (placed.length < steps.length ? '<li class="bw-slot">' + (placed.length ? 'nächster Schritt …' : 'Erster Schritt …') + '</li>' : '');
      elPool.innerHTML = pool.map(function (k) { return '<button type="button" class="bw-step" data-pool="' + k + '">' + steps[k] + '</button>'; }).join('');
      elProof.querySelectorAll('[data-placed]').forEach(function (b) { b.addEventListener('click', function () { var pos = +b.getAttribute('data-placed'); pool.push(placed.splice(pos, 1)[0]); checked = false; fb.innerHTML = ''; fb.className = 'tr-fb'; render(); }); });
      elPool.querySelectorAll('[data-pool]').forEach(function (b) { b.addEventListener('click', function () { var k = +b.getAttribute('data-pool'); pool.splice(pool.indexOf(k), 1); placed.push(k); checked = false; render(); }); });
      math(host);
    }
    host.querySelector('.bw-check').addEventListener('click', function () {
      var n = proofs[idx].steps.length;
      if (placed.length < n) { fb.className = 'tr-fb is-hint'; fb.textContent = 'Setze zuerst alle ' + n + ' Schritte ein.'; return; }
      checked = true; render();
      var ok = placed.every(function (k, pos) { return k === pos; }), right = placed.filter(function (k, pos) { return k === pos; }).length;
      fb.className = 'tr-fb ' + (ok ? 'is-ok' : 'is-no');
      fb.innerHTML = ok ? '<strong>Perfekt!</strong> Jeder Schritt folgt aus den vorherigen – genau so sieht ein sauberer Beweis aus.' : '<strong>' + right + ' von ' + n + ' Schritten stehen richtig.</strong> Rot markierte Schritte antippen, um sie zurückzulegen. Frag dich bei jedem Schritt: Was brauche ich, damit er gilt?';
    });
    host.querySelector('.bw-show').addEventListener('click', function () { placed = proofs[idx].steps.map(function (_, k) { return k; }); pool = []; checked = true; render(); fb.className = 'tr-fb is-ok'; fb.innerHTML = 'So geht der Beweis. Mische neu und versuche es selbst.'; });
    host.querySelector('.bw-reset').addEventListener('click', function () { start(idx); });
    host.querySelectorAll('[data-p]').forEach(function (b) { b.addEventListener('click', function () { host.querySelectorAll('[data-p]').forEach(function (x) { x.classList.toggle('is-on', x === b); }); start(+b.getAttribute('data-p')); }); });
    start(0);
  }

  /* ---------- Klausuraufgaben: Rechnen wie in der Klausur ---------- */
  /* Kleiner, sicherer Rechenparser (kein eval): Zahlen, + − · / ^, Klammern, pi, e, sqrt, ln, exp */
  function parseExpr(src) {
    var s = String(src).trim().toLowerCase()
      .replace(/[−–]/g, '-').replace(/[·×]/g, '*').replace(/π/g, 'pi').replace(/√/g, 'sqrt').replace(/,/g, '.').replace(/\s+/g, '');
    if (!s) return NaN;
    var i = 0;
    function fail() { throw new Error('parse'); }
    function expr() {
      var v = term();
      while (s[i] === '+' || s[i] === '-') { var o = s[i++]; var w = term(); v = o === '+' ? v + w : v - w; }
      return v;
    }
    function term() {
      var v = unary();
      for (;;) {
        var c = s[i];
        if (c === '*' || c === '/') { i++; var w = unary(); v = c === '*' ? v * w : v / w; }
        else if (c && /[0-9.(a-z]/.test(c)) v = v * power();
        else return v;
      }
    }
    function unary() {
      if (s[i] === '-') { i++; return -unary(); }
      if (s[i] === '+') { i++; return unary(); }
      return power();
    }
    function power() {
      var b = primary();
      if (s[i] === '^') { i++; return Math.pow(b, unary()); }
      return b;
    }
    function primary() {
      var c = s[i];
      if (c === '(') { i++; var v = expr(); if (s[i] !== ')') fail(); i++; return v; }
      var m = /^(\d+\.?\d*|\.\d+)/.exec(s.slice(i));
      if (m) { i += m[0].length; return parseFloat(m[0]); }
      m = /^(sqrt|ln|exp|pi|e)/.exec(s.slice(i));
      if (!m) fail();
      i += m[0].length;
      if (m[0] === 'pi') return Math.PI;
      if (m[0] === 'e') return Math.E;
      var a = s[i] === '(' ? primary() : power();
      return m[0] === 'sqrt' ? Math.sqrt(a) : m[0] === 'ln' ? Math.log(a) : Math.exp(a);
    }
    try { var v = expr(); return i === s.length ? v : NaN; } catch (e) { return NaN; }
  }
  function kaTol(a, part) {
    if (part.tol != null) return part.tol;
    return Math.abs(a - Math.round(a)) < 1e-12 ? 1e-9 : Math.max(5e-4, Math.abs(a) * 5e-4);
  }
  function kaSame(x, ansStr, part) {
    if (!isFinite(x)) return false;
    var a = parseExpr(ansStr);
    if (part.mod) {
      if (Math.abs(x - Math.round(x)) > 1e-9) return false;
      var m = part.mod; return ((Math.round(x) % m) + m) % m === ((Math.round(a) % m) + m) % m;
    }
    return Math.abs(x - a) <= kaTol(a, part);
  }
  function fmtP(x) { return (Math.round(x * 2) / 2).toString().replace('.', ','); }
  function kapLabel(k) { return /^\d+$/.test(k) ? 'Kapitel ' + k : k; }

  function klausurAufgaben(host) {
    var tasks;
    try { tasks = JSON.parse(host.querySelector('script[type="application/json"]').textContent); } catch (e) { return; }
    var KEY = 'ka:' + PAGE + ':';
    var LET = 'abcdefghij';
    var LVL = ['', 'Einstieg', 'Klausurniveau', 'Knifflig'];
    var kaps = [];
    tasks.forEach(function (t) { if (kaps.indexOf(t.kap) < 0) kaps.push(t.kap); });
    var filter = 'alle', timerHandle = null;
    function total(t) { return t.parts.reduce(function (s, p) { return s + p.pts; }, 0); }
    function best(t) { return load(KEY + t.id); }
    function stopTimer() { if (timerHandle) { clearInterval(timerHandle); timerHandle = null; } }
    function toTop() {
      var r = host.getBoundingClientRect();
      if (r.top < 0 || r.top > window.innerHeight * 0.6) host.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
    }
    host.innerHTML = '';
    var view = el('div', 'ka-view');
    host.appendChild(view);

    /* Übersicht */
    function renderList() {
      stopTimer();
      var doneN = 0, got = 0, all = 0;
      tasks.forEach(function (t) { var b = best(t); all += total(t); if (b) { doneN++; got += b.s; } });
      var pct = all ? Math.round(100 * got / all) : 0;
      view.innerHTML =
        '<div class="ka-bar">' +
          '<div class="ka-filter" role="group" aria-label="Nach Kapitel filtern">' +
            ['alle'].concat(kaps).map(function (k) { return '<button type="button" data-f="' + k + '" aria-pressed="' + (k === filter) + '"' + (k === filter ? ' class="is-on"' : '') + '>' + (k === 'alle' ? 'Alle' : (/^\d+$/.test(k) ? 'Kap. ' + k : k)) + '</button>'; }).join('') +
          '</div>' +
          '<div class="ka-actions-top"><button type="button" class="btn btn-ghost ka-rand">Zufällige Aufgabe</button><button type="button" class="btn btn-primary ka-probe">Probeklausur <span class="arr" aria-hidden="true">→</span></button></div>' +
        '</div>' +
        '<div class="ka-progress"><span>' + doneN + ' von ' + tasks.length + ' Aufgaben bearbeitet · ' + fmtP(got) + ' von ' + all + ' Punkten</span><span class="ka-meter" aria-hidden="true"><i style="width:' + pct + '%"></i></span></div>' +
        '<div class="ka-grid"></div>';
      var grid = view.querySelector('.ka-grid');
      tasks.forEach(function (t, ti) {
        if (filter !== 'alle' && t.kap !== filter) return;
        var b = best(t), tot = total(t);
        var card = el('button', 'ka-card' + (b ? ' is-done' : ''));
        card.type = 'button';
        card.innerHTML =
          '<span class="ka-card-top"><span class="ka-kap">' + kapLabel(t.kap) + '</span><span class="ka-lvl" data-l="' + t.lvl + '" title="' + LVL[t.lvl] + '" aria-label="Schwierigkeit: ' + LVL[t.lvl] + '"><i></i><i></i><i></i></span></span>' +
          '<span class="ka-card-title">' + t.title + '</span>' +
          '<span class="ka-card-meta">' + t.parts.length + ' Teile · ' + tot + ' P. · ≈ ' + t.min + ' min</span>' +
          (b ? '<span class="ka-card-best">✓ ' + fmtP(b.s) + ' / ' + tot + ' P.</span>' : '<span class="ka-card-go">Starten <span aria-hidden="true">→</span></span>');
        card.addEventListener('click', function () { openTask([ti], 0, null); });
        grid.appendChild(card);
      });
      view.querySelectorAll('[data-f]').forEach(function (b) { b.addEventListener('click', function () { filter = b.getAttribute('data-f'); renderList(); }); });
      view.querySelector('.ka-rand').addEventListener('click', function () {
        var pool = tasks.map(function (_, i) { return i; }).filter(function (i) { return filter === 'alle' || tasks[i].kap === filter; });
        var open = pool.filter(function (i) { return !best(tasks[i]); });
        var from = open.length ? open : pool;
        openTask([from[Math.floor(Math.random() * from.length)]], 0, null);
      });
      view.querySelector('.ka-probe').addEventListener('click', startProbe);
    }
    function startProbe() {
      var byKap = {};
      tasks.forEach(function (t, i) { (byKap[t.kap] = byKap[t.kap] || []).push(i); });
      var pick = shuffle(Object.keys(byKap)).slice(0, 3).map(function (k) { var a = byKap[k]; return a[Math.floor(Math.random() * a.length)]; });
      pick.sort(function (a, b) { return a - b; });
      openTask(pick, 0, { scores: [], start: Date.now(), limit: pick.reduce(function (s, i) { return s + tasks[i].min; }, 0) * 60 });
    }

    /* Eine Aufgabe (oder Aufgabe k einer Probeklausur) */
    function openTask(list, k, exam) {
      stopTimer();
      var t = tasks[list[k]], tot = total(t);
      var state = t.parts.map(function () { return { hints: 0, wrong: 0, done: false, got: 0 }; });
      view.innerHTML =
        '<div class="ka-top">' +
          '<button type="button" class="ka-back"><span aria-hidden="true">←</span> ' + (exam ? 'Probeklausur abbrechen' : 'Alle Aufgaben') + '</button>' +
          (exam ? '<span class="ka-exam">Aufgabe ' + (k + 1) + ' von ' + list.length + '<span class="ka-clock"></span></span>' : '') +
        '</div>' +
        '<article class="ka-task">' +
          '<header class="ka-task-head"><div><p class="ka-kap">' + kapLabel(t.kap) + ' · ' + LVL[t.lvl] + ' · ≈ ' + t.min + ' min</p><h4 tabindex="-1">' + t.title + '</h4></div><p class="ka-score"><b>0</b> / ' + tot + ' P.</p></header>' +
          '<div class="ka-text">' + t.text + '</div>' +
          '<div class="ka-parts"></div>' +
          '<div class="ka-end" hidden></div>' +
        '</article>';
      math(view.querySelector('.ka-task-head')); math(view.querySelector('.ka-text'));
      view.querySelector('.ka-back').addEventListener('click', function () {
        if (exam && !window.confirm('Probeklausur wirklich abbrechen? Der Stand geht verloren.')) return;
        renderList(); toTop();
      });
      if (exam) {
        var clock = view.querySelector('.ka-clock');
        var tick = function () {
          var left = exam.limit - Math.round((Date.now() - exam.start) / 1000);
          clock.textContent = left >= 0 ? mmss(left) : 'Zeit um';
          clock.classList.toggle('is-late', left < 0);
        };
        tick(); timerHandle = setInterval(tick, 1000);
      }
      var partsBox = view.querySelector('.ka-parts');
      var scoreEl = view.querySelector('.ka-score b');
      function sum() { return state.reduce(function (s, x) { return s + x.got; }, 0); }

      function renderPart(pi) {
        var p = t.parts[pi], st = state[pi];
        var box = el('section', 'ka-part');
        var input = '';
        if (p.type === 'num') input = '<input class="ka-inp" type="text" autocomplete="off" autocapitalize="off" spellcheck="false" aria-label="Deine Antwort zu Teil ' + LET[pi] + '" placeholder="Antwort">';
        if (p.type === 'nums' || p.type === 'kernel') {
          var n = p.type === 'kernel' ? p.matrix[0].length : p.answer.length;
          var cells = [];
          for (var c = 0; c < n; c++) {
            var ph = p.labels ? p.labels[c] : (p.type === 'kernel' ? 'v' + '₁₂₃₄₅₆'[c] : '');
            cells.push('<input class="ka-inp ka-cell" type="text" autocomplete="off" autocapitalize="off" spellcheck="false" aria-label="Eintrag ' + (c + 1) + '" placeholder="' + ph + '">');
          }
          input = '<span class="ka-vec' + (p.grid ? ' is-grid' : '') + '" style="--cols:' + (p.grid || n) + '">' + cells.join('') + '</span>';
        }
        if (p.type === 'mc') {
          input = '<div class="ka-opts">' + shuffle(p.options.map(function (o, i) { return { o: o, i: i }; })).map(function (it) {
            return '<label class="qz-opt"><input type="radio" name="ka-' + t.id + '-' + pi + '" value="' + it.i + '"><span class="qz-mark" aria-hidden="true"></span><span>' + it.o + '</span></label>';
          }).join('') + '</div>';
        }
        var isNum = p.type !== 'mc' && p.type !== 'self';
        var hint = '<button type="button" class="ka-link ka-hint">Tipp <small>(−½ P.)</small></button>';
        box.innerHTML =
          '<div class="ka-q"><span class="ka-l">(' + LET[pi] + ')</span><div class="ka-qt">' + p.q + '</div><span class="ka-pts">' + p.pts + ' P.</span></div>' +
          (p.type === 'self'
            ? '<p class="ka-self-note">Löse diesen Teil auf Papier. Dann deckst du die Musterlösung auf und bewertest dich selbst – so ehrlich wie in einer Korrektur.</p><div class="ka-row"><button type="button" class="btn btn-primary ka-reveal">Musterlösung aufdecken</button>' + hint + '</div>'
            : '<form class="ka-form" novalidate>' + input + '<div class="ka-row"><button type="submit" class="btn btn-primary ka-check">Prüfen</button>' + hint + '<button type="button" class="ka-link ka-give">Lösung zeigen</button></div>' +
              (isNum && pi === 0 ? '<p class="ka-help">Brüche wie <code>3/4</code>, Dezimalkomma, <code>sqrt(3)</code> und <code>pi</code> sind erlaubt.</p>' : '') + '</form>') +
          '<div class="ka-hints"></div><div class="ka-fb" aria-live="polite"></div><div class="ka-steps" hidden></div>';
        partsBox.appendChild(box);
        math(box);
        var hintsBox = box.querySelector('.ka-hints'), fb = box.querySelector('.ka-fb'), stepsBox = box.querySelector('.ka-steps');
        var hintBtn = box.querySelector('.ka-hint');
        function updHintBtn() {
          if (st.done || st.hints >= p.hints.length) { hintBtn.hidden = true; return; }
          hintBtn.innerHTML = (st.hints ? 'Noch ein Tipp' : 'Tipp') + ' <small>(−½ P.)</small>';
        }
        hintBtn.addEventListener('click', function () {
          if (st.hints >= p.hints.length) return;
          var h = el('p', 'ka-hint-txt', '<span class="ka-hint-n">Tipp ' + (st.hints + 1) + '</span> ' + p.hints[st.hints]);
          hintsBox.appendChild(h); math(h); st.hints++; updHintBtn();
        });
        updHintBtn();

        /* Lösungsweg: Schritt für Schritt aufdecken */
        function showSteps(mode) {
          stepsBox.hidden = false;
          var shown = 0;
          stepsBox.innerHTML = '<p class="ka-steps-h">Lösungsweg</p><ol></ol><div class="ka-row"><button type="button" class="ka-link ka-next"></button><button type="button" class="ka-link ka-allsteps">Alles zeigen</button></div>';
          var ol = stepsBox.querySelector('ol'), nx = stepsBox.querySelector('.ka-next'), al = stepsBox.querySelector('.ka-allsteps');
          function label() { nx.innerHTML = (shown ? 'Nächster Schritt' : 'Lösungsweg vergleichen') + ' <span aria-hidden="true">↓</span>'; al.hidden = !shown; }
          function one() {
            if (shown >= p.steps.length) return;
            var li = el('li', '', p.steps[shown]); ol.appendChild(li); math(li); shown++;
            if (shown >= p.steps.length) nx.parentNode.hidden = true; else label();
          }
          nx.addEventListener('click', one);
          al.addEventListener('click', function () { while (shown < p.steps.length) one(); });
          label();
          if (mode === 'all') { while (shown < p.steps.length) one(); }
          else if (mode === 'first') one();
          ol.hidden = false;
        }
        function finish(got, msg, cls) {
          st.done = true; st.got = got;
          box.classList.add('is-done', got >= p.pts ? 'is-full' : got > 0 ? 'is-part' : 'is-zero');
          box.querySelectorAll('input,.ka-check,.ka-give,.ka-reveal').forEach(function (x) { x.disabled = true; });
          hintBtn.hidden = true;
          var help = box.querySelector('.ka-help'); if (help) help.hidden = true;
          box.querySelector('.ka-pts').textContent = fmtP(got) + ' / ' + p.pts + ' P.';
          fb.className = 'ka-fb ' + cls; fb.innerHTML = msg; math(fb);
          scoreEl.textContent = fmtP(sum());
          if (pi + 1 < t.parts.length) {
            renderPart(pi + 1);
            var nextInp = partsBox.lastChild.querySelector('input.ka-inp');
            if (nextInp) setTimeout(function () { try { nextInp.focus({ preventScroll: true }); } catch (e) {} }, 60);
          } else endTask();
        }
        function penalty() { return 0.5 * st.hints + 0.5 * st.wrong; }

        if (p.type === 'self') {
          var rv = box.querySelector('.ka-reveal');
          rv.addEventListener('click', function () {
            rv.disabled = true; hintBtn.hidden = true;
            showSteps('all');
            var rate = el('div', 'ka-rate', '<p>Wie viel davon stand auf deinem Papier?</p><div class="ka-row">' +
              [[0, 'Nichts Brauchbares'], [p.pts / 2, 'Die Idee, nicht sauber'], [p.pts, 'Vollständig']].map(function (r) { return '<button type="button" class="tr-choice" data-g="' + r[0] + '">' + r[1] + ' <small>(' + fmtP(r[0]) + ' P.)</small></button>'; }).join('') + '</div>');
            stepsBox.appendChild(rate);
            rate.querySelectorAll('[data-g]').forEach(function (b) {
              b.addEventListener('click', function () {
                rate.querySelectorAll('button').forEach(function (x) { x.disabled = true; x.classList.toggle('is-ok', x === b); });
                var raw = +b.getAttribute('data-g');
                var g = raw > 0 ? Math.max(0, raw - penalty()) : 0;
                finish(g, g >= p.pts ? '<strong>Stark.</strong> Ein Beweis, der so dasteht, bekommt volle Punkte.' : g > 0 ? '<strong>Ehrlich bewertet.</strong> Schreib den Beweis jetzt noch einmal sauber auf – mit jeder Begründung.' : '<strong>Kein Problem.</strong> Lies die Musterlösung, schließ sie und schreib sie aus dem Kopf auf.', g > 0 ? 'is-ok' : 'is-no');
              });
            });
          });
          return;
        }

        var form = box.querySelector('form');
        function check() {
          if (p.type === 'mc') {
            var ch = form.querySelector('input:checked');
            if (!ch) { fb.className = 'ka-fb is-hint'; fb.textContent = 'Wähle zuerst eine Antwort.'; return; }
            var right = +ch.value === p.answer;
            form.querySelectorAll('.qz-opt').forEach(function (lab) {
              var inp = lab.querySelector('input');
              if (+inp.value === p.answer) lab.classList.add('is-right'); else if (inp.checked) lab.classList.add('is-wrong');
            });
            if (right) { finish(Math.max(0, p.pts - penalty()), '<strong>Richtig.</strong>', 'is-ok'); showSteps(); }
            else { finish(0, '<strong>Leider nicht.</strong> Die richtige Antwort ist markiert – hier der Weg dorthin:', 'is-no'); showSteps('first'); }
            return;
          }
          var ins = form.querySelectorAll('.ka-inp');
          var vals = Array.prototype.map.call(ins, function (x) { return x.value; });
          if (vals.some(function (v) { return !v.trim(); })) { fb.className = 'ka-fb is-hint'; fb.textContent = vals.length > 1 ? 'Fülle zuerst alle Felder aus.' : 'Gib zuerst eine Antwort ein.'; return; }
          var nums = vals.map(parseExpr);
          var bad = false;
          ins.forEach(function (x, i) { var b = !isFinite(nums[i]); x.classList.toggle('is-bad', b); bad = bad || b; });
          if (bad) { fb.className = 'ka-fb is-hint'; fb.innerHTML = 'Das kann ich nicht als Zahl lesen. Schreib zum Beispiel <code>-3/4</code>, <code>0,25</code> oder <code>2-sqrt(3)</code>.'; return; }
          var ok, soft = false, msgWrong = '<strong>Noch nicht.</strong> Rechne noch einmal nach – oder hol dir einen Tipp.';
          if (p.type === 'num') ok = kaSame(nums[0], p.answer, p);
          else if (p.type === 'nums') {
            var flags = nums.map(function (x, i) { return kaSame(x, p.answer[i], p); });
            ok = flags.every(Boolean);
            var nr = flags.filter(Boolean).length;
            if (!ok && nr) msgWrong = '<strong>' + nr + ' von ' + flags.length + ' Einträgen stimmen.</strong> Prüf die anderen noch einmal.';
          } else if (p.type === 'kernel') {
            var zero = nums.every(function (x) { return Math.abs(x) < 1e-12; });
            var res = p.matrix.map(function (row) { return row.reduce(function (s, a, j) { return s + a * nums[j]; }, 0); });
            ok = !zero && res.every(function (r) { return Math.abs(r) < 1e-9; });
            if (zero) { soft = true; msgWrong = '<strong>Der Nullvektor zählt nicht</strong> – gesucht ist ein Vektor \\(v \\ne 0\\).'; }
            else if (!ok) msgWrong = '<strong>Noch nicht:</strong> Einsetzen ergibt \\((' + res.map(function (r) { return fmt(r); }).join(',\\ ') + ')\\) statt des Nullvektors.';
          }
          if (ok) {
            var g = Math.max(0, p.pts - penalty());
            finish(g, '<strong>Richtig!</strong>' + (g < p.pts ? ' Wegen Tipps oder Fehlversuchen gibt es ' + fmtP(g) + ' von ' + p.pts + ' Punkten.' : ' Volle Punktzahl.') + (p.type === 'kernel' ? ' Jedes Vielfache \\(\\ne 0\\) wäre auch richtig.' : ''), 'is-ok');
            showSteps();
          } else if (soft) {
            fb.className = 'ka-fb is-hint'; fb.innerHTML = msgWrong; math(fb);
          } else {
            st.wrong++;
            fb.className = 'ka-fb is-no'; fb.innerHTML = msgWrong + (st.wrong >= 2 ? ' Du kannst dir auch die Lösung zeigen lassen.' : ''); math(fb);
          }
        }
        form.addEventListener('submit', function (e) { e.preventDefault(); check(); });
        box.querySelector('.ka-give').addEventListener('click', function () {
          if (p.type === 'num') form.querySelector('.ka-inp').value = p.answer;
          if (p.type === 'nums') form.querySelectorAll('.ka-inp').forEach(function (x, i) { x.value = p.answer[i]; });
          if (p.type === 'mc') form.querySelectorAll('.qz-opt').forEach(function (lab) { if (+lab.querySelector('input').value === p.answer) lab.classList.add('is-right'); });
          finish(0, '<strong>Diesmal kein Punkt</strong> – aber der Lösungsweg zählt mehr. Geh ihn Schritt für Schritt durch:', 'is-no');
          showSteps('first');
        });
      }

      function endTask() {
        var got = sum();
        var prev = best(t);
        if (!prev || got > prev.s) store(KEY + t.id, { s: got, of: tot });
        var end = view.querySelector('.ka-end');
        end.hidden = false;
        var pct = Math.round(100 * got / tot);
        var msg = pct >= 90 ? 'Klausurreif.' : pct >= 50 ? 'Solide – mit den Lösungswegen sitzt es beim nächsten Mal ganz.' : 'Geh die Lösungswege noch einmal durch und rechne die Aufgabe morgen erneut.';
        if (exam) {
          exam.scores[k] = { s: got, of: tot, title: t.title };
          var last = k + 1 >= list.length;
          end.innerHTML = '<p class="ka-end-score">' + fmtP(got) + ' / ' + tot + ' P.</p><p>' + msg + '</p><div class="ka-row"><button type="button" class="btn btn-primary ka-go">' + (last ? 'Zur Auswertung' : 'Weiter zu Aufgabe ' + (k + 2)) + ' <span class="arr" aria-hidden="true">→</span></button></div>';
          end.querySelector('.ka-go').addEventListener('click', function () { if (last) examSummary(exam); else openTask(list, k + 1, exam); toTop(); });
        } else {
          end.innerHTML = '<p class="ka-end-score">' + fmtP(got) + ' / ' + tot + ' P.</p><span class="ka-meter" aria-hidden="true"><i style="width:' + pct + '%"></i></span><p>' + msg + '</p><div class="ka-row"><button type="button" class="btn btn-primary ka-nexttask">Nächste Aufgabe <span class="arr" aria-hidden="true">→</span></button><button type="button" class="btn btn-ghost ka-again">Nochmal rechnen</button><button type="button" class="ka-link ka-tolist">Zur Übersicht</button></div>';
          end.querySelector('.ka-nexttask').addEventListener('click', function () { openTask([(list[0] + 1) % tasks.length], 0, null); toTop(); });
          end.querySelector('.ka-again').addEventListener('click', function () { openTask(list, 0, null); toTop(); });
          end.querySelector('.ka-tolist').addEventListener('click', function () { renderList(); toTop(); });
        }
      }
      renderPart(0);
      try { view.querySelector('.ka-task-head h4').focus({ preventScroll: true }); } catch (e) {}
    }

    function examSummary(exam) {
      stopTimer();
      var got = 0, all = 0;
      exam.scores.forEach(function (x) { got += x.s; all += x.of; });
      var used = Math.round((Date.now() - exam.start) / 1000);
      var pct = Math.round(100 * got / all);
      var prev = load(KEY + 'probe');
      if (!prev || pct > prev.p) store(KEY + 'probe', { p: pct });
      view.innerHTML =
        '<div class="ka-top"><button type="button" class="ka-back"><span aria-hidden="true">←</span> Alle Aufgaben</button></div>' +
        '<article class="ka-task ka-summary"><p class="eyebrow">Auswertung der Probeklausur</p>' +
        '<p class="ka-end-score">' + fmtP(got) + ' / ' + all + ' Punkte <small>(' + pct + ' %)</small></p><span class="ka-meter" aria-hidden="true"><i style="width:' + pct + '%"></i></span>' +
        '<ul class="ka-sumlist">' + exam.scores.map(function (x) { return '<li><span>' + x.title + '</span><b>' + fmtP(x.s) + ' / ' + x.of + ' P.</b></li>'; }).join('') + '</ul>' +
        '<p>Zeit: ' + mmss(used) + ' von ' + mmss(exam.limit) + (used > exam.limit ? ' – etwas zu lang. In der Klausur gilt: erst die sicheren Teile, dann der Rest.' : ' – gut in der Zeit.') + '</p>' +
        '<p>' + (pct >= 50 ? 'Faustregel: Mit der Hälfte der Punkte bist du auf gutem Weg. Schau dir die Teile mit wenig Punkten noch einmal an.' : 'Noch nicht die Hälfte – kein Grund zur Sorge. Nimm dir die Aufgaben einzeln vor und geh die Lösungswege Schritt für Schritt durch.') + '</p>' +
        '<div class="ka-row"><button type="button" class="btn btn-primary ka-probe2">Neue Probeklausur <span class="arr" aria-hidden="true">→</span></button><button type="button" class="ka-link ka-tolist">Zur Übersicht</button></div></article>';
      view.querySelector('.ka-back').addEventListener('click', function () { renderList(); toTop(); });
      view.querySelector('.ka-tolist').addEventListener('click', function () { renderList(); toTop(); });
      view.querySelector('.ka-probe2').addEventListener('click', function () { startProbe(); toTop(); });
    }

    renderList();
  }
  document.querySelectorAll('[data-ka]').forEach(function (host) {
    lazy(host, function () {
      try { klausurAufgaben(host); }
      catch (e) { host.textContent = 'Die Klausuraufgaben konnten nicht geladen werden.'; if (window.console) console.error(e); }
    });
  });

  /* ---------- Übungsart wählen: Klausuraufgaben · Schnelltest · Locker üben ---------- */
  document.querySelectorAll('.modi').forEach(function (m) {
    var btns = Array.prototype.slice.call(m.querySelectorAll('[data-modus]'));
    var panels = m.parentNode.querySelectorAll('[data-modus-panel]');
    var HASH = { klausuraufgaben: 'aufgaben', klausurmodus: 'schnell', ueben: 'locker' };
    function show(k, save) {
      btns.forEach(function (b) { var on = b.getAttribute('data-modus') === k; b.classList.toggle('is-on', on); b.setAttribute('aria-selected', on ? 'true' : 'false'); b.tabIndex = on ? 0 : -1; });
      panels.forEach(function (p) {
        p.hidden = p.getAttribute('data-modus-panel') !== k;
        if (!p.hidden) p.querySelectorAll('[data-ka]').forEach(flushLazy);
      });
      if (save) store('modus:' + PAGE, k);
    }
    btns.forEach(function (b, i) {
      b.addEventListener('click', function () { show(b.getAttribute('data-modus'), true); });
      b.addEventListener('keydown', function (e) {
        if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
        var j = (i + (e.key === 'ArrowRight' ? 1 : btns.length - 1)) % btns.length;
        btns[j].focus(); show(btns[j].getAttribute('data-modus'), true); e.preventDefault();
      });
    });
    function fromHash() { var k = HASH[location.hash.slice(1)]; if (k) { show(k, false); return true; } return false; }
    if (!fromHash()) { var saved = load('modus:' + PAGE); show(saved && m.querySelector('[data-modus="' + saved + '"]') ? saved : 'aufgaben', false); }
    window.addEventListener('hashchange', fromHash);
  });

  /* ---------- Reiter ---------- */
  document.querySelectorAll('.ueben').forEach(function (u) {
    var tabs = u.querySelectorAll('.tab'), panels = u.querySelectorAll('.tabpanel');
    tabs.forEach(function (t) {
      t.addEventListener('click', function () {
        tabs.forEach(function (x) { x.classList.toggle('is-on', x === t); x.setAttribute('aria-selected', x === t ? 'true' : 'false'); });
        panels.forEach(function (p) { p.hidden = p.getAttribute('data-panel') !== t.getAttribute('data-tab'); });
      });
    });
  });
  document.querySelectorAll('[data-uebung]').forEach(function (host) {
    var k = host.getAttribute('data-uebung');
    try {
      if (k === 'trainer') trainerUebung(host);
      if (k === 'karten') kartenUebung(host);
      if (k === 'beweis') beweisUebung(host);
    } catch (e) { host.textContent = 'Diese Übung konnte nicht geladen werden.'; }
  });

  document.querySelectorAll('.lernbereich').forEach(mathChunks);
  updateLernpfad();
})();
