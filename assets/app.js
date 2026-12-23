/**
 * Moteur partagé du site Al-Moulakhkhas Al-Fiqhi.
 * Chaque page HTML ne contient presque rien : cette application construit l'en-tête, le panneau latéral
 * (sommaire, marque-pages, progression), la couverture, etc. à partir de sommaire.js.
 *
 * <body data-page="home | book | chapter" data-book="N" data-id="N-M">
 */
(function () {
  'use strict';

  var script = document.currentScript;
  var ROOT = new URL('../', script.src).href; // racine du site, quel que soit le dossier de la page
  var BOOKS = window.SOMMAIRE || [];
  var CFG = window.SITE || {};
  var PAGE = document.body.getAttribute('data-page') || 'home';
  var CUR_BOOK = parseInt(document.body.getAttribute('data-book') || '0', 10) || null;
  var CUR_ID = document.body.getAttribute('data-id') || null;
  var CUR_KEY = CUR_ID ? 'sub-' + CUR_ID : null;
  var root = document.documentElement;

  /* ---------- utilitaires ---------- */
  function $(s, r) { return (r || document).querySelector(s); }
  function $$(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function norm(s) {
    return String(s || '').toLowerCase()
      .normalize('NFD').replace(/[̀-ͯ]/g, '')   // accents latins
      .replace(/[ً-ٰٟ]/g, '')               // voyelles arabes
      .replace(/[’'ʿʾ‘`]/g, '');
  }
  var store = {
    get: function (k, d) { try { var v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set: function (k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} },
    del: function (k) { try { localStorage.removeItem(k); } catch (e) {} }
  };
  var IC = {
    list: 'M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01',
    bm: 'M6 3h12v18l-6-4-6 4z',
    chart: 'M5 20v-7M12 20V4M19 20v-11',
    menu: 'M4 6h16M4 12h16M4 18h16',
    moon: 'M20 14.5A8.5 8.5 0 0 1 9.5 4 8.5 8.5 0 1 0 20 14.5z',
    sun: 'M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.5M17.5 17.5 19 19M19 5l-1.5 1.5M6.5 17.5 5 19'
  };
  function I(n, c) {
    return '<svg class="ic ' + (c || '') + '" viewBox="0 0 24 24" aria-hidden="true">' +
      (n === 'sun' ? '<circle cx="12" cy="12" r="4"/>' : '') + '<path d="' + IC[n] + '"/></svg>';
  }

  /* ---------- données ---------- */
  var flat = [];
  BOOKS.forEach(function (b) {
    b.chapters.forEach(function (c) {
      flat.push({ key: 'sub-' + c.id, book: b, ch: c, num: b.id + '.' + c.id.split('-')[1], url: ROOT + 'kitab-' + b.id + '/sub-' + c.id + '.html' });
    });
  });
  function bookUrl(b) { return ROOT + 'kitab-' + b.id + '/index.html'; }
  function byKey(key) { for (var i = 0; i < flat.length; i++) if (flat[i].key === key) return flat[i]; return null; }
  function bookRead(b) { return b.chapters.filter(function (c) { return read['sub-' + c.id]; }).length; }
  function plural(n, w) { return n + ' ' + w + (n > 1 ? 's' : ''); }

  var read = store.get('fiqh_read_status', {});   // { 'sub-1-2': true }
  var marks = store.get('fiqh_bookmarks', []);    // [{ id, key, i, ex, t }]
  marks = marks.map(function (m) { return typeof m === 'string' ? { id: 'm' + m, key: m, i: -1, ex: '', t: 0 } : m; });
  var pos = store.get('fiqh_pos', {});            // position de lecture par chapitre (0 à 1)
  var last = store.get('fiqh_last', null);        // dernier chapitre ouvert { key, t }
  function hasMark(key) { return marks.some(function (m) { return m.key === key; }); }
  function saveMarks() { store.set('fiqh_bookmarks', marks); }

  /* ---------- disponibilité des fichiers (chapitres ajoutés un par un) ---------- */
  var AVAIL = null;
  function loadAvailability() {
    if (CFG.checkAvailability === false) return Promise.resolve(null);
    if (navigator.onLine === false) return Promise.resolve(store.get('fiqh_avail_last', null));
    if (window.Capacitor || location.protocol === 'file:') return Promise.resolve(null); // application : tout est embarqué
    try {
      var c = JSON.parse(sessionStorage.getItem('fiqh_avail') || 'null');
      if (c && Date.now() - c.t < 300000) return Promise.resolve(c.m);
    } catch (e) {}
    return Promise.all(flat.map(function (f) {
      return fetch(f.url, { method: 'HEAD', cache: 'no-store' })
        .then(function (r) { return [f.key, r.ok]; })
        .catch(function () { return [f.key, null]; });
    })).then(function (pairs) {
      var m = {}, unknown = false;
      pairs.forEach(function (p) { if (p[1] === null) unknown = true; m[p[0]] = p[1]; });
      if (unknown) return store.get('fiqh_avail_last', null);
      try { sessionStorage.setItem('fiqh_avail', JSON.stringify({ t: Date.now(), m: m })); } catch (e) {}
      store.set('fiqh_avail_last', m);
      return m;
    });
  }
  function isAvail(key) { return key === CUR_KEY || !AVAIL || AVAIL[key] !== false; }

  /* ---------- thème et taille du texte ---------- */
  var mq = window.matchMedia ? matchMedia('(prefers-color-scheme: dark)') : { matches: false };
  var themeMode = (function () { try { var t = localStorage.getItem('fiqh_theme'); return t === 'dark' || t === 'light' ? t : 'auto'; } catch (e) { return 'auto'; } })();
  function applyTheme() {
    var d = themeMode === 'dark' || (themeMode === 'auto' && mq.matches);
    root.dataset.theme = d ? 'dark' : 'light';
    var m = $('meta[name="theme-color"]'); if (m) m.setAttribute('content', d ? '#0e1311' : '#17402f');
    $$('[data-theme-set]').forEach(function (b) { b.setAttribute('aria-pressed', b.dataset.themeSet === themeMode); });
  }
  function setTheme(m) {
    themeMode = m;
    try { if (m === 'auto') localStorage.removeItem('fiqh_theme'); else localStorage.setItem('fiqh_theme', m); } catch (e) {}
    applyTheme();
  }
  var FS = [0.9, 1, 1.12, 1.26, 1.42];
  var fontLevel = Math.max(-1, Math.min(3, +store.get('fiqh_font', 0) || 0));
  function applyFont() { root.style.setProperty('--zoom', FS[fontLevel + 1]); }
  function setFont(d) {
    fontLevel = Math.max(-1, Math.min(3, fontLevel + d)); store.set('fiqh_font', fontLevel); applyFont();
    toast('Texte : ' + Math.round(FS[fontLevel + 1] * 100) + ' %');
  }
  applyFont();

  /* ---------- coquille commune ---------- */
  var side, veil;
  function shell() {
    $('#app').innerHTML =
      '<div id="prog"></div>' +
      '<header class="top">' +
        '<button class="ib" id="menu" aria-label="Ouvrir le sommaire">' + I('menu') + '</button>' +
        '<span class="where" id="where"></span>' +
        '<button class="ib" data-add aria-label="Poser un marque-page">' + I('bm') + '</button>' +
        '<button class="ib" id="theme" aria-label="Basculer clair ou sombre">' + I('moon', 'moon') + I('sun', 'sun') + '</button>' +
      '</header>' +
      '<nav id="side" aria-label="Navigation du livre">' +
        '<div class="brand"><span class="ar-t" lang="ar" dir="rtl">الملخص الفقهي</span><span>Al-Moulakhkhas Al-Fiqhi</span></div>' +
        '<div class="tabs" role="tablist">' +
          '<button role="tab" data-tab="toc">' + I('list') + 'Sommaire</button>' +
          '<button role="tab" data-tab="bm">' + I('bm') + 'Marque-pages</button>' +
          '<button role="tab" data-tab="pg">' + I('chart') + 'Progression</button>' +
        '</div>' +
        '<div class="panel" id="p-toc"><input id="search" type="search" placeholder="Rechercher (FR / AR)…" aria-label="Rechercher un chapitre" autocomplete="off"><div id="toc"></div></div>' +
        '<div class="panel" id="p-bm" hidden><button class="act" data-add>' + I('bm') + 'Marquer cet endroit</button><div id="bmlist"></div></div>' +
        '<div class="panel" id="p-pg" hidden>' +
          '<div class="ring" id="ring"><div><strong id="pct">0 %</strong><small id="count"></small></div></div>' +
          '<a class="act" id="last" hidden></a>' +
          '<button class="act ghost" id="toggle-read" hidden></button>' +
          '<p class="offstate" data-off></p>' +
          '<button class="act ghost" data-sync hidden>Vérifier le hors connexion</button>' +
          '<button class="act ghost" data-install hidden>Installer l’application</button>' +
          '<p class="offstate" data-ios hidden>Sur iPhone ou iPad : ouvrez cette page dans Safari, touchez Partager, puis « Sur l’écran d’accueil ».</p>' +
          '<div id="pglist"></div>' +
          '<div class="rst" id="rst"></div>' +
        '</div>' +
        '<div class="prefs"><div class="seg" aria-label="Thème"><button data-theme-set="light">Clair</button><button data-theme-set="dark">Sombre</button><button data-theme-set="auto">Auto</button></div>' +
        '<div class="seg small" aria-label="Taille du texte"><button data-size="-1" id="f-dec">A−</button><button data-size="1" id="f-inc">A+</button></div></div>' +
      '</nav><div id="veil"></div>' +
      '<main><article id="art"></article></main>' +
      '<div class="dock">' +
        '<button data-open="toc">' + I('list') + '<span>Sommaire</span></button>' +
        '<button data-open="bm">' + I('bm') + '<span>Marque-pages</span></button>' +
        '<button data-open="pg">' + I('chart') + '<span>Progression</span></button>' +
      '</div><div id="toast" role="status"></div><div id="pop" role="dialog" aria-label="Note"><div></div><button>Fermer</button></div>';
    side = $('#side'); veil = $('#veil');
    var chap = PAGE === 'chapter';
    $$('[data-add]').forEach(function (b) { if (!chap && b.closest('.top')) b.hidden = true; });
    $('#where').textContent = PAGE === 'home' ? 'Accueil' : '';
  }

  /* ---------- messages ---------- */
  var toastT;
  function toast(msg, label, fn) {
    var t = $('#toast');
    t.innerHTML = '<span>' + esc(msg) + '</span>' + (label ? '<button id="toast-act">' + esc(label) + '</button>' : '');
    t.classList.add('on');
    if (label) $('#toast-act').onclick = function () { t.classList.remove('on'); fn(); };
    clearTimeout(toastT); toastT = setTimeout(function () { t.classList.remove('on'); }, label ? 7000 : 2200);
  }
  function showNote(ref) {
    var id = (ref.getAttribute('href') || '').replace('#', ''), li = id && document.getElementById(id);
    if (!li) return false;
    var c = li.cloneNode(true);
    $$('a[role="doc-backlink"], a.footnote-back', c).forEach(function (a) { a.remove(); });
    var p = $('#pop');
    p.firstChild.innerHTML = '<h4>Note ' + esc(ref.textContent.replace(/[^\d]/g, '')) + '</h4><div class="nb">' + c.innerHTML + '</div>';
    p.style.display = 'block';
    return true;
  }
  function hideNote() { var p = $('#pop'); if (p) p.style.display = 'none'; }

  /* ---------- panneau latéral ---------- */
  var ui = store.get('fiqh_ui', {});
  function tab(n) {
    ui.tab = n; store.set('fiqh_ui', ui);
    $$('[data-tab]').forEach(function (b) { b.setAttribute('aria-selected', b.dataset.tab === n); });
    ['toc', 'bm', 'pg'].forEach(function (x) { $('#p-' + x).hidden = x !== n; });
  }
  function drawer(o) {
    side.classList.toggle('open', o); veil.classList.toggle('on', o);
    document.body.style.overflow = o && matchMedia('(max-width:960px)').matches ? 'hidden' : '';
  }

  function renderToc() {
    var h = '<a data-p="index" href="' + ROOT + 'index.html"' + (PAGE === 'home' ? ' class="on"' : '') + '><span class="no">⌂</span><span class="tt">Accueil</span></a>';
    BOOKS.forEach(function (b) {
      var n = bookRead(b);
      h += '<a class="grp' + (PAGE === 'book' && b.id === CUR_BOOK ? ' on' : '') + '" href="' + bookUrl(b) + '" data-g="' + b.id + '"><span>' + b.id + '. ' + esc(b.titleFr) + '</span><em>' + n + '/' + b.chapters.length + '</em></a>';
      b.chapters.forEach(function (c) {
        var key = 'sub-' + c.id, num = b.id + '.' + c.id.split('-')[1], s = norm(c.titleFr + ' ' + (c.titleAr || '') + ' ' + b.titleFr + ' ' + (b.titleAr || ''));
        if (isAvail(key)) {
          h += '<a data-c data-p="' + key + '" data-s="' + esc(s) + '" href="' + ROOT + 'kitab-' + b.id + '/sub-' + c.id + '.html"><span class="no">' + num + '</span><span class="tt">' + esc(c.titleFr) + '</span><i class="mini"><b></b></i></a>';
        } else {
          h += '<div class="nx" data-s="' + esc(s) + '"><span class="no">' + num + '</span><span class="tt">' + esc(c.titleFr) + ' <em>(bientôt)</em></span></div>';
        }
      });
    });
    $('#toc').innerHTML = h;
    filterToc();
  }
  function filterToc() {
    var q = norm($('#search').value.trim());
    var vis = {};
    $$('#toc [data-s]').forEach(function (a) { a.hidden = !!q && a.dataset.s.indexOf(q) < 0; });
    $$('#toc a.grp').forEach(function (g) {
      var any = false, n = g.nextElementSibling;
      while (n && !n.classList.contains('grp')) { if (n.dataset.s !== undefined && !n.hidden) any = true; n = n.nextElementSibling; }
      g.hidden = !!q && !any;
    });
    var home = $('#toc a[data-p="index"]'); if (home) home.hidden = !!q;
  }

  /* ---------- affichage de l'état de lecture ---------- */
  function ratioOf(key) { return read[key] ? 1 : (pos[key] || 0); }
  function render() {
    var n = flat.filter(function (f) { return read[f.key]; }).length;
    $$('#toc a[data-c]').forEach(function (a) {
      var k = a.dataset.p, r = ratioOf(k);
      a.classList.toggle('lu', !!read[k]); a.classList.toggle('started', r > 0.03);
      a.classList.toggle('on', k === CUR_KEY);
      a.querySelector('.mini b').style.width = r * 100 + '%';
    });
    $$('#toc a.grp').forEach(function (g) {
      var b = BOOKS.filter(function (x) { return String(x.id) === g.dataset.g; })[0];
      if (b) g.querySelector('em').textContent = bookRead(b) + '/' + b.chapters.length;
    });
    var pc = flat.length ? Math.round(n / flat.length * 100) : 0;
    $('#ring').style.setProperty('--v', pc); $('#pct').textContent = pc + ' %'; $('#count').textContent = n + ' / ' + flat.length + ' chapitres lus';

    var l = $('#bmlist'); l.textContent = '';
    var ms = marks.slice().sort(function (x, y) { return (y.t || 0) - (x.t || 0); }), shown = 0;
    ms.forEach(function (m) {
      var f = byKey(m.key); if (!f) return; shown++;
      var c = document.createElement('div'); c.className = 'bm';
      var a = document.createElement('a'); a.href = m.i >= 0 ? f.url + '?bm=' + encodeURIComponent(m.id) : f.url;
      a.innerHTML = '<strong>' + esc(f.ch.titleFr) + '</strong>' + (m.ex ? '<small dir="auto">« ' + esc(m.ex) + ' »</small>' : '') +
        '<em>Livre ' + f.book.id + ' · ' + esc(f.book.titleFr) + (m.t ? ' · ' + new Date(m.t).toLocaleDateString('fr-FR') : '') + '</em>';
      a.onclick = function (ev) {
        if (f.key === CUR_KEY && m.i >= 0) { ev.preventDefault(); drawer(false); var el = locate(m); if (el) flashAt(el); }
      };
      var d = document.createElement('button'); d.textContent = '×'; d.setAttribute('aria-label', 'Supprimer ce marque-page');
      d.onclick = function () { removeMark(m.id); };
      c.appendChild(a); c.appendChild(d); l.appendChild(c);
    });
    if (!shown) l.innerHTML = '<p class="empty">Aucun marque-page. Placez-vous sur un passage d’un chapitre, puis touchez « Marquer cet endroit ».</p>';

    var pl = $('#pglist'); pl.textContent = '';
    var cur = flat.filter(function (f) { return !read[f.key] && (pos[f.key] || 0) > 0.03 && isAvail(f.key); });
    if (cur.length) {
      pl.innerHTML = '<p class="empty">En cours de lecture</p>' + cur.map(function (f) {
        return '<a href="' + f.url + '"><span class="no">' + f.num + '</span><span class="tt">' + esc(f.ch.titleFr) + '</span><i class="mini" style="display:block"><b style="width:' + (pos[f.key] * 100) + '%"></b></i></a>';
      }).join('');
    }
    var lf = last && byKey(last.key), lk = $('#last'), res = $('#resume');
    if (lf && lf.key !== CUR_KEY || (lf && PAGE !== 'chapter')) {
      var t = 'Reprendre : ' + lf.ch.titleFr; t = t.length > 70 ? t.slice(0, 68) + '…' : t;
      lk.hidden = false; lk.href = lf.url; lk.textContent = t;
      if (res) { res.hidden = false; res.href = lf.url; res.textContent = t; }
    } else { lk.hidden = true; if (res) res.hidden = true; }
    var tr = $('#toggle-read'); tr.hidden = PAGE !== 'chapter';
    if (CUR_KEY) tr.textContent = read[CUR_KEY] ? 'Marquer ce chapitre comme non lu' : 'Marquer ce chapitre comme lu';
    var rb = $('#read-btn2');
    if (rb && CUR_KEY) { rb.textContent = read[CUR_KEY] ? '✓ Chapitre lu (annuler)' : '✓ Marquer ce chapitre comme lu'; rb.classList.toggle('alt', !!read[CUR_KEY]); }
    $$('[data-add]').forEach(function (b) { if (b.closest('.top')) b.classList.toggle('on', CUR_KEY && hasMark(CUR_KEY)); });
    renderReset();
  }
  function setRead(v) {
    if (v) read[CUR_KEY] = true; else delete read[CUR_KEY];
    store.set('fiqh_read_status', read); render();
    toast(v ? 'Chapitre marqué comme lu.' : 'Chapitre marqué comme non lu.');
  }

  /* ---------- réinitialisation (confirmation sur la page même) ---------- */
  var RESETS = [
    { id: 'chap', txt: 'Effacer la progression de ce chapitre', hint: 'chapitre lu et position de lecture', chapOnly: true },
    { id: 'prog', txt: 'Effacer toute la progression de lecture', hint: 'chapitres lus et positions' },
    { id: 'marks', txt: 'Supprimer tous les marque-pages', hint: '' },
    { id: 'all', txt: 'Tout effacer', hint: 'progression et marque-pages' }
  ];
  var pending = null;
  function renderReset() {
    var box = $('#rst'); if (!box) return;
    box.innerHTML = RESETS.filter(function (r) { return !r.chapOnly || PAGE === 'chapter'; }).map(function (r) {
      if (pending === r.id) {
        return '<div class="ask"><strong>' + esc(r.txt) + ' ?</strong><br><button data-reset-yes="' + r.id + '">Oui, effacer</button><button data-reset-no="1">Annuler</button></div>';
      }
      return '<div><button class="l" data-reset="' + r.id + '">' + esc(r.txt) + '</button>' + (r.hint ? '<small>' + esc(r.hint) + '</small>' : '') + '</div>';
    }).join('');
  }
  function doReset(id) {
    var msg = '';
    if (id === 'chap') { delete read[CUR_KEY]; delete pos[CUR_KEY]; if (last && last.key === CUR_KEY) last = null; msg = 'Progression du chapitre effacée.'; }
    if (id === 'prog' || id === 'all') { read = {}; pos = {}; last = null; msg = 'Progression de lecture effacée.'; }
    if (id === 'marks' || id === 'all') { marks = []; msg = id === 'all' ? 'Progression et marque-pages effacés.' : 'Marque-pages supprimés.'; }
    store.set('fiqh_read_status', read); store.set('fiqh_pos', pos); saveMarks();
    if (last) store.set('fiqh_last', last); else store.del('fiqh_last');
    pending = null; manualOff = true;
    refreshAll(); toast(msg);
  }
  function refreshAll() {
    renderToc(); render();
    if (PAGE === 'home') fillHome(); else if (PAGE === 'book') fillBook(); else paintMarks();
  }

  /* ---------- marque-pages sur un passage ---------- */
  function bt(el) { return el.textContent.replace(/\s+/g, ' ').replace(/^\u2055\s*/, '').trim(); }
  function blocks() {
    var r = $('#prose'); if (!r) return [];
    return $$('p, li, h1, h2, h3, h4, table', r).filter(function (el) { return !el.closest('.footnotes') && !el.querySelector('p, li, h1, h2, h3, h4'); });
  }
  function topBlock() {
    var bl = blocks();
    for (var i = 0; i < bl.length; i++) if (bl[i].getBoundingClientRect().bottom > 80) return { i: i, el: bl[i] };
    return bl.length ? { i: bl.length - 1, el: bl[bl.length - 1] } : null;
  }
  function locate(m) {
    if (m.i < 0) return null;
    var bl = blocks(), ex = (m.ex || '').slice(0, 40);
    if (bl[m.i] && (!ex || bt(bl[m.i]).indexOf(ex) === 0)) return bl[m.i];
    if (ex) for (var k = 0; k < bl.length; k++) if (bt(bl[k]).indexOf(ex) === 0) return bl[k];
    return bl[m.i] || null;
  }
  function flashAt(el) {
    window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - 84, behavior: 'instant' });
    el.classList.remove('bm-flash'); void el.offsetWidth; el.classList.add('bm-flash');
    setTimeout(function () { el.classList.remove('bm-flash'); }, 3200);
  }
  function paintMarks() {
    blocks().forEach(function (e) { e.classList.remove('has-bm'); });
    marks.forEach(function (m) { if (m.key === CUR_KEY) { var el = locate(m); if (el) el.classList.add('has-bm'); } });
  }
  function afterMarksChange() { render(); renderToc(); render(); if (PAGE === 'chapter') paintMarks(); else if (PAGE === 'home') fillHome(); else if (PAGE === 'book') fillBook(); }
  function addMark() {
    if (PAGE !== 'chapter') { toast('Ouvrez un chapitre pour poser un marque-page.'); return; }
    var t = topBlock();
    if (!t) { toast('Rien à marquer ici.'); return; }
    if (marks.some(function (m) { return m.key === CUR_KEY && m.i === t.i; })) { toast('Ce passage est déjà marqué.'); return; }
    var m = { id: 'm' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), key: CUR_KEY, i: t.i, ex: bt(t.el).slice(0, 120), t: Date.now() };
    marks.push(m); saveMarks(); afterMarksChange();
    toast('Marque-page ajouté.', 'Annuler', function () { removeMark(m.id); });
  }
  function removeMark(id) { marks = marks.filter(function (m) { return m.id !== id; }); saveMarks(); afterMarksChange(); }

  /* ---------- hors ligne et installation ---------- */
  var APP = !!window.Capacitor || /; wv\)/.test(navigator.userAgent);
  var off = { state: 'idle', done: 0, total: 0, n: 0 };
  var installEvt = null;
  var isStandalone = (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;
  var isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  addEventListener('beforeinstallprompt', function (e) { e.preventDefault(); installEvt = e; offUI(); });
  addEventListener('appinstalled', function () { installEvt = null; isStandalone = true; offUI(); });
  function offUI() {
    var txt = '', canSync = false;
    if (APP) txt = '✓ Version application : tous les chapitres sont intégrés, aucune connexion nécessaire.';
    else if (off.state === 'unsupported') txt = location.protocol === 'file:' ? 'Version ouverte depuis un fichier de l’appareil : la lecture ne demande pas Internet.' : 'Lecture hors ligne : ouvrez le site depuis son adresse web (https) pour l’activer.';
    else if (off.state === 'busy') txt = 'Enregistrement sur l’appareil : ' + off.done + ' / ' + off.total + ' pages. Restez connecté.';
    else if (off.state === 'ready') { txt = '✓ Disponible hors connexion (' + off.n + ' pages)'; canSync = true; }
    else { txt = 'Préparation de la lecture hors connexion…'; canSync = true; }
    $$('[data-off]').forEach(function (e) { e.textContent = txt; });
    $$('[data-sync]').forEach(function (b) { b.hidden = !canSync || APP; });
    $$('[data-install]').forEach(function (b) { b.hidden = !installEvt || isStandalone || APP; });
    $$('[data-ios]').forEach(function (e) { e.hidden = !(isIOS && !isStandalone && !APP); });
  }
  function swPost(msg) {
    if (!navigator.serviceWorker) return;
    navigator.serviceWorker.ready.then(function (reg) { if (reg.active) reg.active.postMessage(msg); });
  }
  function syncNow() { off.state = 'busy'; off.done = 0; off.total = flat.length; offUI(); swPost({ type: 'cache-all' }); }
  function startOffline() {
    if (APP) {
      offUI();
      if ('serviceWorker' in navigator) navigator.serviceWorker.getRegistrations().then(function (l) { l.forEach(function (r) { r.unregister(); }); }).catch(function () {});
      return;
    }
    if (!('serviceWorker' in navigator) || !/^https?:$/.test(location.protocol)) { off.state = 'unsupported'; offUI(); return; }
    var saved = store.get('fiqh_offline', null);
    if (saved) { off.state = 'ready'; off.n = saved.n || 0; }
    navigator.serviceWorker.addEventListener('message', function (e) {
      var d = e.data || {};
      if (d.type !== 'cache-progress') return;
      off.done = d.done; off.total = d.total;
      if (d.finished) { off.state = 'ready'; off.n = d.cached; store.set('fiqh_offline', { t: Date.now(), n: d.cached }); }
      else off.state = 'busy';
      offUI();
    });
    navigator.serviceWorker.register(ROOT + 'sw.js', { scope: ROOT }).then(function () {
      /* vérifie que les pages sont réellement en cache (le navigateur ou une mise à jour a pu le vider) */
      return window.caches ? caches.open('fiqh-pages').then(function (c) { return c.keys(); }).then(function (k) { return k.length; }).catch(function () { return 0; }) : 0;
    }).then(function (count) {
      var complete = count >= Math.max(flat.length, 1);
      if (!complete && saved) { saved = null; store.set('fiqh_offline', null); off.state = 'idle'; offUI(); }
      if (navigator.onLine !== false && (!complete || !saved || Date.now() - saved.t > 86400000)) syncNow();
    }).catch(function () { off.state = saved ? 'ready' : 'idle'; offUI(); });
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(function () {});
    offUI();
  }

  /* ---------- pages ---------- */
  var STAR = '<svg class="star" viewBox="0 0 100 100" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="2"><rect x="22" y="22" width="56" height="56"/><rect x="22" y="22" width="56" height="56" transform="rotate(45 50 50)"/><circle cx="50" cy="50" r="17"/><circle cx="50" cy="50" r="46"/></g></svg>';

  function chapterLinks(b) {
    return b.chapters.map(function (c) {
      var key = 'sub-' + c.id, num = b.id + '.' + c.id.split('-')[1], ok = isAvail(key);
      if (!ok) return '<div class="nx"><span class="no">' + num + '</span><span class="tt">' + esc(c.titleFr) + ' <em>(bientôt)</em></span></div>';
      var r = ratioOf(key);
      return '<a href="' + ROOT + 'kitab-' + b.id + '/sub-' + c.id + '.html"' + (read[key] ? ' class="lu"' : '') + '><span class="no">' + (read[key] ? '✓' : num) + '</span>' +
        '<span class="tt">' + esc(c.titleFr) + (r > 0.03 && !read[key] ? '<i class="bar2"><b style="width:' + Math.round(r * 100) + '%"></b></i>' : '') + '</span>' +
        '<span>' + (hasMark(key) ? '<span class="mk" title="Marqué">★ </span>' : '') + (c.titleAr ? '<span class="ar-s">' + esc(c.titleAr) + '</span>' : '') + '</span></a>';
    }).join('');
  }

  function renderHome() {
    document.title = 'Al-Moulakhkhas Al-Fiqhi - Cheykh Sâlih Al-Fawzân';
    $('#art').innerHTML =
      '<div class="cover">' + STAR +
        '<div class="t" lang="ar" dir="rtl">الْمُلَخَّصُ الْفِقْهِيُّ</div><div class="rule"></div>' +
        '<h1>Al-Moulakhkhas Al-Fiqhi</h1>' +
        '<p class="tl"><em>Résumé de jurisprudence islamique, traduit en français et organisé par livres et par chapitres</em></p>' +
        '<p class="auth">Cheykh Sâlih Al-Fawzân</p>' +
        '<ul class="stats"><li><b>' + BOOKS.length + '</b> livres</li><li><b>' + flat.length + '</b> chapitres</li><li>Hors ligne</li></ul>' +
        '<div class="actions"><a class="go" id="start" href="#"></a><a class="go alt" id="resume" hidden></a><button class="go alt" data-install hidden>Installer l’application</button></div>' +
        '<p id="ioshelp" data-ios hidden>Sur iPhone ou iPad : ouvrez cette page dans Safari, touchez Partager, puis « Sur l’écran d’accueil ».</p>' +
        '<p class="offstate" data-off></p>' +
      '</div>' +
      '<h2 class="sec" id="books-title">Les livres</h2><div class="lst bk" id="books"></div>';
    fillHome();
  }
  function fillHome() {
    var firstOk = flat.filter(function (f) { return isAvail(f.key); })[0];
    var s = $('#start'); if (!s) return;
    var lf = last && byKey(last.key);
    s.href = firstOk ? firstOk.url : bookUrl(BOOKS[0]); s.textContent = 'Commencer la lecture';
    $('#books').innerHTML = BOOKS.map(function (b) {
      var r = bookRead(b), p = b.chapters.length ? Math.round(r / b.chapters.length * 100) : 0;
      return '<a href="' + bookUrl(b) + '"' + (r === b.chapters.length && r ? ' class="lu"' : '') + '><span class="no">' + b.id + '</span>' +
        '<span class="tt">' + esc(b.titleFr) + '<small>' + plural(b.chapters.length, 'chapitre') + ' · ' + r + ' lu' + (r > 1 ? 's' : '') + '</small><i class="bar2"><b style="width:' + p + '%"></b></i></span>' +
        '<span class="ar-s">' + esc(b.titleAr || '') + '</span></a>';
    }).join('');
    render(); offUI();
  }

  function renderBook() {
    var b = BOOKS.filter(function (x) { return x.id === CUR_BOOK; })[0];
    if (!b) { $('#art').innerHTML = '<p>Livre introuvable.</p>'; return; }
    document.title = b.titleFr + ' — Al-Moulakhkhas Al-Fiqhi';
    $('#where').textContent = b.titleFr;
    $('#art').innerHTML =
      '<div class="num">Livre ' + b.id + ' sur ' + BOOKS.length + '</div>' +
      '<h1>' + esc(b.titleFr) + '</h1>' +
      '<div class="ar" lang="ar" style="text-align:center;border:0">' + esc(b.titleAr || '') + '</div>' +
      '<div class="prg" id="bprg"></div>' +
      '<div class="lst" id="chl"></div>' +
      '<div class="bar" id="bbar"></div>';
    fillBook();
  }
  function fillBook() {
    var b = BOOKS.filter(function (x) { return x.id === CUR_BOOK; })[0]; if (!b || !$('#chl')) return;
    var prev = BOOKS.filter(function (x) { return x.id === b.id - 1; })[0], next = BOOKS.filter(function (x) { return x.id === b.id + 1; })[0];
    var r = bookRead(b), p = b.chapters.length ? Math.round(r / b.chapters.length * 100) : 0;
    $('#bprg').innerHTML = '<i><b style="width:' + p + '%"></b></i><span>' + r + ' / ' + b.chapters.length + ' lus</span>';
    $('#chl').innerHTML = chapterLinks(b);
    $('#bbar').innerHTML = (prev ? '<a href="' + bookUrl(prev) + '">← Livre précédent</a>' : '<span></span>') +
      '<a href="' + ROOT + 'index.html" class="act" style="text-decoration:none">Tous les livres</a>' +
      (next ? '<a href="' + bookUrl(next) + '">Livre suivant →</a>' : '<span></span>');
    render();
  }

  function renderChapter() {
    var f = byKey(CUR_KEY);
    if (!f) { $('#art').innerHTML = '<p>Chapitre inconnu : vérifiez data-id et sommaire.js.</p>'; return; }
    document.title = f.ch.titleFr + ' — Al-Moulakhkhas Al-Fiqhi';
    $('#where').textContent = f.ch.titleFr;
    var tpl = document.getElementById('chapter-content');
    $('#art').innerHTML =
      '<a class="num" href="' + bookUrl(f.book) + '">Livre ' + f.book.id + ' · ' + esc(f.book.titleFr) + '</a>' +
      '<h1>' + esc(f.ch.titleFr) + '</h1>' +
      (f.ch.titleAr ? '<div class="ar" lang="ar" style="text-align:center;border:0">' + esc(f.ch.titleAr) + '</div>' : '') +
      '<div id="prose">' + (tpl ? tpl.innerHTML : '') + '</div>' +
      '<div id="fin"><button class="go" id="read-btn2"></button></div>' +
      '<div class="bar" id="cbar"></div>';
    enhance($('#prose')); paintMarks();
    $('#read-btn2').onclick = function () { setRead(!read[CUR_KEY]); };
    var i = flat.indexOf(f), p = null, n = null, k;
    for (k = i - 1; k >= 0; k--) if (isAvail(flat[k].key)) { p = flat[k]; break; }
    for (k = i + 1; k < flat.length; k++) if (isAvail(flat[k].key)) { n = flat[k]; break; }
    window.__prev = p ? p.url : null; window.__next = n ? n.url : null;
    $('#cbar').innerHTML = (p ? '<a href="' + p.url + '">← Précédent</a>' : '<span></span>') +
      '<button class="act" data-add>Poser un marque-page</button>' +
      (n ? '<a href="' + n.url + '">Suivant →</a>' : '<a href="' + bookUrl(f.book) + '">Fin du livre →</a>');
    trackReading(CUR_KEY);
  }

  /* mise en forme du contenu : puces, tableaux défilants */
  function enhance(r) {
    $$('p', r).forEach(function (p) {
      var n = p.firstChild;
      if (n && n.nodeType === 3 && /^\s*⁕\s/.test(n.nodeValue)) {
        n.nodeValue = n.nodeValue.replace(/^\s*⁕\s+/, '');
        var s = document.createElement('span'); s.className = 'bul'; s.textContent = '⁕';
        p.insertBefore(s, p.firstChild); p.classList.add('has-bul');
      }
    });
    $$('table', r).forEach(function (t) {
      if (t.parentNode.classList.contains('tbl-wrap')) return;
      var w = document.createElement('div'); w.className = 'tbl-wrap';
      t.parentNode.insertBefore(w, t); w.appendChild(t);
    });
  }

  /* barre de progression, position de lecture mémorisée */
  var manualOff = false;
  function trackReading(key) {
    var ticking = false, saveT, bar = $('#prog');
    function ratio() { var h = root.scrollHeight - window.innerHeight; return h > 0 ? Math.min(1, Math.max(0, window.scrollY / h)) : 0; }
    function upd() {
      ticking = false;
      var r = ratio(); if (bar) bar.style.width = (r * 100) + '%';
      clearTimeout(saveT);
      saveT = setTimeout(function () {
        if (manualOff && r < 0.02) manualOff = false;
        if (manualOff) return;
        if (r > 0.01) pos[key] = Math.round(r * 1000) / 1000; else delete pos[key];
        store.set('fiqh_pos', pos); render();
      }, 400);
    }
    last = { key: key, t: Date.now() }; store.set('fiqh_last', last);
    var p = pos[key];
    var restore = function () {
      var bmId = new URLSearchParams(location.search).get('bm'), bmk = bmId && marks.filter(function (m) { return m.id === bmId; })[0], bel = bmk && locate(bmk);
      if (bel) {
        flashAt(bel); toast('Passage marqué retrouvé.');
      } else if (p > 0.02 && !location.hash) {
        var h = root.scrollHeight - window.innerHeight;
        window.scrollTo({ top: p * h, behavior: 'instant' });
        toast('Reprise là où vous en étiez (' + Math.round(p * 100) + ' %).', 'Revenir au début', function () { window.scrollTo({ top: 0, behavior: 'smooth' }); });
      }
      addEventListener('scroll', function () { if (!ticking) { ticking = true; requestAnimationFrame(upd); } }, { passive: true });
      upd();
    };
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { setTimeout(restore, 30); }); else restore();
  }

  /* ---------- événements ---------- */
  function bind() {
    $('#theme').onclick = function () { setTheme(root.dataset.theme === 'dark' ? 'light' : 'dark'); };
    $$('[data-theme-set]').forEach(function (b) { b.onclick = function () { setTheme(b.dataset.themeSet); }; });
    if (mq.addEventListener) mq.addEventListener('change', applyTheme);
    $('#f-dec').onclick = function () { setFont(-1); };
    $('#f-inc').onclick = function () { setFont(1); };
    $$('[data-tab]').forEach(function (b) { b.onclick = function () { tab(b.dataset.tab); }; });
    $$('[data-open]').forEach(function (b) { b.onclick = function () { tab(b.dataset.open); drawer(true); }; });
    $('#menu').onclick = function () { tab(ui.tab || 'toc'); drawer(true); };
    veil.onclick = function () { drawer(false); };
    $('#search').oninput = filterToc;
    $('#toggle-read').onclick = function () { setRead(!read[CUR_KEY]); };
    $('#pop').querySelector('button').onclick = hideNote;
    document.addEventListener('click', function (e) {
      var t = e.target.closest('[data-reset],[data-reset-yes],[data-reset-no],[data-add],[data-sync],[data-install],a.footnote-ref');
      if (!t) { if (!e.target.closest('#pop')) hideNote(); return; }
      if (t.matches('a.footnote-ref')) { if (showNote(t)) e.preventDefault(); return; }
      if (t.hasAttribute('data-reset')) { pending = t.getAttribute('data-reset'); renderReset(); }
      else if (t.hasAttribute('data-reset-no')) { pending = null; renderReset(); }
      else if (t.hasAttribute('data-reset-yes')) doReset(t.getAttribute('data-reset-yes'));
      else if (t.hasAttribute('data-add')) { addMark(); }
      else if (t.hasAttribute('data-sync')) syncNow();
      else if (t.hasAttribute('data-install')) { if (installEvt) { installEvt.prompt(); installEvt.userChoice.then(function () { installEvt = null; offUI(); }); } }
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') { hideNote(); drawer(false); return; }
      if (PAGE !== 'chapter' || e.altKey || e.ctrlKey || e.metaKey || /^(INPUT|TEXTAREA|SELECT)$/.test((e.target.tagName || ''))) return;
      if (e.key === 'b' || e.key === 'B') { addMark(); return; }
      if (e.key === 'ArrowLeft' && window.__prev) location.href = window.__prev;
      if (e.key === 'ArrowRight' && window.__next) location.href = window.__next;
    });
    addEventListener('pageshow', function (e) { if (e.persisted) location.reload(); });
  }

  /* ---------- démarrage ---------- */
  shell();
  applyTheme();
  bind();
  tab(ui.tab || 'toc');
  renderToc();
  if (PAGE === 'home') renderHome();
  else if (PAGE === 'book') renderBook();
  else if (PAGE === 'chapter') renderChapter();
  render();
  var cur = $('#toc a.on'); if (cur) $('#p-toc').scrollTop = Math.max(0, cur.offsetTop - 220);
  startOffline();

  loadAvailability().then(function (m) {
    AVAIL = m;
    if (m) { renderToc(); if (PAGE === 'home') fillHome(); else if (PAGE === 'book') fillBook(); render(); var c = $('#toc a.on'); if (c) $('#p-toc').scrollTop = Math.max(0, c.offsetTop - 220); }
  });
})();
