/* Komfort-Funktionen der Lernseiten (Analysis III, Lineare Algebra I):
   Kapitel-Leiste, Spickzettel, LaTeX-Kopie, Feedback-Links, Anker-Links,
   Fortschritt sichern/laden, Tastaturbedienung.
   Wird VOR lernen.js geladen, damit die Kartendaten noch im Dokument stehen. */
(function () {
  'use strict';

  var EMAIL = 'M.Guenkaya@campus.lmu.de';
  var PAGE = (location.pathname.split('/').pop() || 'seite').replace('.html', '');
  var FACH = PAGE === 'analysis-3' ? 'Analysis III' : PAGE === 'lineare-algebra-1' ? 'Lineare Algebra I' : document.title.split('·')[0].trim();
  var reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* Kartendaten sichern, bevor lernen.js die Übungsbereiche aufbaut */
  var CARDS = [];
  var kartenHost = document.querySelector('[data-uebung="karten"]');
  if (kartenHost) {
    var js = kartenHost.querySelector('script[type="application/json"]');
    if (js) { try { CARDS = JSON.parse(js.textContent); } catch (e) {} }
  }

  function el(tag, cls, html) { var e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; }
  function load(k) { try { var v = localStorage.getItem(k); return v ? JSON.parse(v) : null; } catch (e) { return null; } }
  function render(root) {
    if (window.renderMathInElement) {
      try { window.renderMathInElement(root, { delimiters: [{ left: '\\(', right: '\\)', display: false }, { left: '\\[', right: '\\]', display: true }], throwOnError: false }); } catch (e) {}
    }
  }
  /* Text eines Elements mit Formeln als LaTeX (statt doppelt gerenderter KaTeX-Ausgabe) */
  function plain(node) {
    if (!node) return '';
    var c = node.cloneNode(true);
    c.querySelectorAll('.katex').forEach(function (k) {
      var a = k.querySelector('annotation[encoding="application/x-tex"]');
      k.replaceWith(document.createTextNode(a ? '$' + a.textContent.trim() + '$' : k.textContent));
    });
    c.querySelectorAll('button, .fb-report').forEach(function (b) { b.remove(); });
    return c.textContent.replace(/\s+/g, ' ').trim();
  }

  function ready(fn) { if (document.readyState !== 'loading') setTimeout(fn, 0); else document.addEventListener('DOMContentLoaded', function () { setTimeout(fn, 0); }); }

  ready(function () {
    var lernWrap = document.querySelector('#lernpfad .wrap');
    var moduls = Array.prototype.slice.call(document.querySelectorAll('article.modul[id^="kapitel-"]'));

    /* ---------- Mitlaufende Kapitel-Leiste ---------- */
    if (lernWrap && moduls.length) {
      var nav = el('nav', 'kapnav'); nav.setAttribute('aria-label', 'Kapitel');
      var inner = el('div', 'kapnav-inner');
      inner.appendChild(el('span', 'kapnav-label', 'Kapitel'));
      var links = moduls.map(function (m) {
        var num = m.id.replace('kapitel-', ''), h = m.querySelector('.modul-head h2');
        var a = el('a', null, (/^\d+$/.test(num) && +num < 10 ? '§ ' : '') + num + ' <span class="kn-ok" aria-label="bestanden">✓</span>');
        a.href = '#' + m.id; a.title = h ? h.textContent : '';
        var q = m.querySelector('.quiz[data-quiz-id]'); a.setAttribute('data-quiz', q ? q.getAttribute('data-quiz-id') : '');
        inner.appendChild(a); return a;
      });
      nav.appendChild(inner);
      var anchor = document.querySelector('#lernpfad .kapitel-head') || lernWrap.firstElementChild;
      anchor.parentNode.insertBefore(nav, anchor);
      var marks = function () {
        links.forEach(function (a) {
          var best = load('lernpfad:' + PAGE + ':' + a.getAttribute('data-quiz'));
          a.classList.toggle('is-done', !!(best && best.ratio >= 0.8));
        });
      };
      marks();
      document.addEventListener('lernpfad:update', marks);
      if ('IntersectionObserver' in window) {
        var vis = {};
        var io = new IntersectionObserver(function (ents) {
          ents.forEach(function (en) { vis[en.target.id] = en.isIntersecting ? en.intersectionRect.height : 0; });
          var best = null, bh = 0;
          moduls.forEach(function (m) { if ((vis[m.id] || 0) > bh) { bh = vis[m.id]; best = m.id; } });
          links.forEach(function (a) { var on = a.getAttribute('href') === '#' + best; a.classList.toggle('is-current', on); if (on) a.setAttribute('aria-current', 'true'); else a.removeAttribute('aria-current'); });
          var cur = inner.querySelector('.is-current');
          if (cur && inner.scrollWidth > inner.clientWidth) inner.scrollTo({ left: cur.offsetLeft - inner.clientWidth / 3, behavior: reduce ? 'auto' : 'smooth' });
        }, { threshold: [0, .1, .25, .5, .75, 1], rootMargin: '-20% 0px -40% 0px' });
        moduls.forEach(function (m) { io.observe(m); });
      }
    }

    /* ---------- Anker-Links mit Kopier-Symbol (Kapitel und Wochen) ---------- */
    function linkBtn(id, label) {
      var b = el('button', 'anchor-copy', '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 14a4 4 0 0 0 5.66 0l3-3a4 4 0 0 0-5.66-5.66l-1 1"/><path d="M14 10a4 4 0 0 0-5.66 0l-3 3a4 4 0 0 0 5.66 5.66l1-1"/></svg>');
      b.type = 'button'; b.setAttribute('aria-label', label); b.title = label;
      b.addEventListener('click', function (e) {
        e.preventDefault(); e.stopPropagation();
        var url = location.origin + location.pathname + '#' + id;
        if (window.copyText) window.copyText(url, b, '✓');
        if (history.replaceState) history.replaceState(null, '', '#' + id);
      });
      return b;
    }
    moduls.forEach(function (m) {
      var h = m.querySelector('.modul-head h2'); if (!h) return;
      h.appendChild(linkBtn(m.id, 'Link zu diesem Kapitel kopieren'));
    });
    document.querySelectorAll('details.week[id]').forEach(function (w) {
      var s = w.querySelector('summary .week-no'); if (s) s.appendChild(linkBtn(w.id, 'Link zu dieser Woche kopieren'));
    });
    var openHash = function () {
      var id = location.hash.slice(1); if (!id) return;
      var t = document.getElementById(decodeURIComponent(id)); if (!t) return;
      var d = t.tagName === 'DETAILS' ? t : t.closest('details');
      while (d) { d.open = true; d = d.parentElement && d.parentElement.closest('details'); }
    };
    openHash(); window.addEventListener('hashchange', openHash);

    /* ---------- Fortschritt sichern / laden ---------- */
    var lp = document.querySelector('.lernpfad');
    if (lp) {
      var box = el('div', 'lp-backup');
      box.innerHTML = '<button type="button" class="lp-reset lp-export">Fortschritt sichern</button><label class="lp-reset lp-import">Fortschritt laden<input type="file" accept="application/json,.json" hidden></label><span class="lp-backup-msg" aria-live="polite"></span>';
      lp.appendChild(box);
      var msg = box.querySelector('.lp-backup-msg');
      box.querySelector('.lp-export').addEventListener('click', function () {
        var data = {};
        try { for (var i = 0; i < localStorage.length; i++) { var k = localStorage.key(i); if (/^(lernpfad|karten):/.test(k)) data[k] = localStorage.getItem(k); } } catch (e) {}
        var blob = new Blob([JSON.stringify({ app: 'mirkan-analysis', version: 1, saved: new Date().toISOString(), data: data }, null, 1)], { type: 'application/json' });
        var a = document.createElement('a'); a.href = URL.createObjectURL(blob);
        a.download = 'lernfortschritt-' + new Date().toISOString().slice(0, 10) + '.json';
        document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
        msg.textContent = Object.keys(data).length + ' Einträge gesichert.';
      });
      box.querySelector('input[type=file]').addEventListener('change', function (e) {
        var f = e.target.files && e.target.files[0]; if (!f) return;
        var r = new FileReader();
        r.onload = function () {
          try {
            var j = JSON.parse(r.result);
            if (!j || j.app !== 'mirkan-analysis' || typeof j.data !== 'object') throw new Error('Format');
            var n = 0;
            Object.keys(j.data).forEach(function (k) { if (/^(lernpfad|karten):/.test(k) && typeof j.data[k] === 'string') { localStorage.setItem(k, j.data[k]); n++; } });
            msg.textContent = n + ' Einträge geladen – die Seite wird aktualisiert …';
            setTimeout(function () { location.reload(); }, 900);
          } catch (err) { msg.textContent = 'Diese Datei ist keine gültige Sicherung.'; }
        };
        r.readAsText(f);
      });
    }

    /* ---------- Spickzettel: Definitionen & Sätze nachschlagen ---------- */
    if (CARDS.length) {
      var panel = el('aside', 'spick'); panel.id = 'spickzettel'; panel.setAttribute('aria-label', 'Definitionen und Sätze'); panel.hidden = true;
      var kaps = Array.from(new Set(CARDS.map(function (c) { return c.k; })));
      panel.innerHTML = '<div class="spick-head"><p class="eyebrow">Spickzettel · ' + FACH + '</p><button type="button" class="spick-close" aria-label="Spickzettel schließen">×</button></div>' +
        '<input class="spick-search" type="search" placeholder="Begriff suchen …" aria-label="Spickzettel durchsuchen" autocomplete="off" />' +
        '<div class="spick-list">' + kaps.map(function (k) {
          return '<section><h3>' + (/^\d+$/.test(k) && +k < 10 ? '§ ' : 'Kapitel ') + k + '</h3><dl>' +
            CARDS.filter(function (c) { return c.k === k; }).map(function (c) { return '<div class="spick-item"><dt>' + c.f + '</dt><dd>' + c.b + '</dd></div>'; }).join('') + '</dl></section>';
        }).join('') + '</div>';
      document.body.appendChild(panel);
      var opener = null, rendered = false;
      var open = function (btn) {
        opener = btn; panel.hidden = false;
        if (!rendered) { render(panel); rendered = true; }
        requestAnimationFrame(function () { panel.classList.add('is-open'); });
        panel.querySelector('.spick-search').focus({ preventScroll: true });
      };
      var close = function () { panel.classList.remove('is-open'); setTimeout(function () { panel.hidden = true; }, reduce ? 0 : 250); if (opener) opener.focus({ preventScroll: true }); };
      panel.querySelector('.spick-close').addEventListener('click', close);
      document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !panel.hidden) close(); });
      panel.querySelector('.spick-search').addEventListener('input', function (e) {
        var q = e.target.value.trim().toLowerCase();
        panel.querySelectorAll('.spick-item').forEach(function (it) { it.hidden = !!q && it.textContent.toLowerCase().indexOf(q) < 0; });
        panel.querySelectorAll('.spick-list section').forEach(function (s) { s.hidden = !s.querySelector('.spick-item:not([hidden])'); });
      });
      var mk = function (cls) { var b = el('button', cls, '<span aria-hidden="true">§</span> Definitionen &amp; Sätze nachschlagen'); b.type = 'button'; b.setAttribute('aria-controls', 'spickzettel'); b.addEventListener('click', function () { open(b); }); return b; };
      var head = document.querySelector('.testen-head');
      if (head) head.appendChild(mk('btn btn-ghost spick-open'));
      var fab = mk('spick-fab'); fab.hidden = true; document.body.appendChild(fab);
      var testen = document.getElementById('testen');
      if (testen && 'IntersectionObserver' in window) {
        new IntersectionObserver(function (ents) { fab.hidden = !ents[0].isIntersecting; }, { rootMargin: '-30% 0px -30% 0px' }).observe(testen);
      }
    }

    /* ---------- LaTeX-Quelltext kopieren (Formeln in Merke-Boxen und abgesetzte Formeln) ---------- */
    var tex = el('button', 'tex-copy', 'LaTeX kopieren'); tex.type = 'button'; tex.hidden = true; document.body.appendChild(tex);
    var texTarget = null, hideT = null;
    var showTex = function (k) {
      var a = k.querySelector('annotation[encoding="application/x-tex"]'); if (!a) return;
      clearTimeout(hideT); texTarget = a.textContent.trim();
      var r = k.getBoundingClientRect();
      tex.hidden = false;
      tex.style.top = (window.pageYOffset + r.top - 30) + 'px';
      tex.style.left = Math.max(8, Math.min(window.pageXOffset + r.right - tex.offsetWidth, document.documentElement.clientWidth - tex.offsetWidth - 8)) + 'px';
    };
    var hideTex = function () { hideT = setTimeout(function () { tex.hidden = true; }, 400); };
    var bindTex = function (root) {
      root.querySelectorAll('.box-merke .katex, .box-body .katex-display .katex').forEach(function (k) {
        if (k.dataset.tex) return; k.dataset.tex = '1';
        k.setAttribute('tabindex', '0');
        k.addEventListener('mouseenter', function () { showTex(k); });
        k.addEventListener('mouseleave', hideTex);
        k.addEventListener('focus', function () { showTex(k); });
        k.addEventListener('blur', hideTex);
      });
    };
    tex.addEventListener('mouseenter', function () { clearTimeout(hideT); });
    tex.addEventListener('mouseleave', hideTex);
    tex.addEventListener('mousedown', function (e) { e.preventDefault(); });
    tex.addEventListener('click', function () { if (texTarget && window.copyText) window.copyText(texTarget, tex, 'Kopiert'); });
    setTimeout(function () { bindTex(document); }, 300);
    document.querySelectorAll('details.box').forEach(function (d) { d.addEventListener('toggle', function () { if (d.open) bindTex(d); }); });

    /* ---------- „Unklarheit oder Tippfehler melden“ unter jeder Auswertung ---------- */
    function reportLink(fb) {
      if (fb.querySelector('.fb-report')) return;
      var quiz = fb.closest('.quiz[data-quiz-id]'), klausur = fb.closest('.klausur'), tr = fb.closest('[data-uebung]');
      var id, ctx, qtext = '';
      if (quiz) {
        var qid = quiz.getAttribute('data-quiz-id'), cnt = quiz.querySelector('.qz-count');
        id = qid + (cnt ? ' · ' + cnt.textContent.replace(/\s+/g, ' ').trim() : '');
        ctx = 'Kapitel ' + qid.split('-k')[1] + ', Wissens-Check';
        qtext = plain(quiz.querySelector('.qz-q, .qz-question, legend'));
      } else if (klausur) {
        id = 'klausur'; ctx = 'Klausurmodus';
      } else if (tr) {
        var topic = tr.querySelector('.tr-topic, .tr-topics .is-on');
        id = tr.getAttribute('data-uebung') + (topic ? ' · ' + topic.textContent.trim() : '');
        ctx = tr.getAttribute('data-uebung') === 'beweis' ? 'Beweis-Werkstatt' : 'Zufallsaufgaben';
        qtext = plain(tr.querySelector('.tr-q, .bw-claim'));
      } else return;
      var subject = '[Tutorium] ' + FACH + ' – Feedback ' + ctx;
      var body = 'Hallo Mirkan,\n\nmir ist bei folgender Aufgabe etwas aufgefallen:\n\nSeite: ' + location.origin + location.pathname + '\nAufgaben-ID: ' + id + '\n' + (qtext ? 'Frage: ' + qtext.slice(0, 400) + '\n' : '') + '\nWas ist unklar oder falsch?\n\n';
      var a = el('a', 'fb-report', 'Unklarheit oder Tippfehler melden');
      a.href = 'mailto:' + EMAIL + '?subject=' + encodeURIComponent(subject) + '&body=' + encodeURIComponent(body);
      fb.appendChild(a);
    }
    var scan = function () {
      document.querySelectorAll('.qz-fb.is-ok, .qz-fb.is-no, .tr-fb.is-ok, .tr-fb.is-no, .qz-sum').forEach(reportLink);
    };
    if ('MutationObserver' in window) {
      var pend = false;
      new MutationObserver(function () { if (pend) return; pend = true; requestAnimationFrame(function () { pend = false; scan(); bindTex(document.querySelector('#lernpfad') || document); }); })
        .observe(document.getElementById('lernpfad') || document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
    }

    /* ---------- Tastaturbedienung im Übungsbereich ---------- */
    var active = null;
    var areas = '.quiz, .klausur, [data-uebung]';
    document.addEventListener('pointerdown', function (e) { var a = e.target.closest && e.target.closest(areas); if (a) active = a; }, true);
    document.addEventListener('focusin', function (e) { var a = e.target.closest && e.target.closest(areas); if (a) active = a; });
    document.addEventListener('keydown', function (e) {
      if (!active || e.altKey || e.ctrlKey || e.metaKey) return;
      var t = e.target, tag = (t.tagName || '').toLowerCase();
      if (tag === 'textarea' || (tag === 'input' && !/^(radio|checkbox)$/.test(t.type)) || tag === 'select') {
        if (e.key === 'Enter' && tag === 'input') return; /* Formulare reagieren selbst auf Enter */
        return;
      }
      if (active.offsetParent === null) return;
      var r = active.getBoundingClientRect(); if (r.bottom < 0 || r.top > window.innerHeight) return;
      var visible = function (b) { return b && b.offsetParent !== null && !b.disabled; };
      if (active.matches('[data-uebung="karten"]')) {
        if (e.key === ' ' || e.key === 'Spacebar') { var c = active.querySelector('.kk-card'); if (c) { e.preventDefault(); c.click(); } }
        else if (e.key === 'ArrowRight') { var k = active.querySelector('.kk-know'); if (visible(k)) { e.preventDefault(); k.click(); } }
        else if (e.key === 'ArrowLeft') { var g = active.querySelector('.kk-again'); if (visible(g)) { e.preventDefault(); g.click(); } }
        return;
      }
      if (/^[1-9]$/.test(e.key)) {
        var n = +e.key - 1;
        var opts = Array.prototype.filter.call(active.querySelectorAll('input[type=radio], input[type=checkbox], .tr-form button, .tr-choices button'), function (x) { return !x.disabled && (x.offsetParent !== null || x.closest('label') && x.closest('label').offsetParent !== null); });
        if (opts[n]) { e.preventDefault(); opts[n].click(); opts[n].focus({ preventScroll: true }); }
        return;
      }
      if (e.key === 'Enter') {
        var btns = Array.prototype.filter.call(active.querySelectorAll('button'), visible);
        var main = btns.filter(function (b) { return /Prüfen|Weiter|Auswertung|Abgeben|Neue Aufgabe|Nächste/.test(b.textContent); });
        var pref = main.filter(function (b) { return /Prüfen|Abgeben/.test(b.textContent); })[0] || main[0];
        if (pref && !(tag === 'button')) { e.preventDefault(); pref.click(); }
      }
    });
    var hint = document.querySelector('.testen-head');
    if (hint) hint.appendChild(el('p', 'kbd-hint', 'Tastatur: <kbd>1</kbd>–<kbd>4</kbd> Antwort wählen · <kbd>Enter</kbd> bestätigen · Karteikarten: <kbd>Leertaste</kbd> umdrehen, <kbd>←</kbd> Nochmal, <kbd>→</kbd> Kann ich'));
  });
})();

/* Ankündigung (z. B. Klausur-Repetitorium LA): animiertes Hinweisfenster beim Öffnen der Seite,
   einmal pro Browser-Sitzung; danach bleibt der Hinweis oben im Kopfbereich anklickbar. */
(function () {
  'use strict';
  var pop = document.querySelector('.ann-pop');
  var card = document.getElementById('klausur-repetitorium');
  if (!pop || !card) return;
  var KEY = 'ann-repetitorium-la-2026-12';
  var last = null;
  function open() {
    last = document.activeElement;
    pop.hidden = false;
    void pop.offsetWidth;
    pop.classList.add('is-open');
    var go = pop.querySelector('[data-ann-go]');
    setTimeout(function () { go.focus({ preventScroll: true }); }, 60);
    try { sessionStorage.setItem(KEY, '1'); } catch (e) {}
  }
  function close(restore) {
    pop.classList.remove('is-open');
    setTimeout(function () { pop.hidden = true; }, 380);
    if (restore && last && last.focus) last.focus({ preventScroll: true });
  }
  function show() {
    card.scrollIntoView({ behavior: 'smooth', block: 'start' });
    card.classList.remove('is-flash'); void card.offsetWidth; card.classList.add('is-flash');
    if (history.replaceState) history.replaceState(null, '', '#klausur-repetitorium');
  }
  pop.querySelectorAll('[data-ann-close]').forEach(function (b) { b.addEventListener('click', function () { close(true); }); });
  pop.querySelector('[data-ann-go]').addEventListener('click', function (e) { e.preventDefault(); close(false); setTimeout(show, 200); });
  pop.addEventListener('click', function (e) { if (e.target === pop) close(true); });
  document.addEventListener('keydown', function (e) {
    if (pop.hidden) return;
    if (e.key === 'Escape') close(true);
    if (e.key === 'Tab') {
      var f = pop.querySelectorAll('a, button'), a = f[0], z = f[f.length - 1];
      if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus(); }
      else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); }
    }
  });
  document.querySelectorAll('[data-ann-open]').forEach(function (a) { a.addEventListener('click', function (e) { e.preventDefault(); show(); }); });
  var seen = false; try { seen = sessionStorage.getItem(KEY) === '1'; } catch (e) {}
  if (!seen && location.hash !== '#klausur-repetitorium') setTimeout(open, 700);
})();
