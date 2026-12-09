(function () {
  'use strict';
  var MAX = 2000, MASK = '***', CHILD_LIMIT = 200, STR_LIMIT = 300;
  // Memory budget, as in src/server/event-store.mjs (MAX_BUFFER_BYTES and sizeOf).
  var MAX_BYTES = 300 * 1024 * 1024;
  function evBytes(e) {
    var n = 0, len = function (v) { return typeof v === 'string' ? v.length : 0; };
    n += len(e.resBody) + len(e.reqBody) + len(e.data) + len(e.url) + len(e.label) + len(e.error);
    var hd = e.reqHeaders || {};
    for (var k in hd) n += k.length + len(hd[k]);
    return n;
  }
  var S = { events: [], bySeq: new Map(), mode: null, selected: null, scrollTo: null, status: 'all', methods: new Set(), collapsed: new Set(), capture: new Set() };
  var D = { shown: undefined, tab: 'res' };
  var SEQ = new Map(); // event seq -> { n, g, offset, parallelWith } for the current render
  var POLL = new Map(); // api seq -> { every, late, tick } when Polling is on
  var $ = function (id) { return document.getElementById(id); };
  var q = $('q');
  // Set the search box and remember it for the next visit of this page.
  function setQ(v, byClaude) { q.value = v; S.qChanged = true; S.qByClaude = !!byClaude; save('q', v); }

  // ---- DOM helpers (event data only ever goes through textContent) --------
  var SVGNS = 'http://www.w3.org/2000/svg';
  var ICONS = {
    activity: 'M22 12h-4l-3 9L9 3l-3 9H2',
    hexpulse: 'M12 2l8.66 5v10L12 22l-8.66-5V7zM6.5 12h2.5l1.5-3 2.5 6 1.5-3h3',
    half: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 3v18M12 7h5M12 11h6.5M12 15h6M12 19h3',
    search: 'M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM21 21l-4.35-4.35',
    trash: 'M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v6M14 11v6',
    chev: 'M6 9l6 6 6-6',
    phone: 'M8 2h8a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2zM11 18h2',
    sparkle: 'M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9zM19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8z',
    x: 'M18 6L6 18M6 6l12 12',
    lock: 'M5 11h14v10H5zM8 11V7a4 4 0 0 1 8 0v4',
    expand: 'M7 15l5 5 5-5M7 9l5-5 5 5',
    collapse: 'M7 20l5-5 5 5M7 4l5 5 5-5',
    alert: 'M12 9v4M12 17h.01M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z',
    clock: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 6v6l4 2',
    pointer: 'M4 4l7 17 2.5-7.5L21 11z',
    box: 'M21 16V8l-9-5-9 5v8l9 5 9-5zM3.3 7L12 12l8.7-5M12 22V12',
    info: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 16v-4M12 8h.01',
    copy: 'M9 9h11v11H9zM5 15H4V4h11v1',
    chart: 'M3 3v18h18M7 15l4-4 3 3 5-6',
    maximize: 'M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7',
    minimize: 'M4 14h6v6M20 10h-6V4M14 10l7-7M3 21l7-7',
    sliders: 'M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0M14 4v4M8 10v4M16 16v4',
    card: 'M2 5h20v14H2zM2 10h20',
    globe: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM2 12h20M12 2a15 15 0 0 1 0 20M12 2a15 15 0 0 0 0 20',
    terminal: 'M4 17l6-5-6-5M12 19h8',
    bell: 'M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.73 21a2 2 0 0 1-3.46 0',
    bolt: 'M13 2L3 14h9l-1 8 10-12h-9l1-8z',
    link: 'M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71'
  };
  function icon(name, size) {
    var s = document.createElementNS(SVGNS, 'svg');
    var z = String(size || 16);
    s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('width', z); s.setAttribute('height', z);
    s.setAttribute('fill', 'none'); s.setAttribute('stroke', 'currentColor'); s.setAttribute('stroke-width', '2');
    s.setAttribute('stroke-linecap', 'round'); s.setAttribute('stroke-linejoin', 'round'); s.setAttribute('aria-hidden', 'true');
    s.setAttribute('class', 'ic');
    var p = document.createElementNS(SVGNS, 'path'); p.setAttribute('d', ICONS[name] || ''); s.appendChild(p);
    return s;
  }
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = String(text);
    return e;
  }
  function h(tag, cls, kids) {
    var e = el(tag, cls);
    (kids || []).forEach(function (k) { if (k != null) e.appendChild(typeof k === 'string' ? document.createTextNode(k) : k); });
    return e;
  }
  function btn(cls, kids, onClick) { var b = h('button', cls, kids); b.type = 'button'; if (onClick) b.addEventListener('click', onClick); return b; }
  function closeBtn() { var b = btn('btn icon', [icon('x', 15)], function () { S.selected = null; schedule(); }); b.setAttribute('aria-label', 'Close details'); b.title = 'Close details'; return b; }
  document.querySelectorAll('[data-icon]').forEach(function (n) { n.appendChild(icon(n.getAttribute('data-icon'), Number(n.getAttribute('data-size')) || 16)); });

  // ---- per-viewer preferences (theme, split width, last search text; never event data) -
  function load(k, d) { try { var v = localStorage.getItem('devscope.' + k); return v == null ? d : v; } catch (e) { return d; } }
  function save(k, v) { try { localStorage.setItem('devscope.' + k, String(v)); } catch (e) {} }
  var theme = load('theme', 'system');
  q.value = load('q', '');
  function applyTheme() {
    if (theme === 'system') document.documentElement.removeAttribute('data-theme');
    else document.documentElement.setAttribute('data-theme', theme);
    var b = $('theme');
    b.replaceChildren(icon('half', 16));
    b.title = 'Theme: ' + (theme === 'system' ? 'follows your system' : theme) + ' (click to change)';
  }
  $('theme').addEventListener('click', function () {
    theme = theme === 'system' ? 'light' : theme === 'light' ? 'dark' : 'system';
    save('theme', theme); applyTheme();
  });
  applyTheme();

  var list = $('list'), drag = $('drag'), main = $('main'), dragging = false;
  var split = Number(load('split', 56)) || 56;
  function applySplit() { list.style.flexBasis = split + '%'; }
  applySplit();
  drag.addEventListener('pointerdown', function (e) { dragging = true; drag.classList.add('on'); drag.setPointerCapture(e.pointerId); e.preventDefault(); });
  drag.addEventListener('pointermove', function (e) {
    if (!dragging) return;
    var r = main.getBoundingClientRect();
    split = Math.min(75, Math.max(28, (e.clientX - r.left) / r.width * 100)); applySplit();
  });
  drag.addEventListener('pointerup', function () { if (!dragging) return; dragging = false; drag.classList.remove('on'); save('split', split.toFixed(1)); });
  drag.addEventListener('dblclick', function () { split = 56; applySplit(); save('split', split); });

  // ---- formatting -----------------------------------------------------------
  var REASONS = { 200: 'OK', 201: 'Created', 202: 'Accepted', 204: 'No Content', 301: 'Moved', 302: 'Found', 304: 'Not Modified',
    400: 'Bad Request', 401: 'Unauthorized', 403: 'Forbidden', 404: 'Not Found', 405: 'Not Allowed', 408: 'Timeout', 409: 'Conflict',
    410: 'Gone', 413: 'Too Large', 415: 'Unsupported', 422: 'Unprocessable', 429: 'Too Many Requests', 500: 'Server Error',
    502: 'Bad Gateway', 503: 'Unavailable', 504: 'Gateway Timeout' };
  function pad(n, w) { return String(n).padStart(w || 2, '0'); }
  function fmtClock(ts) { var d = new Date(ts); return pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds()); }
  function fmtTime(ts) { var d = new Date(ts); return pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds()) + '.' + pad(d.getMilliseconds(), 3); }
  function fmtGap(ms) {
    var s = Math.max(0, Math.round(ms / 1000));
    if (s < 60) return (s || '<1') + 's gap';
    var m = Math.floor(s / 60);
    if (m < 60) return m + 'm ' + (s % 60) + 's gap';
    return Math.floor(m / 60) + 'h ' + (m % 60) + 'm gap';
  }
  function fmtMs(ms) { ms = ms || 0; return ms < 1000 ? Math.round(ms) + ' ms' : (ms / 1000).toFixed(ms < 10000 ? 2 : 1) + ' s'; }
  function fmtSize(n) { return n < 1024 ? n + ' B' : n < 1048576 ? (n / 1024).toFixed(1) + ' KB' : (n / 1048576).toFixed(2) + ' MB'; }
  function latClass(ms) { return ms < 300 ? 'lat-ok' : ms < 1000 ? 'lat-warn' : 'lat-bad'; }
  function isFail(c) { return c.status === 0 || c.status >= 400; }
  function statusText(c) { return c.status === 0 ? 'ERR' : String(c.status); }
  function reason(c) { return c.status === 0 ? 'Network error' : (REASONS[c.status] || ''); }
  function methodPill(m, extra) {
    var k = String(m || '').toLowerCase();
    return el('span', 'pill m-' + (['get', 'post', 'put', 'patch', 'delete'].indexOf(k) >= 0 ? k : 'other') + (extra ? ' ' + extra : ''), m);
  }
  function splitUrl(url) {
    var m = /^([a-z][a-z0-9+.-]*:\/\/[^/?#]*)?([^?#]*)(.*)$/i.exec(url || '') || [];
    return { host: m[1] || '', path: m[2] || '/', qs: m[3] || '' };
  }

  // ---- render scheduling ----------------------------------------------------
  var timer = null;
  function schedule() { if (timer) return; timer = setTimeout(function () { timer = null; render(); }, 50); }

  // ---- live updates -----------------------------------------------------------
  var es = new EventSource('/events');
  es.onopen = function () { $('conn').className = 'conn live'; $('connText').textContent = 'Live'; };
  es.onerror = function () { $('conn').className = 'conn'; $('connText').textContent = 'Reconnecting…'; };
  es.onmessage = function (m) {
    var ev;
    try { ev = JSON.parse(m.data); } catch (e) { return; }
    if (ev.type === 'reset') {
      S.events = []; S.bySeq.clear(); S.logs = 0; S.bytes = 0;
      // A restarted server numbers events from 1 again: old seqs would point at new events.
      var restarted = ev.reason === 'replay' && ev.boot && S.boot && ev.boot !== S.boot;
      if (ev.boot) S.boot = ev.boot;
      if (ev.reason === 'clear' || restarted) { S.mode = null; S.selected = null; S.collapsed.clear(); }
      schedule(); return;
    }
    if (ev.type === 'cmd') { handleCmd(ev); return; }
    if (ev.type === 'capture') { S.capture = new Set(ev.on || []); syncCaps(); schedule(); return; }
    if (ev.type !== 'screen' && ev.type !== 'api' && ev.type !== 'ev') return;
    S.events.push(ev); S.bySeq.set(ev.seq, ev);
    if (ev.kind === 'console') S.logs = (S.logs || 0) + 1;
    S.bytes = (S.bytes || 0) + evBytes(ev);
    // same limits as the server (count and memory), so both keep the same events
    while (S.events.length > MAX || (S.bytes > MAX_BYTES && S.events.length > 1)) {
      var i = S.logs > MAX / 2 ? S.events.findIndex(function (x) { return x.kind === 'console'; }) : 0;
      var gone = S.events.splice(i < 0 ? 0 : i, 1)[0];
      if (gone.kind === 'console') S.logs--;
      S.bytes -= evBytes(gone);
      S.bySeq.delete(gone.seq);
    }
    schedule();
  };

  function toast(text, plain) {
    var t = h('div', 'toast', [plain ? h('span', 'who', [icon('copy', 14)]) : h('span', 'who', [icon('sparkle', 14), 'Claude']), el('span', '', text)]);
    $('toasts').appendChild(t);
    while ($('toasts').children.length > 3) $('toasts').firstChild.remove(); // newest three only
    setTimeout(function () { t.classList.add('out'); setTimeout(function () { t.remove(); }, 300); }, 3500);
  }
  function resetFilters() { S.status = 'all'; S.methods.clear(); syncChips(); }
  function handleCmd(c) {
    if (c.action === 'screen') {
      resetFilters(); setQ(''); S.mode = { kind: 'screen', seq: c.seq }; S.collapsed.delete(c.seq);
      var s = S.bySeq.get(c.seq);
      toast('Showing the latest visit of “' + (s ? s.name : 'screen') + '”');
    } else if (c.action === 'failures') {
      resetFilters(); setQ(''); S.mode = { kind: 'failures' };
      toast('Showing failed requests only');
    } else if (c.action === 'call') {
      resetFilters(); setQ(''); S.mode = null; S.collapsed.clear(); S.selected = c.seq; S.scrollTo = c.seq;
      toast('Opened the latest matching request');
    } else if (c.action === 'filter') {
      S.mode = null; setQ(String(c.text || ''), true);
      toast('Filter set to “' + q.value + '”');
    }
    schedule();
  }

  // ---- controls -----------------------------------------------------------------
  function syncChips() {
    document.querySelectorAll('[data-status]').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-status') === S.status); });
    document.querySelectorAll('[data-method]').forEach(function (b) { b.classList.toggle('on', S.methods.has(b.getAttribute('data-method'))); });
  }
  document.querySelectorAll('[data-status]').forEach(function (b) {
    b.addEventListener('click', function () { S.status = b.getAttribute('data-status'); S.mode = null; syncChips(); schedule(); });
  });
  document.querySelectorAll('[data-method]').forEach(function (b) {
    b.addEventListener('click', function () {
      var m = b.getAttribute('data-method');
      if (S.methods.has(m)) S.methods.delete(m); else S.methods.add(m);
      S.mode = null; syncChips(); schedule();
    });
  });
  // Capture switches: shared by every open tab and the app (kept in viewer memory only).
  function syncCaps() {
    document.querySelectorAll('[data-cap]').forEach(function (b) { b.setAttribute('aria-pressed', String(S.capture.has(b.getAttribute('data-cap')))); });
    var n = S.capture.size;
    $('capCount').textContent = String(n);
    $('capBtn').setAttribute('data-on', String(n));
    $('capBtn').title = n ? n + ' of 8 switched on' : 'Only API calls are captured';
  }
  function capOpen(open) {
    $('capPanel').hidden = !open;
    $('capBtn').setAttribute('aria-expanded', String(open));
  }
  $('capBtn').addEventListener('click', function (e) { e.stopPropagation(); capOpen($('capPanel').hidden); });
  document.addEventListener('click', function (e) { if (!$('capPanel').hidden && !e.target.closest('.capwrap')) capOpen(false); });
  // the whole row toggles, not just the switch
  document.querySelectorAll('.capitem').forEach(function (it) {
    it.addEventListener('click', function (e) { if (!e.target.closest('.cap')) it.querySelector('.cap').click(); });
  });
  document.querySelectorAll('[data-cap]').forEach(function (b) {
    b.addEventListener('click', function () {
      var k = b.getAttribute('data-cap');
      if (S.capture.has(k)) S.capture.delete(k); else S.capture.add(k);
      syncCaps(); schedule();
      fetch('/capture', { method: 'POST', headers: { 'x-viewer': '1', 'content-type': 'application/json' }, body: JSON.stringify({ on: Array.from(S.capture) }) }).catch(function () {});
    });
  });
  // Recent searches (this browser only): kept once you stop typing for a moment,
  // press Enter or leave the box. "ord" then "orders" keeps only "orders".
  var RECENT_MAX = 8, recentTimer = null, recentCur = -1;
  function recentList() { try { var a = JSON.parse(load('recent', '[]')); return Array.isArray(a) ? a.filter(function (x) { return typeof x === 'string' && x; }) : []; } catch (e) { return []; } }
  function remember(v, picked) {
    v = String(v || '').trim();
    if (!v) return;
    var a = recentList(), top = a[0];
    if (!picked && top && (v.indexOf(top) === 0 || top.indexOf(v) === 0)) a.shift(); // still typing the same search
    a = a.filter(function (x) { return x !== v; });
    a.unshift(v);
    save('recent', JSON.stringify(a.slice(0, RECENT_MAX)));
  }
  function showRecent(on) {
    var box = $('qRecent'), a = on && !q.value.trim() ? recentList() : [];
    recentCur = -1;
    if (!a.length) { box.classList.remove('on'); box.replaceChildren(); return; }
    var clr = btn('', ['Clear'], function (e) { e.preventDefault(); save('recent', '[]'); showRecent(false); });
    var kids = [h('div', 'qrh', [el('span', '', 'Recent searches'), clr])];
    a.forEach(function (v) {
      var b = btn('qri', [icon('clock', 12), el('span', '', v)], function (e) { e.preventDefault(); pickRecent(v); });
      b.setAttribute('role', 'option'); b.tabIndex = -1;
      b.addEventListener('mousedown', function (e) { e.preventDefault(); }); // keep focus in the box
      kids.push(b);
    });
    clr.addEventListener('mousedown', function (e) { e.preventDefault(); });
    box.replaceChildren.apply(box, kids);
    box.classList.add('on');
  }
  function pickRecent(v) { setQ(v); S.mode = null; remember(v, true); showRecent(false); schedule(); }
  function moveRecent(d) {
    var items = $('qRecent').querySelectorAll('.qri');
    if (!items.length) return false;
    if (recentCur >= 0) items[recentCur].classList.remove('cur');
    recentCur = (recentCur + d + items.length) % items.length;
    items[recentCur].classList.add('cur');
    return true;
  }
  var qTimer = null;
  q.addEventListener('input', function () {
    S.mode = null; S.qChanged = true; S.qByClaude = false; save('q', q.value);
    clearTimeout(qTimer); qTimer = setTimeout(schedule, 120);
    clearTimeout(recentTimer); recentTimer = setTimeout(function () { remember(q.value); }, 1500);
    showRecent(true);
  });
  q.addEventListener('focus', function () { showRecent(true); });
  q.addEventListener('blur', function () { showRecent(false); clearTimeout(recentTimer); remember(q.value); });
  q.addEventListener('keydown', function (e) {
    var open = $('qRecent').classList.contains('on');
    if (open && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) { e.preventDefault(); moveRecent(e.key === 'ArrowDown' ? 1 : -1); return; }
    if (e.key !== 'Enter') return;
    e.preventDefault();
    if (open && recentCur >= 0) { pickRecent($('qRecent').querySelectorAll('.qri')[recentCur].textContent); return; }
    clearTimeout(qTimer); remember(q.value); render();
    var first = list.querySelector('.row');
    if (!first) return;
    S.selected = Number(first.dataset.seq); S.scrollTo = S.selected;
    q.blur(); // so ↑ ↓ move through the results straight away
    schedule();
  });
  // Click a status, method or screen to add it to the search (click again to take it out).
  function toggleTerm(t) {
    var cur = q.value.trim(), parts = cur.match(/(?:[a-z]+:)?"[^"]*"?|\S+/gi) || [], i = parts.map(function (x) { return x.toLowerCase(); }).indexOf(t.toLowerCase());
    if (i >= 0) parts.splice(i, 1); else parts.push(t);
    setQ(parts.join(' ')); remember(q.value); S.mode = null; schedule();
  }
  // The query language has no escape for ": a name with quotes is matched without them.
  function quoteTerm(v) { v = String(v).replace(/"/g, ' ').trim(); return /\s/.test(v) ? '"' + v + '"' : v; }
  $('showAll').addEventListener('click', function () { if (!S.mode) { setQ(''); resetFilters(); } S.mode = null; schedule(); });
  function confirmClear() {
    if (document.querySelector('.overlay')) return;
    var opener = document.activeElement;
    var keep = btn('btn primary', ['Keep them']);
    var go = btn('btn fill-danger', [icon('trash', 14), 'Clear viewer']);
    var ul = el('ul');
    ['Removes every request and screen visit from this viewer, in every open tab.',
     'Nothing is saved anywhere, so they cannot be brought back.',
     'Your app keeps running. New calls show up as they happen.']
      .forEach(function (t) { ul.appendChild(el('li', '', t)); });
    var t = el('h2', '', 'Clear the viewer?'); t.id = 'dlgTitle';
    var d = h('div', 'dialog', [h('div', 'dic', [icon('alert', 20)]), t, ul, h('div', 'acts', [keep, go])]);
    d.setAttribute('role', 'alertdialog'); d.setAttribute('aria-modal', 'true'); d.setAttribute('aria-labelledby', 'dlgTitle');
    var o = h('div', 'overlay', [d]);
    function close() { o.remove(); if (opener && opener.focus) opener.focus(); }
    keep.addEventListener('click', close);
    go.addEventListener('click', function () {
      close();
      fetch('/clear', { method: 'POST', headers: { 'x-viewer': '1' } }).catch(function () {});
    });
    o.addEventListener('mousedown', function (e) { if (e.target === o) close(); });
    o.addEventListener('keydown', function (e) {
      e.stopPropagation();
      if (e.key === 'Escape') { e.preventDefault(); close(); }
      else if (e.key === 'Tab') { e.preventDefault(); (document.activeElement === keep ? go : keep).focus(); }
    });
    document.body.appendChild(o);
    keep.focus(); // the safe choice first
  }
  $('clear').addEventListener('click', confirmClear);

  document.addEventListener('keydown', function (e) {
    var tag = e.target && e.target.tagName;
    var typing = tag === 'INPUT' || tag === 'TEXTAREA';
    var mod = e.metaKey || e.ctrlKey;
    if (mod && !e.altKey && (e.key === 'k' || e.key === 'K' || (e.shiftKey && (e.key === 'p' || e.key === 'P')))) { e.preventDefault(); openPalette(); return; }
    if (PAL) { if (e.key === 'Escape') { e.preventDefault(); closePalette(); } return; }
    if (XP) { if (e.key === 'Escape') { e.preventDefault(); closeExplorer(); } else XP.onKey(e); return; } // the explorer owns the keyboard
    if (e.key === '/' && !typing) { e.preventDefault(); q.focus(); q.select(); return; }
    if ((e.key === 'f' || e.key === 'F') && !typing && !e.metaKey && !e.ctrlKey && !e.altKey) {
      var fb = Array.prototype.find.call(document.querySelectorAll('#detail .jbar .btn'), function (b) { return b.textContent.indexOf('Full screen') !== -1; });
      if (fb) { e.preventDefault(); fb.click(); }
      return;
    }
    if (e.key === 'Escape' && !$('capPanel').hidden) { capOpen(false); $('capBtn').focus(); return; }
    if (e.key === 'Escape') {
      if (e.target === q) { if (q.value) { setQ(''); S.mode = null; schedule(); } else q.blur(); return; }
      if (typing) return;
      if (S.selected != null) S.selected = null; else { S.mode = null; resetFilters(); }
      schedule(); return;
    }
    if (!typing && (e.key === 'c' || e.key === 'C') && !e.metaKey && !e.ctrlKey && !e.altKey && S.selected != null) {
      if (window.getSelection && String(window.getSelection())) return; // let normal text copy work
      e.preventDefault(); copyItem(S.bySeq.get(S.selected)); return;
    }
    if (typing || (e.key !== 'ArrowDown' && e.key !== 'ArrowUp')) return;
    var rows = Array.prototype.slice.call(list.querySelectorAll('.row'));
    if (!rows.length) return;
    var i = rows.findIndex(function (r) { return Number(r.dataset.seq) === S.selected; });
    i = e.key === 'ArrowDown' ? Math.min(rows.length - 1, i + 1) : Math.max(0, i < 0 ? 0 : i - 1);
    S.selected = Number(rows[i].dataset.seq); S.scrollTo = S.selected;
    e.preventDefault(); schedule();
  });

  // ---- grouping + filtering -----------------------------------------------------
  function buildVisits() {
    var screens = [], calls = [], extras = [];
    S.events.forEach(function (e) {
      if (e.type === 'screen') screens.push(e);
      else if (e.type === 'api') calls.push(e);
      else if (e.type === 'ev' && evShown(e)) extras.push(e);
    });
    var byTs = function (a, b) { return a.ts - b.ts || a.seq - b.seq; };
    // Calls: exact start order from the device (order), not arrival order. Responses
    // arrive in completion order, so a slow first call still shows as #1.
    var byStart = function (a, b) { return (a.order && b.order ? a.order - b.order : 0) || a.ts - b.ts || a.seq - b.seq; };
    screens.sort(byTs); calls.sort(byStart);
    var visits = screens.map(function (s) { return { screen: s, calls: [], extras: [] }; });
    var pre = { screen: null, calls: [], extras: [] };
    var visitAt = function (ts) {
      // latest screen visit whose ts <= ts
      var lo = 0, hi = screens.length - 1, idx = -1;
      while (lo <= hi) { var mid = (lo + hi) >> 1; if (screens[mid].ts <= ts) { idx = mid; lo = mid + 1; } else hi = mid - 1; }
      return idx < 0 ? pre : visits[idx];
    };
    calls.forEach(function (c) { visitAt(c.ts).calls.push(c); });
    extras.sort(byTs).forEach(function (e) { visitAt(e.ts).extras.push(e); });
    visits.reverse(); // newest visit first
    if (pre.calls.length || pre.extras.length) visits.push(pre);
    return visits;
  }
  // ---- push / realtime / deep links ------------------------------------------------------
  var KINDS = {
    push: { tag: 'PUSH', cat: 'push', icon: 'bell', name: 'Push notification' },
    socket: { tag: 'WS', cat: 'realtime', icon: 'bolt', name: 'WebSocket' },
    sse: { tag: 'SSE', cat: 'realtime', icon: 'bolt', name: 'Server-sent events' },
    firestore: { tag: 'DB', cat: 'realtime', icon: 'bolt', name: 'Realtime listener' },
    link: { tag: 'LINK', cat: 'links', icon: 'link', name: 'Link' },
    analytics: { tag: 'EVT', cat: 'analytics', icon: 'chart', name: 'Analytics' },
    payment: { tag: 'PAY', cat: 'payments', icon: 'card', name: 'Payment' },
    webview: { tag: 'WEB', cat: 'webview', icon: 'globe', name: 'WebView message' },
    console: { tag: 'LOG', cat: 'console', icon: 'terminal', name: 'Console' }
  };
  function evTag(e) {
    if (e.kind !== 'console') return kindOf(e).tag;
    return e.error ? 'ERR' : e.action === 'warn' ? 'WARN' : 'LOG';
  }
  function kindOf(e) { return KINDS[e.kind] || { tag: String(e.kind || '?').toUpperCase(), cat: '', icon: 'info', name: 'Event' }; }
  function evShown(e) { return S.capture.has(kindOf(e).cat); }
  function evFail(e) { return !!e.error; }
  function fmtEvery(ms) {
    var s = Math.max(1, Math.round(ms / 1000));
    return s < 60 ? s + 's' : Math.floor(s / 60) + 'm' + (s % 60 ? ' ' + (s % 60) + 's' : '');
  }
  // Calls to the same endpoint that repeat at a steady interval (at least 3 times,
  // at least 1 s apart) are polls. A tick that came more than 1.5x the interval after
  // the previous one is late.
  function findPolls(v) {
    var byKey = {};
    v.calls.forEach(function (c) { var u = splitUrl(c.url); var k = c.method + ' ' + u.host + u.path; (byKey[k] = byKey[k] || []).push(c); });
    Object.keys(byKey).forEach(function (k) {
      var cs = byKey[k];
      if (cs.length < 3) return;
      var iv = [];
      for (var i = 1; i < cs.length; i++) iv.push(cs[i].ts - cs[i - 1].ts);
      var sorted = iv.slice().sort(function (a, b) { return a - b; });
      var med = sorted[Math.floor((sorted.length - 1) / 2)];
      if (med < 1000) return;
      var regular = iv.filter(function (x) { return x >= med * 0.65 && x <= med * 1.35; }).length;
      if (regular / iv.length < 0.6) return;
      cs.forEach(function (c, j) { POLL.set(c.seq, { every: med, late: j > 0 && iv[j - 1] > med * 1.5 ? iv[j - 1] : 0, tick: j + 1 }); });
    });
  }

  // ---- search -------------------------------------------------------------------
  // Every word must match (AND); "a phrase" matches as one. A prefix limits a word to one
  // part of the call: url: method: status: screen: header: body: req: res:. Bare
  // 2xx/3xx/4xx/5xx and failed/error also work like the status chips. Plain words look in
  // the URL (raw and decoded), method, status, headers and both bodies, not the screen name:
  // use screen:Name, or type the full screen name, to show a whole screen visit.
  var QFIELDS = { url: ['url'], method: ['method'], status: ['status'], screen: ['screen'], header: ['header'], headers: ['header'],
    body: ['req', 'res'], req: ['req'], res: ['res'], response: ['res'], request: ['req'] };
  var QBARE = ['url', 'method', 'status', 'header', 'req', 'res'];
  var QWHERE = { header: 'in headers', req: 'in request body', res: 'in response', screen: 'in screen' };
  var BODY_SCAN = 512 * 1024; // bodies are searched up to this many characters each
  function parseQuery(raw) {
    var terms = [], re = /(?:([a-z]+):)?(?:"([^"]*)"?|(\S+))/gi, m;
    while ((m = re.exec(raw))) {
      var f = (m[1] || '').toLowerCase(), v = (m[2] != null ? m[2] : m[3] || '').toLowerCase().trim();
      if (f && !QFIELDS[f]) { v = f + ':' + v; f = ''; } // "https://…" pasted in is just text
      if (v) terms.push({ f: f, v: v });
    }
    return terms;
  }
  function statusClass(v, c) {
    var s = c.status;
    if (/^[1-5]xx$/.test(v)) return s >= Number(v[0]) * 100 && s < Number(v[0]) * 100 + 100;
    if (/^\d{3}$/.test(v)) return s === Number(v);
    if (v === 'err' || v === 'network') return s === 0; // "ERR" is how a network error shows
    if (v === 'failed' || v === 'fail' || v === 'failure' || v === 'error' || v === 'errors') return isFail(c);
    if (v === 'ok' || v === 'success') return !isFail(c) && s < 400;
    return null; // not a status word
  }
  function evStatusClass(v, e) {
    if (v === 'failed' || v === 'fail' || v === 'failure' || v === 'error' || v === 'errors') return evFail(e);
    if (v === 'ok' || v === 'success') return !evFail(e);
    return null;
  }
  // Bodies without quotes and spaces, so orderId:ORD-1 finds "orderId": "ORD-1".
  function squash(v) { return v.replace(/["'\s]/g, ''); }
  // "+" means a space only in the query string, not in the path (/search/c++).
  function decoded(u) {
    var q = u.indexOf('?'), path = q < 0 ? u : u.slice(0, q), qs = q < 0 ? '' : u.slice(q).replace(/\+/g, ' ');
    try { return decodeURIComponent(path + qs); } catch (e) { return u; }
  }
  function lowBody(b) { return b == null ? '' : String(b).slice(0, BODY_SCAN).toLowerCase(); }
  // What a call or event offers to each field (bodies lowercased lazily, never stored).
  function fieldsOf(c) {
    if (c.type === 'api') {
      var u = String(c.url || ''), d = decoded(u);
      return {
        url: function () { return (u + (d !== u ? '\n' + d : '')).toLowerCase(); },
        method: function () { return String(c.method || '').toLowerCase(); },
        status: function () { return (statusText(c) + ' ' + reason(c)).toLowerCase(); },
        screen: function () { return String(c.screen || '').toLowerCase(); },
        header: function () { var hd = c.reqHeaders || {}; return Object.keys(hd).map(function (k) { return k + ': ' + hd[k]; }).join('\n').toLowerCase(); },
        req: function () { return lowBody(c.reqBody); },
        res: function () { return lowBody(c.resBody); }
      };
    }
    var k = kindOf(c);
    return {
      url: function () { return [c.name, c.label, decoded(String(c.label || ''))].join('\n').toLowerCase(); },
      method: function () { return [c.kind, k.tag, k.name, evTag(c)].join('\n').toLowerCase(); },
      status: function () { return [c.action, c.error].join('\n').toLowerCase(); },
      screen: function () { return String(c.screen || '').toLowerCase(); },
      header: function () { return ''; },
      req: function () { return ''; },
      res: function () { return lowBody(c.data); }
    };
  }
  // -> null when it does not match, else the list of places it matched (for the row hint).
  // Remembered per query, so live updates do not rescan every body.
  function matchTerms(c, terms, key) {
    if (c._qk === key) return c._qr;
    var F = fieldsOf(c), got = {}, where = [], ok = true;
    var has = function (f, v) {
      if (!(f in got)) got[f] = F[f]();
      if (got[f].indexOf(v) !== -1) return true;
      if ((f !== 'req' && f !== 'res') || !/[:=]/.test(v)) return false;
      var k = f + '~';
      if (!(k in got)) got[k] = squash(got[f]);
      return got[k].indexOf(squash(v).replace('=', ':')) !== -1;
    };
    for (var i = 0; i < terms.length && ok; i++) {
      var t = terms[i], hit = null;
      if (!t.f || t.f === 'status') { if (c.type === 'api' ? statusClass(t.v, c) : evStatusClass(t.v, c)) hit = 'status'; }
      var fs = t.f ? QFIELDS[t.f] : QBARE;
      for (var j = 0; !hit && j < fs.length; j++) if (has(fs[j], t.v)) hit = fs[j];
      if (!hit) ok = false;
      else if (where.indexOf(hit) === -1) where.push(hit);
    }
    c._qk = key; c._qr = ok ? where : null;
    return c._qr;
  }
  // Text with every search word found in it wrapped in <mark>.
  function hl(text, cls) {
    var span = el('span', cls), s = String(text), ls = s.toLowerCase(), words = S.qWords || [];
    // lowercasing can change the length (İ): positions would not line up, so no highlight
    if (!words.length || ls.length !== s.length) { span.textContent = s; return span; }
    var marks = [];
    words.forEach(function (w) { var i = 0; while (w && (i = ls.indexOf(w, i)) !== -1) { marks.push([i, i + w.length]); i += w.length; } });
    if (!marks.length) { span.textContent = s; return span; }
    marks.sort(function (a, b) { return a[0] - b[0]; });
    var at = 0;
    marks.forEach(function (m) {
      if (m[1] <= at) return;
      var from = Math.max(at, m[0]);
      if (from > at) span.appendChild(document.createTextNode(s.slice(at, from)));
      span.appendChild(el('mark', 'qhit', s.slice(from, m[1])));
      at = m[1];
    });
    if (at < s.length) span.appendChild(document.createTextNode(s.slice(at)));
    return span;
  }
  function whereHint(it) {
    var w = S.qWhere && S.qWhere.get(it.seq);
    if (!w || !w.length || w.some(function (x) { return x === 'url' || x === 'method' || x === 'status'; })) return null;
    var label = QWHERE[w[0]] || '';
    if (it.type === 'ev' && w[0] === 'res') label = 'in payload';
    if (!label) return null;
    var b = el('span', 'qwhere', label); b.title = 'Your search matched ' + w.map(function (x) { return (it.type === 'ev' && x === 'res' ? 'in payload' : QWHERE[x]) || x; }).join(', ');
    return b;
  }
  function passStatus(c) {
    var s = c.status;
    switch (S.status) {
      case '2xx': return s >= 200 && s < 300;
      case '4xx': return s >= 400 && s < 500;
      case '5xx': return s >= 500;
      case 'err': return s === 0;
      default: return true;
    }
  }

  // ---- list ---------------------------------------------------------------------
  function render() {
    var text = q.value.trim().toLowerCase();
    var visits = buildVisits();
    SEQ.clear(); POLL.clear();
    var banner = '';
    if (S.mode && S.mode.kind === 'screen') {
      visits = visits.filter(function (v) { return v.screen && v.screen.seq === S.mode.seq; });
      banner = visits.length ? 'Latest visit of “' + visits[0].screen.name + '”, newest request first' : 'That screen visit is no longer in memory';
    } else if (S.mode && S.mode.kind === 'failures') {
      banner = 'Failed requests only: network errors and HTTP ≥ 400';
    }
    var mine = false;
    if (!banner && (q.value.trim() || S.status !== 'all' || S.methods.size)) {
      // Always say when something is hidden, so a remembered search never looks like
      // calls stopped arriving.
      var bits = [];
      if (S.status !== 'all') bits.push(S.status === 'err' ? 'network errors' : S.status);
      S.methods.forEach(function (m) { bits.push(m); });
      var bt = $('bannerText');
      bt.replaceChildren();
      if (q.value.trim()) { bt.appendChild(document.createTextNode('Filtered by search ')); bt.appendChild(el('span', 'qterm', q.value.trim())); }
      else bt.appendChild(document.createTextNode('Filtered'));
      if (bits.length) bt.appendChild(document.createTextNode((q.value.trim() ? ' · ' : ' by ') + bits.join(' · ')));
      bt.appendChild(document.createTextNode('. New calls that do not match stay hidden.'));
      mine = !S.qByClaude;
      $('showAll').textContent = 'Clear filters';
      $('banner').classList.add('on');
    } else {
      $('bannerText').textContent = banner;
      $('showAll').textContent = 'Show all';
      $('banner').classList.toggle('on', !!banner);
    }
    $('banner').classList.toggle('mine', mine);

    var failMode = S.mode && S.mode.kind === 'failures';
    var filtering = !!text || S.status !== 'all' || S.methods.size > 0 || failMode;
    var terms = parseQuery(text);
    var screenTerms = terms.filter(function (t) { return t.f === 'screen'; });
    var callTerms = terms.filter(function (t) { return t.f !== 'screen'; });
    var qkey = JSON.stringify(callTerms);
    S.qWords = terms.filter(function (t) { return !t.f || t.f === 'url'; }).map(function (t) { return t.v; });
    S.qWhere = new Map();
    var frag = document.createDocumentFragment();
    var shownCalls = [], shownVisits = 0, shownEvs = 0;
    visits.forEach(function (v) {
      var sname = (v.screen ? v.screen.name : 'Before first screen').toLowerCase();
      if (!screenTerms.every(function (t) { return sname.indexOf(t.v) !== -1; })) return;
      // the screen's name typed in (with or without "Screen") = that whole visit
      var bare = function (x) { return x.replace(/[\s_-]*screen$/, '').trim(); };
      var whole = !!text && !!v.screen && (text === sname || (bare(text) !== '' && bare(text) === bare(sname)));
      var cTerms = whole ? [] : callTerms;
      var pass = function (it) {
        if (!cTerms.length) return true;
        var w = matchTerms(it, cTerms, qkey);
        if (w) S.qWhere.set(it.seq, w);
        return !!w;
      };
      var calls = v.calls.filter(function (c) {
        if (failMode && !isFail(c)) return false;
        if (!passStatus(c)) return false;
        if (S.methods.size && !S.methods.has(c.method)) return false;
        return pass(c);
      });
      // Push / realtime / link events: hidden by status or method filters (they have
      // neither); in "failures" mode only the ones that failed.
      var evs = failMode ? v.extras.filter(evFail) : (S.status !== 'all' || S.methods.size) ? [] : v.extras;
      evs = evs.filter(pass);
      var screenOnly = !!text && !callTerms.length; // e.g. just screen:Orders
      if (filtering && !calls.length && !evs.length && !whole && !screenOnly) return;
      shownVisits++; shownEvs += evs.length;
      shownCalls.push.apply(shownCalls, calls);
      frag.appendChild(visitCard(v, calls, evs, !!text));
    });
    if (!S.events.length) frag.appendChild(onboarding());
    else if (!shownVisits) frag.appendChild(noMatch());
    list.replaceChildren(frag);
    var nShown = shownCalls.length + shownEvs;
    $('qCount').textContent = text ? (nShown ? nShown + (nShown === 1 ? ' match' : ' matches') : 'no match') : '';
    $('qCount').className = 'qcount' + (text && !nShown ? ' none' : '');
    // A new search that hides the open request closes it, so ↑ ↓ start from the results.
    if (S.qChanged && S.selected != null && !list.querySelector('[data-seq="' + Number(S.selected) + '"]')) S.selected = null;
    S.qChanged = false;
    renderStats(shownCalls, shownVisits);
    $('memCount').textContent = S.events.length + ' of ' + MAX + ' events in memory';
    var open = S.events.some(function (e) { return e.masked === false; });
    $('priv').classList.toggle('open', open);
    // Say "masked" only once events prove it; with no events yet, claim nothing (masking is off by default).
    $('privText').textContent = 'Local only · 127.0.0.1 · in memory' + (open ? ' · not masked: tokens and personal data visible, careful when screen-sharing' : S.events.length ? ' · masked in the app' : '');
    renderDetail();

    if (S.scrollTo != null) {
      var r = list.querySelector('[data-seq="' + Number(S.scrollTo) + '"]');
      if (r) r.scrollIntoView({ block: 'nearest' });
      S.scrollTo = null;
    }
  }

  function visitCard(v, calls, evs, searching) {
    var key = v.screen ? v.screen.seq : 'pre';
    // a search always opens the screens it found something in
    var collapsed = S.collapsed.has(key) && !(S.mode && S.mode.kind === 'screen') && !searching;
    var card = el('div', 'visit' + (collapsed ? ' collapsed' : ''));
    var base = v.screen ? v.screen.ts : Math.min(v.calls[0] ? v.calls[0].ts : Infinity, v.extras[0] ? v.extras[0].ts : Infinity);
    var span = 1;
    v.calls.forEach(function (c) { span = Math.max(span, c.ts - base + (c.ms || 0)); });
    var fails = calls.filter(isFail).length;

    var chev = icon('chev', 15); chev.setAttribute('class', 'ic chev');
    var vicon = h('span', 'vicon', [icon('phone', 15)]);
    var title = h('span', 'vtitle', [el('span', 'vname', v.screen ? v.screen.name : 'Before first screen')]);
    // The host most calls on this screen go to is shown once here; rows show only paths.
    var hostCount = {}, mainHost = '', best = 0;
    v.calls.forEach(function (c) { var hh = splitUrl(c.url).host; hostCount[hh] = (hostCount[hh] || 0) + 1; if (hostCount[hh] > best) { best = hostCount[hh]; mainHost = hh; } });
    var vt = el('span', 'vtime', v.screen ? fmtTime(v.screen.ts) : '');
    if (mainHost) vt.appendChild(el('span', 'vhost', (v.screen ? '  ·  ' : '') + mainHost.replace(/^https?:\/\//, '')));
    title.appendChild(vt);
    var meta = el('span', 'vmeta');
    var n = v.calls.length;
    meta.appendChild(el('span', 'badge', calls.length === n ? n + (n === 1 ? ' request' : ' requests') : calls.length + ' of ' + n + ' requests'));
    if (fails) meta.appendChild(el('span', 'badge bad', fails + ' failed'));
    if (evs.length) meta.appendChild(el('span', 'badge', evs.length + (evs.length === 1 ? ' event' : ' events')));
    if (n) meta.appendChild(h('span', 'badge ghost', [icon('clock', 11), fmtMs(span)]));
    var toggle = function () {
      if (S.collapsed.has(key)) S.collapsed.delete(key); else S.collapsed.add(key);
      schedule();
    };
    var vf = null;
    if (v.screen) {
      vf = btn('vfilt', [icon('search', 12)], function (ev) { ev.stopPropagation(); toggleTerm('screen:' + quoteTerm(v.screen.name)); });
      vf.title = 'Search only in ' + v.screen.name; vf.setAttribute('aria-label', vf.title);
    }
    // a div, not a button, so the search button can sit inside it
    var hd = h('div', 'vh', [chev, vicon, title, vf, meta]);
    hd.setAttribute('role', 'button'); hd.tabIndex = 0;
    hd.addEventListener('click', toggle);
    hd.addEventListener('keydown', function (ev) { if (ev.target === hd && (ev.key === 'Enter' || ev.key === ' ')) { ev.preventDefault(); toggle(); } });
    hd.setAttribute('aria-expanded', String(!collapsed));
    card.appendChild(hd);

    // Calls are split into rounds: the load when the screen opens, then each refresh,
    // retry or poll. The device decides (it knows about touches); older events without
    // a round fall back to "nothing loading and 3 s quiet". Inside a round, sequence
    // numbers restart, and a call that starts while an earlier one in the round
    // is still waiting for its response is marked parallel. "Waiting" = until the app
    // received the response (ttfb), not until the body finished downloading.
    var answeredAt = function (c) { return c.ts + (c.ttfb != null ? c.ttfb : (c.ms || 0)); };
    var newGroup = function (ts, burst) { return { burst: burst, calls: [], extras: [], first: ts, at: ts, end: -Infinity, start: ts }; };
    var groups = [], cur = null, maxEnd = -Infinity;
    v.calls.forEach(function (c) {
      var split = !cur || (c.burst && cur.burst ? c.burst !== cur.burst : c.ts >= maxEnd + 3000);
      if (split) { cur = newGroup(c.ts, c.burst); groups.push(cur); maxEnd = -Infinity; }
      var i = cur.calls.length, parallelWith = null;
      if (c.ts < maxEnd) {
        for (var j = i - 1; j >= 0; j--) { if (answeredAt(cur.calls[j]) > c.ts) { parallelWith = j + 1; break; } }
      }
      cur.calls.push(c);
      maxEnd = Math.max(maxEnd, answeredAt(c)); cur.end = maxEnd;
      SEQ.set(c.seq, { n: i + 1, g: cur, offset: 0, parallelWith: parallelWith });
    });
    // Push / realtime / link events go in the round they happened in or, when a new
    // round starts within 2 s after one and everything before had finished, at the top
    // of that round: it is what triggered those calls.
    v.extras.forEach(function (e) {
      var gi = -1;
      for (var k = groups.length - 1; k >= 0; k--) { if (groups[k].first <= e.ts) { gi = k; break; } }
      var next = groups[gi + 1];
      var g = next && next.first - e.ts <= 2000 && (gi < 0 || e.ts >= groups[gi].end) ? next : (groups[gi] || next);
      if (!g) { g = newGroup(e.ts); groups.push(g); }
      g.extras.push(e); g.at = Math.min(g.at, e.ts);
    });
    groups.forEach(function (g, gi) {
      g.start = gi === 0 ? Math.min(base, g.at) : g.at;
      g.calls.forEach(function (c) { SEQ.get(c.seq).offset = Math.max(0, c.ts - g.start); });
    });
    if (S.capture.has('polling')) findPolls(v);

    if (!collapsed) {
      var showC = new Set(calls.map(function (c) { return c.seq; }));
      var showE = new Set(evs.map(function (e) { return e.seq; }));
      var rows = el('div', 'rows'), prevG = null, any = false;
      groups.slice().reverse().forEach(function (g) {
        // newest first: calls in reverse start order, events by time; an event goes before a call at the same ms
        var items = [], ci = 0, ei = 0, ex = g.extras;
        while (ci < g.calls.length || ei < ex.length) {
          if (ei < ex.length && (ci >= g.calls.length || ex[ei].ts <= g.calls[ci].ts)) items.push(ex[ei++]);
          else items.push(g.calls[ci++]);
        }
        items.reverse();
        items.forEach(function (it) {
          if (!(it.type === 'ev' ? showE : showC).has(it.seq)) return;
          if (prevG && g !== prevG) {
            var sep = h('div', 'gsep', [el('span', '', fmtGap(prevG.at - g.at))]);
            sep.title = 'Earlier round at ' + fmtTime(g.at);
            rows.appendChild(sep);
          }
          prevG = g; any = true;
          rows.appendChild(it.type === 'ev' ? evRowEl(it) : rowEl(it, mainHost));
        });
      });
      if (!any) rows.appendChild(el('div', 'empty-row', 'No requests during this visit.'));
      card.appendChild(rows);
    }
    return card;
  }

  function evRowEl(e) {
    var k = kindOf(e), fail = evFail(e);
    var row = el('div', 'row ev k-' + e.kind + (e.kind === 'console' && e.action === 'warn' ? ' lv-warn' : '') + (e.seq === S.selected ? ' sel' : '') + (fail ? ' is-fail' : ''));
    row.dataset.seq = e.seq;
    row.appendChild(el('span', 'dot ' + (fail ? 'bad' : 'ev-dot')));
    var ic = h('span', 'seqn evic', [icon(k.icon, 13)]);
    ic.title = k.name;
    row.appendChild(ic);
    var tm = el('span', 'off', fmtClock(e.ts)); tm.title = fmtTime(e.ts);
    row.appendChild(tm);
    row.appendChild(el('span', 'pill', evTag(e)));
    // Title: the event / notification name; lifecycle rows (connecting, closed) show the URL.
    var u = h('span', 'url', [whereHint(e), hl(e.name || e.label || k.name, 'path')]);
    if (e.name && e.label && e.label !== e.name) u.appendChild(hl('  ' + e.label, 'host'));
    u.title = [e.name, e.label].filter(Boolean).join(' · ');
    row.appendChild(u);
    var st = h('span', 'st ' + (fail ? 'bad' : 'ok'), [el('span', 'act', e.action || '')]);
    st.title = (e.action || '') + (e.error ? ': ' + e.error : '');
    row.appendChild(st);
    row.appendChild(el('span', 'dur lat-ok', e.data ? fmtSize(String(e.data).length) : ''));
    if (e.data) {
      var rc = btn('rcopy', [icon('copy', 12), 'JSON'], function (ev) { ev.stopPropagation(); copyItem(e); });
      rc.setAttribute('aria-label', 'Copy payload'); rc.title = 'Copy payload';
      row.appendChild(rc);
    }
    row.addEventListener('click', function () { S.selected = e.seq; schedule(); });
    return row;
  }

  function rowEl(c, mainHost) {
    var fail = isFail(c);
    var row = el('div', 'row' + (c.seq === S.selected ? ' sel' : '') + (fail ? ' is-fail' : ''));
    row.dataset.seq = c.seq;
    row.appendChild(el('span', 'dot' + (fail ? ' bad' : c.status >= 300 ? ' warn' : '')));
    var si = SEQ.get(c.seq);
    var num = h('span', 'seqn', ['#' + (si ? si.n : '?')]);
    if (si && si.parallelWith) {
      num.appendChild(el('span', 'par', '∥'));
      num.title = 'Started while #' + si.parallelWith + ' was still running (parallel)';
    } else num.title = 'Started after all earlier calls finished (sequential)';
    row.appendChild(num);
    var tm = el('span', 'off', fmtClock(c.ts)); tm.title = 'Called at ' + fmtTime(c.ts);
    row.appendChild(tm);
    var mp = methodPill(c.method); mp.classList.add('qclick');
    mp.title = 'Click to search for ' + c.method + ' calls';
    mp.addEventListener('click', function (ev) { ev.stopPropagation(); toggleTerm('method:' + String(c.method).toLowerCase()); });
    row.appendChild(mp);
    var u = splitUrl(c.url);
    var url = h('span', 'url', [whereHint(c), hl(u.host, 'host' + (mainHost && u.host === mainHost ? ' same' : '')), hl(decoded(u.path + u.qs), 'path')]);
    url.title = c.url;
    var pl = POLL.get(c.seq);
    if (pl) {
      var pb = el('span', 'pollb' + (pl.late ? ' late' : ''), '↻ ' + fmtEvery(pl.every) + (pl.late ? ' · late' : ''));
      pb.title = 'Polling every ' + fmtEvery(pl.every) + ', tick ' + pl.tick + (pl.late ? '. Came ' + fmtEvery(pl.late) + ' after the previous one' : '');
      url.insertBefore(pb, url.firstChild);
    }
    row.appendChild(url);
    var st = h('span', 'st qclick ' + (fail ? 'bad' : 'ok'), [el('b', '', statusText(c))]);
    if (reason(c)) st.appendChild(el('span', 'txt', ' ' + reason(c)));
    st.title = statusText(c) + ' ' + reason(c) + ': click to search for this status';
    st.addEventListener('click', function (ev) { ev.stopPropagation(); toggleTerm('status:' + statusText(c).toLowerCase()); });
    row.appendChild(st);
    row.appendChild(el('span', 'dur ' + latClass(c.ms || 0), fmtMs(c.ms)));
    var rc = btn('rcopy', [icon('copy', 12), 'cURL'], function (ev) { ev.stopPropagation(); copyItem(c); });
    rc.setAttribute('aria-label', 'Copy cURL'); rc.title = 'Copy as cURL';
    row.appendChild(rc);
    row.addEventListener('click', function () { S.selected = c.seq; schedule(); });
    return row;
  }

  $('sFailBox').addEventListener('click', function () {
    if (!$('sFailBox').classList.contains('bad')) return;
    resetFilters(); setQ(''); S.mode = { kind: 'failures' }; schedule();
  });
  function renderStats(calls, visits) {
    var n = calls.length, f = 0, tot = 0, mx = 0;
    calls.forEach(function (c) { if (isFail(c)) f++; tot += c.ms || 0; mx = Math.max(mx, c.ms || 0); });
    $('sReq').textContent = String(n);
    $('sFail').textContent = String(f);
    $('sFailBox').className = 'stat' + (f ? ' bad' : '');
    $('sAvg').textContent = n ? fmtMs(tot / n) : '–';
    $('sMax').textContent = n ? fmtMs(mx) : '–';
    $('sVis').textContent = String(visits);
    $('sReqW').textContent = n === 1 ? 'request' : 'requests';
    $('sVisW').textContent = visits === 1 ? 'screen' : 'screens';
  }

  function onboarding() {
    var e = el('div', 'empty');
    e.appendChild(h('div', 'eicon', [icon('activity', 28)]));
    e.appendChild(el('h3', '', 'Waiting for your app'));
    e.appendChild(h('p', '', ['Run a debug build of your React Native app, or your React web app in dev mode. Every API call and screen visit streams in here ', el('span', 'hl', 'live, in order'), '. Nothing leaves this computer.']));
    var steps = el('div', 'steps');
    [['React web (browser)', 'npm run dev, same computer'], ['Android emulator', 'http://10.0.2.2:7788'], ['iOS simulator', 'http://localhost:7788'], ['Android device', 'adb reverse tcp:7788 tcp:7788']]
      .forEach(function (s) { steps.appendChild(h('div', 'step', [el('span', '', s[0]), el('code', '', s[1])])); });
    e.appendChild(steps);
    e.appendChild(h('div', 'prompt', [icon('sparkle', 14), 'Then ask Claude: “show the API calls for the Orders screen”']));
    return e;
  }
  function noMatch() {
    var e = el('div', 'empty');
    e.appendChild(h('div', 'eicon', [icon('search', 26)]));
    e.appendChild(el('h3', '', 'No requests match'));
    e.appendChild(el('p', '', 'Try a different search, or reset the filters.'));
    e.appendChild(btn('btn', ['Reset filters'], function () { setQ(''); S.mode = null; resetFilters(); schedule(); }));
    return e;
  }

  // ---- JSON viewer ----------------------------------------------------------------
  function parseMaybe(v) {
    if (v != null && typeof v === 'object') return { ok: true, value: v };
    try { return { ok: true, value: JSON.parse(v) }; } catch (e) { return { ok: false }; }
  }
  function isObj(v) { return v !== null && typeof v === 'object'; }

  // Rebuilds JSON that was cut off mid-way: cuts back to the last complete element
  // (a comma or closing bracket outside strings) and closes the open brackets.
  function repairJson(s) {
    var stack = [], inStr = false, esc = false, cuts = [];
    for (var i = 0; i < s.length; i++) {
      var ch = s[i];
      if (inStr) { if (esc) esc = false; else if (ch === '\\') esc = true; else if (ch === '"') inStr = false; continue; }
      if (ch === '"') inStr = true;
      else if (ch === '{') stack.push('}');
      else if (ch === '[') stack.push(']');
      else if (ch === '}' || ch === ']') {
        stack.pop();
        // a complete value followed by more text is not cut-off JSON (text, NDJSON, JSONP…)
        if (!stack.length && s.slice(i + 1).trim()) return undefined;
        cuts.push([i + 1, stack.slice()]);
      }
      else if (ch === ',') cuts.push([i, stack.slice()]);
    }
    for (var k = cuts.length - 1, tries = 0; k >= 0 && tries < 80; k--, tries++) {
      try {
        var v = JSON.parse(s.slice(0, cuts[k][0]) + cuts[k][1].reverse().join(''));
        if (isObj(v)) return v;
      } catch (e) { /* try an earlier cut */ }
    }
    return undefined;
  }

  // Turns any body into the best JSON view possible.
  //   kind: json | decoded (JSON inside a JSON string) | prefixed (junk before JSON)
  //         | repaired (cut-off JSON) | text
  function parseBody(raw) {
    if (isObj(raw)) return { kind: 'json', value: raw };
    var s = String(raw).replace(/^﻿/, '').trim();
    var truncated = /…\[truncated\]$/.test(s);
    if (truncated) s = s.replace(/…\[truncated\]$/, '');
    var p = parseMaybe(s);
    if (p.ok && isObj(p.value)) return { kind: 'json', value: p.value };
    if (p.ok && typeof p.value === 'string') {
      var inner = parseMaybe(p.value.trim());
      if (inner.ok && isObj(inner.value)) return { kind: 'decoded', value: inner.value };
    }
    var start = s.search(/[{[]/);
    if (start < 0) return { kind: 'text' };
    var body = s.slice(start), prefix = s.slice(0, start).trim();
    var whole = parseMaybe(body);
    if (whole.ok && isObj(whole.value)) return { kind: prefix ? 'prefixed' : 'json', value: whole.value, prefix: prefix };
    var fixed = repairJson(body);
    if (fixed) return { kind: 'repaired', value: fixed, prefix: prefix };
    return { kind: 'text' };
  }
  function prim(v) {
    if (v === MASK) { var m = el('span', 'jmask', MASK); m.title = 'Masked on device'; return m; }
    if (v === null) return el('span', 'jnull', 'null');
    if (typeof v === 'number') return el('span', 'jnum', String(v));
    if (typeof v === 'boolean') return el('span', 'jbool', String(v));
    var s = String(v);
    if (s.length <= STR_LIMIT) return el('span', 'js', '"' + s + '"');
    var span = el('span', 'js', '"' + s.slice(0, STR_LIMIT) + '…"');
    var more = btn('more', ['+' + (s.length - STR_LIMIT) + ' chars'], function () { span.textContent = '"' + s + '"'; more.remove(); });
    return h('span', '', [span, more]);
  }
  function keyLabel(line, key) {
    if (key === undefined) return;
    if (typeof key === 'number') line.appendChild(el('span', 'jidx', key + ': '));
    else { line.appendChild(el('span', 'jkey', '"' + key + '"')); line.appendChild(el('span', 'jp', ': ')); }
  }
  function comma(line, last) { if (!last) line.appendChild(el('span', 'jp', ',')); }
  // Short previews for folded items: 0: {id: 1, status: "picked", total: 499, …}
  function previewAtom(v) {
    if (v === null) return 'null';
    if (Array.isArray(v)) return '[' + v.length + ']';
    if (typeof v === 'object') return '{…}';
    if (typeof v === 'string') return '"' + (v.length > 24 ? v.slice(0, 24) + '…' : v) + '"';
    return String(v);
  }
  function previewInner(val, budget) {
    var parts = [], len = 0, n, i;
    if (Array.isArray(val)) {
      for (i = 0; i < val.length && len < budget; i++) { n = previewAtom(val[i]); parts.push(n); len += n.length + 2; }
      return parts.join(', ') + (parts.length < val.length ? ', …' : '');
    }
    var keys = Object.keys(val);
    for (i = 0; i < keys.length && len < budget; i++) { n = keys[i] + ': ' + previewAtom(val[keys[i]]); parts.push(n); len += n.length + 2; }
    return parts.join(', ') + (parts.length < keys.length ? ', …' : '');
  }
  function jsonNode(key, val, depth, last, path, openTo) {
    path = path || [];
    var isObj = val !== null && typeof val === 'object';
    var isArr = Array.isArray(val);
    var entries = !isObj ? null : isArr ? val.map(function (v, i) { return [i, v]; }) : Object.keys(val).map(function (k) { return [k, val[k]]; });
    if (!isObj || entries.length === 0) {
      var line = el('div', 'jl'); keyLabel(line, key);
      line._node = { path: path, val: val };
      // empty values ({} [] "" null) are dimmed so real data stands out
      line.appendChild(isObj ? el('span', 'jb jempty', isArr ? '[]' : '{}') : prim(val));
      if (val === '' || val === null) line.classList.add('jdim');
      comma(line, last);
      return line;
    }
    var open = isArr ? '[' : '{', close = isArr ? ']' : '}';
    var d = document.createElement('details'); d.className = 'jn';
    var sum = el('summary', 'jl'); keyLabel(sum, key); sum.appendChild(el('span', 'jb', open));
    sum._node = { path: path, val: val };
    var jc = btn('jcopy', [icon('copy', 11)], function (e) {
      e.preventDefault(); e.stopPropagation(); // copy, do not fold
      copyText(JSON.stringify(val, null, 2), key === undefined ? 'JSON' : '"' + key + '"');
    });
    jc.setAttribute('aria-label', 'Copy this ' + (isArr ? 'array' : 'object'));
    jc.title = 'Copy this ' + (isArr ? 'array' : 'object');
    var col = el('span', 'jc');
    col.appendChild(el('span', 'jpv', previewInner(val, 64)));
    col.appendChild(el('span', 'jb', close)); comma(col, last);
    col.appendChild(el('span', 'jmeta', entries.length + (isArr ? (entries.length === 1 ? ' item' : ' items') : (entries.length === 1 ? ' key' : ' keys'))));
    sum.appendChild(col); sum.appendChild(jc); d.appendChild(sum);
    var kids = el('div', 'jkids'); d.appendChild(kids);
    var endLine = el('div', 'jl jclose'); endLine.appendChild(el('span', 'jb', close)); comma(endLine, last); d.appendChild(endLine);
    var built = 0, moreBtn = null;
    // Builds the next CHILD_LIMIT children, or up to "upto" when a search jumps deep.
    function more(upto) {
      if (moreBtn) { moreBtn.remove(); moreBtn = null; }
      var stop = Math.min(entries.length, Math.max(built + CHILD_LIMIT, upto != null ? upto + 1 : 0));
      for (; built < stop; built++) kids.appendChild(jsonNode(entries[built][0], entries[built][1], depth + 1, built === entries.length - 1, path.concat([entries[built][0]]), openTo));
      if (built < entries.length) {
        moreBtn = btn('more', ['Show ' + Math.min(CHILD_LIMIT, entries.length - built) + ' more of ' + (entries.length - built) + '…'], function () { more(); });
        kids.appendChild(moreBtn);
      }
    }
    d._fill = function () { if (!built) more(); };
    d._upto = function (i) { if (i >= built) more(i); };
    d._indexOf = function (k) { return isArr ? k : Object.keys(val).indexOf(k); };
    d.addEventListener('toggle', function () { if (d.open) d._fill(); });
    if (openTo !== undefined ? depth < openTo : (depth === 0 || (depth < 3 && entries.length <= 30))) { d.open = true; d._fill(); }
    return d;
  }

  // ---- paths --------------------------------------------------------------------------------
  // Full path from the root, named after what is shown: response.rows.orderDetails[0].status
  function rootName(what) {
    return { response: 'response', 'request body': 'requestBody', payload: 'payload' }[what] || 'body';
  }
  function pathStr(path, root) {
    var s = root || 'body';
    (path || []).forEach(function (k) {
      if (typeof k === 'number') s += '[' + k + ']';
      else if (/^[A-Za-z_$][\w$]*$/.test(k)) s += '.' + k;
      else s += '[' + JSON.stringify(k) + ']';
    });
    return s;
  }
  function samePath(a, b) {
    if (a.length !== b.length) return false;
    for (var i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
    return true;
  }
  function typeOf(v) { return v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v; }
  function jsonStats(v) {
    var st = { keys: 0, arrays: 0, objects: 0, nulls: 0, depth: 0 };
    (function walk(x, d) {
      if (d > st.depth) st.depth = d;
      if (x === null) { st.nulls++; return; }
      if (Array.isArray(x)) { st.arrays++; x.forEach(function (y) { walk(y, d + 1); }); return; }
      if (typeof x === 'object') { st.objects++; Object.keys(x).forEach(function (k) { st.keys++; walk(x[k], d + 1); }); }
    })(v, 0);
    return st;
  }
  // Opens every level down to "path" (building lazy children as needed) and returns its line.
  function revealPath(tree, path) {
    var node = tree.firstChild; // root: <details> or a leaf line
    for (var i = 0; i < path.length; i++) {
      if (!node || node.tagName !== 'DETAILS') return null;
      node.open = true; node._fill(); node._upto(node._indexOf(path[i]));
      var want = path.slice(0, i + 1), next = null;
      var kids = node.querySelector(':scope > .jkids').children;
      for (var j = 0; j < kids.length && !next; j++) {
        var line = kids[j].tagName === 'DETAILS' ? kids[j].firstChild : kids[j];
        if (line._node && samePath(line._node.path, want)) next = kids[j];
      }
      node = next;
    }
    if (!node) return null;
    return node.tagName === 'DETAILS' ? node.firstChild : node;
  }

  // ---- full-screen explorer -------------------------------------------------------------------
  // Tree (or raw) with an inspector, breadcrumb, levels, find with "only matches", keyboard
  // navigation and the field search (Cmd/Ctrl+Shift+P or Cmd/Ctrl+K). Esc or Collapse closes.
  var XP = null;
  function closeExplorer() {
    if (!XP) return;
    var back = XP.back;
    XP.el.remove(); XP = null;
    if (back && back.focus && document.contains(back)) back.focus();
  }
  function openExplorer(raw, what, c, jumpTo) {
    var pb = parseBody(raw);
    if (pb.kind === 'text') return;
    closeExplorer();
    var value = pb.value, text = JSON.stringify(value, null, 2), st = jsonStats(value), root = rootName(what);
    var fs = Number(load('xpfs', 13)) || 13;
    var view = 'tree', level, tree = null, selLine = null, sel = { path: [], val: value }, onlyHits = false;

    var box = el('div', 'xp');
    box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true'); box.setAttribute('aria-label', 'Full-screen ' + what);
    box.style.setProperty('--xpfs', fs + 'px');

    // header
    var title = h('div', 'xptitle', [el('b', '', what.charAt(0).toUpperCase() + what.slice(1))]);
    if (c && c.type === 'api') {
      var u = splitUrl(c.url);
      title.appendChild(methodPill(c.method));
      var tu = el('span', 'xpurl', u.path + u.qs); tu.title = c.url; title.appendChild(tu);
      title.appendChild(el('span', 'xpst ' + (isFail(c) ? 'bad' : 'ok'), statusText(c)));
    } else if (c) title.appendChild(el('span', 'xpurl', [kindOf(c).name, c.name || c.action].filter(Boolean).join(' · ')));
    function fact(v, l) { return h('span', 'xpfact', [el('b', '', String(v)), ' ' + l]); }
    var facts = h('div', 'xpfacts', [fact(fmtSize(text.length), 'size'), fact(st.keys, 'keys'), fact(st.arrays, 'lists'), fact(st.depth, 'levels deep')]);
    var fsLabel = el('span', 'xpfs', fs + 'px');
    function setFs(n) { fs = Math.max(10, Math.min(20, n)); box.style.setProperty('--xpfs', fs + 'px'); fsLabel.textContent = fs + 'px'; save('xpfs', fs); }
    var bSm = btn('btn sm icon', ['−'], function () { setFs(fs - 1); }); bSm.title = 'Smaller text'; bSm.setAttribute('aria-label', 'Smaller text');
    var bLg = btn('btn sm icon', ['+'], function () { setFs(fs + 1); }); bLg.title = 'Larger text'; bLg.setAttribute('aria-label', 'Larger text');
    var bCopy = btn('btn sm', [icon('copy', 13), 'Copy'], function () { copyText(text, what); });
    bCopy.title = 'Copy the whole ' + what;
    var bClose = btn('btn outline', [icon('minimize', 14), 'Collapse'], closeExplorer);
    bClose.title = 'Back to the normal view (Esc)';
    var head = h('div', 'xphead', [title, facts, h('div', 'xpacts', [h('span', 'xpzoom', [bSm, fsLabel, bLg]), bCopy, bClose])]);

    // tools
    var vseg = el('div', 'seg xpviews');
    [['tree', 'Tree'], ['raw', 'Raw']].forEach(function (v) {
      var b = btn(v[0] === view ? 'on' : '', [v[1]], function () { show(v[0]); });
      b.setAttribute('data-v', v[0]);
      vseg.appendChild(b);
    });
    var bJump = btn('xpjump', [icon('search', 13), el('span', '', 'Jump to a field…'), h('span', 'xpkeys', [el('kbd', '', isMac ? '⌘' : 'Ctrl'), el('kbd', '', 'K')])], function () { openPalette(); });
    bJump.title = 'Search every key, value and path (Cmd/Ctrl+K or Cmd/Ctrl+Shift+P)';
    var fi = el('input'); fi.type = 'search'; fi.placeholder = 'Find'; fi.spellcheck = false;
    var fc = el('span');
    var find = h('label', 'find xpfind', [icon('search', 13), fi, fc]);
    var bPrev = btn('btn sm icon', ['↑'], function () { go(cur - 1); }); bPrev.title = 'Previous match (Shift+Enter)'; bPrev.setAttribute('aria-label', 'Previous match');
    var bNext = btn('btn sm icon', ['↓'], function () { go(cur + 1); }); bNext.title = 'Next match (Enter)'; bNext.setAttribute('aria-label', 'Next match');
    var bOnly = btn('xponly', [el('i'), 'Only matches'], function () {
      onlyHits = !onlyHits; bOnly.setAttribute('aria-pressed', String(onlyHits)); applyOnly();
    });
    bOnly.setAttribute('aria-pressed', 'false'); bOnly.title = 'Hide everything except matches and the levels above them';
    var lseg = el('div', 'seg');
    [['1', 1], ['2', 2], ['3', 3], ['All', Infinity]].forEach(function (l) {
      var b = btn('', [l[0]], function () { level = l[1]; syncLevels(); renderTree(); });
      b.setAttribute('data-l', l[0]); b.title = l[1] === Infinity ? 'Open everything' : 'Open ' + l[0] + (l[1] === 1 ? ' level' : ' levels');
      lseg.appendChild(b);
    });
    function syncLevels() {
      lseg.querySelectorAll('button').forEach(function (b) { b.className = (level === Infinity ? 'All' : String(level)) === b.getAttribute('data-l') ? 'on' : ''; });
    }
    var lvl = h('div', 'xplvl', [el('span', 'xplbl', 'Open to level'), lseg]);
    var tools = h('div', 'xptools', [vseg, bJump, find, bPrev, bNext, bOnly, lvl]);

    var crumbs = el('nav', 'xpcrumb'); crumbs.setAttribute('aria-label', 'Path of the selected field');
    var main = el('div', 'xpmain'), insp = el('aside', 'xpinsp');
    insp.setAttribute('aria-label', 'Selected field');
    var left = h('div', 'xpleft', [crumbs, main]);
    box.appendChild(head); box.appendChild(tools); box.appendChild(h('div', 'xpbody', [left, insp]));

    // selection: breadcrumb + inspector
    function select(path, val, line, scroll) {
      sel = { path: path, val: val };
      if (selLine) selLine.classList.remove('xpsel');
      selLine = line || null;
      if (selLine) { selLine.classList.add('xpsel'); if (scroll) selLine.scrollIntoView({ block: scroll === 'center' ? 'center' : 'nearest' }); }
      renderCrumbs(); renderInspector();
    }
    function jump(path, flash) {
      if (view !== 'tree') show('tree');
      var line = revealPath(tree, path);
      if (!line) return;
      select(path, line._node.val, line, 'center');
      if (flash) { line.classList.remove('xpflash'); void line.offsetWidth; line.classList.add('xpflash'); }
    }
    function renderCrumbs() {
      var kids = [];
      var segs = [root].concat(sel.path.map(function (k) { return typeof k === 'number' ? '[' + k + ']' : String(k); }));
      segs.forEach(function (s, i) {
        if (i) kids.push(el('span', 'xpsep', '›'));
        var b = btn(i === segs.length - 1 ? 'on' : '', [s], function () { jump(sel.path.slice(0, i)); });
        b.title = pathStr(sel.path.slice(0, i), root);
        kids.push(b);
      });
      crumbs.replaceChildren.apply(crumbs, kids);
    }
    function renderInspector() {
      var v = sel.val, t = typeOf(v), ps = pathStr(sel.path, root);
      var facts = [['Type', t]];
      if (t === 'array') facts.push(['Items', v.length]);
      if (t === 'object') facts.push(['Keys', Object.keys(v).length]);
      if (t === 'string') facts.push(['Length', v.length + ' chars']);
      facts.push(['Size', fmtSize((JSON.stringify(v) || '').length)]);
      var kv = el('div', 'xpkv');
      facts.forEach(function (f) { kv.appendChild(el('span', '', f[0])); kv.appendChild(el('span', '', String(f[1]))); });
      var full = t === 'object' || t === 'array' ? JSON.stringify(v, null, 2) : JSON.stringify(v);
      insp.replaceChildren(
        el('div', 'xpilbl', 'Path'),
        h('div', 'xpipath', [el('code', '', ps)]),
        h('div', 'xpirow', [
          btn('btn sm', [icon('copy', 12), 'Copy path'], function () { copyText(pathStr(sel.path, root), 'path'); }),
          btn('btn sm', [icon('copy', 12), 'Copy value'], function () { copyValue(); })
        ]),
        kv,
        el('div', 'xpilbl', 'Value'),
        el('pre', 'raw xpival', full.length > 20000 ? full.slice(0, 20000) + '\n…' : full),
        h('div', 'xphint', [
          h('span', '', [el('kbd', '', '↑'), el('kbd', '', '↓'), ' move']),
          h('span', '', [el('kbd', '', '←'), el('kbd', '', '→'), ' fold']),
          h('span', '', [el('kbd', '', 'C'), ' copy path']),
          h('span', '', [el('kbd', '', 'V'), ' copy value']),
          h('span', '', [el('kbd', '', isMac ? '⌘K' : 'Ctrl K'), ' jump'])
        ])
      );
    }
    function copyValue() {
      var v = sel.val, t = typeOf(v);
      copyText(t === 'object' || t === 'array' ? JSON.stringify(v, null, 2) : t === 'string' ? v : JSON.stringify(v), 'value');
    }

    // tree
    var hits = [], cur = -1, ft = null;
    function renderTree() {
      tree = el('div', 'jt xptree');
      tree.appendChild(jsonNode(undefined, value, 0, true, [], level));
      tree.addEventListener('click', function (e) {
        if (e.target.closest('.more,.jcopy')) return;
        var line = e.target.closest('.jl');
        if (!line || !line._node) return;
        // On an object or array line, only the arrow folds; clicking the text just selects it.
        if (line.tagName === 'SUMMARY' && e.clientX - line.getBoundingClientRect().left > 18) e.preventDefault();
        select(line._node.path, line._node.val, line);
      });
      var keep = sel.path;
      selLine = null; hits = []; cur = -1; fc.textContent = '';
      main.replaceChildren(tree);
      if (fi.value.trim()) runFind(true);
      var again = revealPath(tree, keep);
      if (again) select(keep, again._node.val, again);
    }
    function go(i) {
      if (!hits.length) return;
      if (cur >= 0) hits[cur].classList.remove('cur');
      cur = (i + hits.length) % hits.length;
      hits[cur].classList.add('cur');
      fc.textContent = (cur + 1) + ' / ' + hits.length;
      var line = hits[cur].closest('.jl');
      if (line && line._node) select(line._node.path, line._node.val, line, 'center');
    }
    function runFind(rendered) {
      var needle = fi.value.trim().toLowerCase();
      if (needle && level !== Infinity && !rendered) { level = Infinity; syncLevels(); renderTree(); return; }
      tree.querySelectorAll('.hit').forEach(function (n) { n.classList.remove('hit', 'cur'); });
      hits = []; cur = -1;
      if (needle) {
        hits = Array.prototype.filter.call(tree.querySelectorAll('.jkey,.jidx,.js,.jnum,.jbool,.jnull,.jmask'), function (n) { return n.textContent.toLowerCase().indexOf(needle) !== -1; });
        hits.forEach(function (n) { n.classList.add('hit'); });
      }
      applyOnly();
      if (!needle) { fc.textContent = ''; return; }
      if (hits.length) go(0); else fc.textContent = 'No matches';
    }
    // "Only matches": hide branches without a match (the levels above a match stay visible)
    function applyOnly() {
      if (!tree) return;
      tree.querySelectorAll('.xphide').forEach(function (n) { n.classList.remove('xphide'); });
      if (!onlyHits || !fi.value.trim()) return;
      tree.querySelectorAll('.jkids > *').forEach(function (n) {
        var line = n.tagName === 'DETAILS' ? n.firstChild : n;
        if (n.classList.contains('more')) return;
        if (!n.querySelector('.hit') && !(line && line.querySelector && line.querySelector('.hit'))) n.classList.add('xphide');
      });
    }
    fi.addEventListener('input', function () { clearTimeout(ft); ft = setTimeout(function () { if (view !== 'tree') show('tree'); runFind(); }, 140); });
    fi.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); go(cur + (e.shiftKey ? -1 : 1)); }
      else if (e.key === 'Escape' && fi.value) { e.stopPropagation(); fi.value = ''; runFind(); }
    });

    // keyboard: up/down move, left/right fold, Enter toggles, C / V copy
    function visibleLines() {
      return Array.prototype.filter.call(tree.querySelectorAll('.jl'), function (l) { return l._node && l.offsetParent !== null; });
    }
    function onKey(e) {
      if (view !== 'tree' || !tree) return;
      var tag = e.target && e.target.tagName;
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      var lines, i, line = selLine && document.contains(selLine) ? selLine : null;
      var det = line && line.tagName === 'SUMMARY' ? line.parentElement : null;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        lines = visibleLines(); i = line ? lines.indexOf(line) : -1;
        var n = lines[Math.max(0, Math.min(lines.length - 1, e.key === 'ArrowDown' ? i + 1 : (i < 0 ? 0 : i - 1)))];
        if (n) select(n._node.path, n._node.val, n, true);
      } else if (e.key === 'ArrowRight') {
        if (det && !det.open) { det.open = true; det._fill(); }
        else if (det) { var first = det.querySelector(':scope > .jkids > *'); var fl = first && (first.tagName === 'DETAILS' ? first.firstChild : first); if (fl && fl._node) select(fl._node.path, fl._node.val, fl, true); }
      } else if (e.key === 'ArrowLeft') {
        if (det && det.open && sel.path.length) det.open = false;
        else if (sel.path.length) jump(sel.path.slice(0, -1));
      } else if (e.key === 'Enter') {
        if (det) det.open = !det.open; else return;
      } else if (e.key === 'c' || e.key === 'C') copyText(pathStr(sel.path, root), 'path');
      else if (e.key === 'v' || e.key === 'V') copyValue();
      else return;
      e.preventDefault();
    }

    function renderRaw() {
      var pre = el('div', 'xpraw');
      text.split('\n').forEach(function (l) { pre.appendChild(el('div', 'xprl', l)); });
      main.replaceChildren(pre);
    }
    function show(k) {
      view = k;
      vseg.querySelectorAll('button').forEach(function (b) { b.className = b.getAttribute('data-v') === k ? 'on' : ''; });
      [lvl, bOnly, crumbs].forEach(function (n) { n.classList.toggle('dim', k !== 'tree'); });
      bPrev.disabled = bNext.disabled = k !== 'tree';
      if (k === 'tree') renderTree(); else renderRaw();
    }

    XP = { el: box, back: document.activeElement, onKey: onKey, jump: function (p) { jump(p, true); }, value: value, root: root, palette: function () { return { value: value, root: root, jump: function (p) { jump(p, true); }, cmds: commands() }; } };
    function commands() {
      return [
        ['Expand everything', function () { level = Infinity; syncLevels(); show('tree'); }],
        ['Collapse to level 1', function () { level = 1; syncLevels(); show('tree'); }],
        ['Open to level 2', function () { level = 2; syncLevels(); show('tree'); }],
        ['Open to level 3', function () { level = 3; syncLevels(); show('tree'); }],
        ['Copy path of the selected field', function () { copyText(pathStr(sel.path, root), 'path'); }],
        ['Copy value of the selected field', copyValue],
        ['Copy the whole ' + what, function () { copyText(text, what); }],
        ['Show raw JSON', function () { show('raw'); }],
        ['Show tree', function () { show('tree'); }],
        ['Toggle only matches', function () { bOnly.click(); }],
        ['Collapse full screen', closeExplorer]
      ];
    }
    document.body.appendChild(box);
    syncLevels();
    show('tree');
    if (jumpTo) jump(jumpTo, true); else { renderCrumbs(); renderInspector(); bClose.focus(); }
  }

  // ---- jump to a field: Cmd/Ctrl+Shift+P or Cmd/Ctrl+K -------------------------------------------
  // Fuzzy search over every key, value and path of the JSON you are looking at. Enter jumps to
  // it (opening the full screen if needed). Start with ">" for actions.
  var isMac = /Mac|iP(hone|ad)/.test(navigator.platform || navigator.userAgent);
  var PAL = null;
  var FLAT_MAX = 200000; // fields indexed for search (full bodies can be large)
  function flatten(value, root) {
    var out = [];
    (function walk(v, p) {
      if (out.length >= FLAT_MAX) { out.capped = true; return; }
      var t = typeOf(v);
      if (p.length) {
        var key = p[p.length - 1];
        out.push({ path: p, key: String(key), ps: pathStr(p, root), psl: pathStr(p, root).toLowerCase(), t: t,
          vs: t === 'object' ? '{' + Object.keys(v).length + ' keys}' : t === 'array' ? '[' + v.length + ' items]' : t === 'string' ? '"' + v + '"' : String(v) });
      }
      if (t === 'array') v.forEach(function (x, i) { walk(x, p.concat([i])); });
      else if (t === 'object') Object.keys(v).forEach(function (k) { walk(v[k], p.concat([k])); });
    })(value, []);
    return out;
  }
  // every word must match the key, path or value; key matches rank highest
  function scoreEntry(e, words) {
    var total = 0, kl = e.key.toLowerCase(), vl = e.vs.toLowerCase();
    for (var i = 0; i < words.length; i++) {
      var w = words[i], s = 0;
      if (kl === w) s = 100;
      else if (kl.indexOf(w) === 0) s = 70;
      else if (kl.indexOf(w) !== -1) s = 50;
      else if (e.psl.indexOf(w) !== -1) s = 30;
      else if (vl.indexOf(w) !== -1) s = 20;
      else if (subseq(w, e.psl)) s = 6;
      if (!s) return 0;
      total += s;
    }
    return total - e.path.length * 0.5;
  }
  function subseq(w, s) { var j = 0; for (var i = 0; i < s.length && j < w.length; i++) if (s[i] === w[j]) j++; return j === w.length; }

  function currentJson() {
    if (XP) return XP.palette();
    if (!D.cur) return null;
    var pb = parseBody(D.cur.raw);
    if (pb.kind === 'text') return null;
    var cur = D.cur;
    return {
      value: pb.value, root: rootName(cur.what),
      jump: function (p) { openExplorer(cur.raw, cur.what, cur.ctx, p); },
      cmds: [['Open full screen', function () { openExplorer(cur.raw, cur.what, cur.ctx); }], ['Copy the whole ' + cur.what, function () { copyText(pretty(cur.raw), cur.what); }]]
    };
  }
  function closePalette() {
    if (!PAL) return;
    var back = PAL.back;
    PAL.el.remove(); PAL = null;
    if (back && back.focus && document.contains(back)) back.focus();
  }
  function openPalette() {
    if (PAL) { PAL.input.focus(); PAL.input.select(); return; }
    var src = currentJson();
    var input = el('input', 'palin'); input.type = 'text'; input.spellcheck = false; input.autocomplete = 'off';
    input.placeholder = src ? 'Jump to a field: type a key, value or path   ( > for actions )' : 'Open a call with a JSON body first';
    input.setAttribute('aria-label', 'Jump to a field');
    var list = el('div', 'pallist'); list.setAttribute('role', 'listbox');
    var foot = h('div', 'palfoot', [h('span', '', [el('kbd', '', '↑'), el('kbd', '', '↓'), ' choose']), h('span', '', [el('kbd', '', 'Enter'), ' jump']), h('span', '', [el('kbd', '', 'Esc'), ' close']), h('span', '', [el('kbd', '', '>'), ' actions'])]);
    var panel = h('div', 'pal', [h('div', 'palbar', [icon('search', 16), input]), list, foot]);
    panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-label', 'Jump to a field');
    var veil = h('div', 'palveil', [panel]);
    veil.addEventListener('mousedown', function (e) { if (e.target === veil) closePalette(); });
    var entries = src ? flatten(src.value, src.root) : [];
    var results = [], active = 0;
    function run() {
      var q = input.value.trim();
      results = [];
      if (!src) { list.replaceChildren(el('div', 'palempty', 'Select a call or event whose response, request body or payload is JSON.')); return; }
      if (q.charAt(0) === '>') {
        var qq = q.slice(1).trim().toLowerCase();
        src.cmds.forEach(function (c) { if (!qq || c[0].toLowerCase().indexOf(qq) !== -1 || subseq(qq, c[0].toLowerCase())) results.push({ cmd: c }); });
      } else {
        var words = q.toLowerCase().split(/[\s.\[\]"]+/).filter(Boolean);
        if (!words.length) results = entries.slice(0, 60).map(function (e) { return { e: e }; });
        else {
          var scored = [];
          entries.forEach(function (e) { var s = scoreEntry(e, words); if (s > 0) scored.push({ e: e, s: s }); });
          scored.sort(function (a, b) { return b.s - a.s || a.e.path.length - b.e.path.length; });
          results = scored.slice(0, 60);
        }
      }
      active = 0;
      paint();
    }
    function paint() {
      var kids = [];
      results.forEach(function (r, i) {
        var row;
        if (r.cmd) row = h('div', 'palrow cmd', [el('span', 'palt', '>'), el('span', 'palp', r.cmd[0])]);
        else row = h('div', 'palrow', [el('span', 'palt t-' + r.e.t, r.e.t === 'object' ? '{ }' : r.e.t === 'array' ? '[ ]' : r.e.t.slice(0, 3)), h('span', 'palp', [el('span', 'palk', r.e.key), el('span', 'palfull', r.e.ps)]), el('span', 'palv', r.e.vs.length > 60 ? r.e.vs.slice(0, 60) + '…' : r.e.vs)]);
        row.setAttribute('role', 'option');
        if (i === active) { row.classList.add('on'); row.setAttribute('aria-selected', 'true'); }
        row.addEventListener('mousemove', function () { if (active !== i) { active = i; mark(); } });
        row.addEventListener('click', function () { active = i; choose(); });
        kids.push(row);
      });
      if (!kids.length) kids.push(el('div', 'palempty', input.value.trim().charAt(0) === '>' ? 'No matching action.' : 'No field matches. Try part of a key, a value, or a path like rows.order'));
      if (entries.capped) kids.push(el('div', 'palempty', 'Very large body: searching its first ' + FLAT_MAX.toLocaleString() + ' fields.'));
      list.replaceChildren.apply(list, kids);
    }
    function mark() {
      Array.prototype.forEach.call(list.children, function (r, i) { r.classList.toggle('on', i === active); });
      var a = list.children[active]; if (a && a.scrollIntoView) a.scrollIntoView({ block: 'nearest' });
    }
    function choose() {
      var r = results[active];
      if (!r) return;
      closePalette();
      if (r.cmd) r.cmd[1](); else src.jump(r.e.path);
    }
    input.addEventListener('input', run);
    input.addEventListener('keydown', function (e) {
      e.stopPropagation(); // the palette owns the keyboard
      if (e.key === 'ArrowDown') { e.preventDefault(); if (results.length) { active = (active + 1) % results.length; mark(); } }
      else if (e.key === 'ArrowUp') { e.preventDefault(); if (results.length) { active = (active - 1 + results.length) % results.length; mark(); } }
      else if (e.key === 'Enter') { e.preventDefault(); choose(); }
      else if (e.key === 'Escape') { e.preventDefault(); closePalette(); }
    });
    PAL = { el: veil, input: input, back: document.activeElement };
    document.body.appendChild(veil);
    run();
    input.focus();
  }

  // The search word that matched in this body, as the JSON tree shows it (a value, or
  // the value part of key:value).
  function bodyNeedle(ctx, field, text) {
    var w = ctx && S.qWhere && S.qWhere.get(ctx.seq);
    var f = { resBody: 'res', reqBody: 'req', data: 'res' }[field];
    if (!w || !f || w.indexOf(f) === -1) return '';
    var lt = String(text).slice(0, BODY_SCAN).toLowerCase(), terms = parseQuery(q.value.trim().toLowerCase());
    for (var i = 0; i < terms.length; i++) {
      var t = terms[i];
      if (t.f && (QFIELDS[t.f] || []).indexOf(f) === -1) continue;
      var v = t.v;
      if (lt.indexOf(v) === -1 && /[:=]/.test(v)) v = v.split(/[:=]/).pop().replace(/["']/g, '');
      if (v && lt.indexOf(v) !== -1) return v;
    }
    return '';
  }
  function jsonView(raw, what, ctx, field) {
    if (raw == null || raw === '') return el('div', 'none', 'Empty body');
    var text = typeof raw === 'string' ? raw : JSON.stringify(raw);
    var pb = parseBody(raw);
    var isTree = pb.kind !== 'text';
    var p = { ok: isTree, value: pb.value };
    var box = el('div', 'jv'), bar = el('div', 'jbar'), body = el('div');
    box.appendChild(bar); box.appendChild(body);
    var kind = isTree ? (Array.isArray(p.value) ? 'JSON array' : 'JSON object') : 'Text';
    bar.appendChild(h('span', 'jlabel', [el('b', '', kind), '· ' + fmtSize(text.length)]));
    bar.appendChild(el('span', 'sp'));
    function showRaw() { body.replaceChildren(el('pre', 'raw', p.ok ? JSON.stringify(p.value, null, 2) : text)); }

    if (isTree) {
      var tree = el('div', 'jt');
      tree.appendChild(jsonNode(undefined, p.value, 0, true));
      var fi = el('input'); fi.type = 'search'; fi.placeholder = 'Find in body'; fi.spellcheck = false;
      var fc = el('span');
      var find = h('label', 'find', [icon('search', 13), fi, fc]);
      var bTree, bRaw, bExp, bCol;
      bTree = btn('on', ['Tree'], function () { bTree.className = 'on'; bRaw.className = ''; bExp.disabled = bCol.disabled = false; find.classList.remove('off'); body.replaceChildren(tree); });
      bRaw = btn('', ['Raw'], function () { bRaw.className = 'on'; bTree.className = ''; bExp.disabled = bCol.disabled = true; find.classList.add('off'); showRaw(); });
      var expandAll = function () { var n, g = 0; while ((n = tree.querySelector('details.jn:not([open])')) && g++ < 5000) { n.open = true; n._fill(); } };
      bExp = btn('btn sm icon', [icon('expand', 14), el('span', 'sr', 'Expand all')], expandAll);
      bExp.title = 'Expand all';
      bCol = btn('btn sm icon', [icon('collapse', 14), el('span', 'sr', 'Collapse all')], function () {
        tree.querySelectorAll('details.jn').forEach(function (n, i) { if (i > 0) n.open = false; });
      });
      bCol.title = 'Collapse all';
      var hits = [], cur = -1, ft = null;
      function go(i) {
        if (!hits.length) return;
        if (cur >= 0) hits[cur].classList.remove('cur');
        cur = (i + hits.length) % hits.length;
        hits[cur].classList.add('cur');
        hits[cur].scrollIntoView({ block: 'center' });
        fc.textContent = (cur + 1) + ' / ' + hits.length;
      }
      function runFind() {
        tree.querySelectorAll('.hit').forEach(function (n) { n.classList.remove('hit', 'cur'); });
        hits = []; cur = -1;
        var needle = fi.value.trim().toLowerCase();
        if (!needle) { fc.textContent = ''; return; }
        expandAll();
        hits = Array.prototype.filter.call(tree.querySelectorAll('.jkey,.js,.jnum,.jbool,.jnull,.jmask'), function (n) { return n.textContent.toLowerCase().indexOf(needle) !== -1; });
        hits.forEach(function (n) { n.classList.add('hit'); });
        if (hits.length) go(0); else fc.textContent = 'No matches';
      }
      fi.addEventListener('input', function () { clearTimeout(ft); ft = setTimeout(runFind, 120); });
      fi.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') { e.preventDefault(); go(cur + (e.shiftKey ? -1 : 1)); }
        else if (e.key === 'Escape') { e.stopPropagation(); fi.value = ''; runFind(); fi.blur(); }
      });
      bar.appendChild(find);
      bar.appendChild(h('div', 'seg', [bTree, bRaw]));
      bar.appendChild(bExp); bar.appendChild(bCol);
      body.replaceChildren(tree);
      // The list search matched inside this body: find it here too.
      var need = bodyNeedle(ctx, field, text);
      if (need) { fi.value = need; setTimeout(runFind, 0); }
    } else {
      showRaw();
    }
    var partial = /trimmed on device|\[body omitted|… \[\+\d+ chars\]/.test(text) || pb.kind === 'repaired';
    var bCopy = btn('btn sm', [icon('copy', 13), 'Copy'], function () {
      copyText(isTree ? JSON.stringify(p.value, null, 2) : text, what || 'body', partial ? ' Note: it was trimmed on the device, so it is not the full body.' : '');
    });
    bCopy.title = 'Copy the whole ' + (what || 'body') + (isTree ? ' as formatted JSON' : '');
    bar.appendChild(bCopy);
    if (isTree) {
      D.cur = { raw: raw, what: what || 'body', ctx: ctx };
      var bFull = btn('btn sm icon', [icon('maximize', 14), el('span', 'sr', 'Full screen')], function () { openExplorer(raw, what || 'body', ctx); });
      bFull.title = 'Full screen: inspect paths, jump to any field (F, or ' + (isMac ? '⌘K' : 'Ctrl+K') + ' to search)';
      bar.appendChild(bFull);
    }
    var note = function (msg) { box.appendChild(h('div', 'note', [icon('info', 13), msg])); };
    if (pb.kind === 'repaired') note('The response is cut-off JSON, so this shows its complete part.');
    if (pb.kind === 'decoded') note('The server sent JSON encoded as a string; it is shown decoded.');
    if (pb.prefix) note('Text before the JSON was hidden: ' + (pb.prefix.length > 160 ? pb.prefix.slice(0, 160) + '…' : pb.prefix));
    if (isTree && text.indexOf('(trimmed on device)') !== -1) note('Large response: long arrays, strings or objects were trimmed on the device to fit 20,000 characters. The structure is intact.');
    if (text === '[body omitted: too large]') note('Omitted on the device: the body was too large to send.');
    return box;
  }

  function kvTable(pairs) {
    if (!pairs.length) return el('div', 'none', 'None');
    var t = el('div', 'kvt');
    pairs.forEach(function (p) {
      t.appendChild(el('span', 'k', p[0]));
      var v = el('span', 'v');
      if (p[1] === MASK) { var m = el('span', 'jmask', MASK); m.title = 'Masked on device'; v.appendChild(m); }
      else v.textContent = String(p[1]);
      t.appendChild(v);
    });
    return t;
  }
  function queryPairs(url) {
    var i = url.indexOf('?');
    if (i < 0) return [];
    var dec = function (s) { try { return decodeURIComponent(s.replace(/\+/g, ' ')); } catch (e) { return s; } };
    return url.slice(i + 1).split('#')[0].split('&').filter(Boolean).map(function (part) {
      var j = part.indexOf('=');
      return j < 0 ? [dec(part), ''] : [dec(part.slice(0, j)), dec(part.slice(j + 1))];
    });
  }

  // ---- detail pane ------------------------------------------------------------------
  function metric(label, ic, value, cls) {
    return h('div', 'metric', [h('div', 'l', [icon(ic, 11), label]), el('div', 'v' + (cls ? ' ' + cls : ''), value)]);
  }
  function seqTexts(c) {
    var si = SEQ.get(c.seq);
    if (!si) return [fmtTime(c.ts), ''];
    var pl = POLL.get(c.seq);
    if (pl) return ['#' + si.n + ' of ' + si.g.calls.length + ' · +' + si.offset + ' ms',
      'Polling every ' + fmtEvery(pl.every) + (pl.late ? ', late (' + fmtEvery(pl.late) + ')' : '') + ' · ' + fmtTime(c.ts)];
    return ['#' + si.n + ' of ' + si.g.calls.length + ' · +' + si.offset + ' ms',
      (si.parallelWith ? 'Parallel with #' + si.parallelWith : 'Sequential') + ' · ' + fmtTime(c.ts)];
  }
  function seqMetric(c) {
    var t = seqTexts(c);
    var m = metric('Sequence', 'activity', t[0]);
    m.querySelector('.v').id = 'seqV';
    var sub = el('div', 'msub', t[1]); sub.id = 'seqS';
    m.appendChild(sub);
    m.title = 'Order this call started in, within its round of calls on this screen';
    return m;
  }
  // ---- copy as cURL / payload (built locally, goes only to your clipboard) ----------------
  function shq(v) { return "'" + String(v).replace(/'/g, "'\\''") + "'"; }
  var PARTIAL = /trimmed on device|\[body omitted|\[non-text body|\[binary \d|… \[\+\d+ chars\]/;
  // FormData bodies arrive as {"__formData":[{name,value}|{name,file:{name,type,size,uri}}]}
  function formOf(c) {
    if (!c.reqBody || String(c.reqBody).indexOf('"__formData"') === -1) return null;
    try { var j = JSON.parse(c.reqBody); return j && Array.isArray(j.__formData) ? j.__formData : null; } catch (e) { return null; }
  }
  function formPairs(form) {
    return form.map(function (f) {
      if (!f.file) return [f.name, String(f.value)];
      var d = f.file;
      return [f.name, 'file: ' + (d.name || 'unnamed') + (d.type ? ' (' + d.type + ')' : '') + (d.size != null ? ', ' + fmtSize(d.size) : '') + (d.uri ? '  ' + d.uri : '')];
    });
  }
  function toCurl(c) {
    var m = String(c.method || 'GET').toUpperCase();
    var form = formOf(c);
    var body = !form && c.reqBody != null && c.reqBody !== '' ? String(c.reqBody) : '';
    var parts = ['curl'];
    if (m !== 'GET' || body || form) parts.push('-X ' + shq(m)); // quoted: the method comes from the app
    parts.push(shq(c.url));
    Object.keys(c.reqHeaders || {}).forEach(function (k) {
      if (/^(content-length|host)$/i.test(k)) return; // curl sets these itself
      if (form && /^content-type$/i.test(k)) return; // -F sets multipart with its boundary
      parts.push('-H ' + shq(k + ': ' + c.reqHeaders[k]));
    });
    if (body) parts.push('--data-raw ' + shq(body));
    if (form) form.forEach(function (f) {
      // React Native sends FormData as multipart. Files point at ./<name>: put the file there.
      // The name comes from the app: keep only the base name (no ../ out of the folder) and drop
      // characters curl's -F reads as separators.
      if (f.file) {
        var fn = String(f.file.name || '').replace(/^.*[\\/]/, '').replace(/[;,"]/g, '_') || 'file';
        var ft = /^[\w.+-]+\/[\w.+-]+$/.test(String(f.file.type || '')) ? ';type=' + f.file.type : '';
        parts.push('-F ' + shq(f.name + '=@./' + fn + ft));
      }
      else parts.push('--form-string ' + shq(f.name + '=' + f.value));
    });
    return parts.join(' \\\n  ');
  }
  function copyWarn(c) {
    var w = [];
    if (c.masked) w.push('values were masked on the device (***)');
    if (c.type === 'api' && PARTIAL.test(String(c.reqBody || ''))) w.push('the request body is incomplete');
    var fm = c.type === 'api' ? formOf(c) : null;
    if (fm && fm.some(function (f) { return f.file; })) w.push('file fields read ./<file name>, put the file there first');
    if (c.type === 'ev' && PARTIAL.test(String(c.data || ''))) w.push('the payload is incomplete');
    return w.length ? ' Note: ' + w.join(' and ') + '.' : '';
  }
  function writeClipboard(text, done) {
    var fallback = function () {
      var ta = el('textarea'); ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      var okc = false; try { okc = document.execCommand('copy'); } catch (e) {}
      ta.remove(); done(okc);
    };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(function () { done(true); }, fallback);
    else fallback();
  }
  function copyText(text, what, note) {
    writeClipboard(String(text), function (okc) {
      toast(okc ? 'Copied ' + what + ' (' + fmtSize(String(text).length) + ').' + (note || '') : 'Could not copy. Click in the page and try again.', true);
    });
  }
  function pretty(raw) {
    if (raw == null || raw === '') return '';
    var pb = parseBody(raw);
    return pb.kind !== 'text' ? JSON.stringify(pb.value, null, 2) : String(raw);
  }
  function asValue(raw) {
    if (raw == null || raw === '') return null;
    var pb = parseBody(raw);
    return pb.kind !== 'text' ? pb.value : String(raw);
  }
  // A section title with a Copy button on the right: sectionTitle('Request headers', () => text, 'headers')
  function sectionTitle(title, getText, what) {
    var b = btn('subcopy', [icon('copy', 12), 'Copy'], function () { copyText(getText(), what); });
    b.title = 'Copy ' + what;
    return h('div', 'sub', [title, b]);
  }
  function linesOf(pairs, sep) { return pairs.map(function (p) { return p[0] + sep + p[1]; }).join('\n'); }
  // Everything about one call or event, as one JSON block (for a ticket or a backend dev).
  function copyAll(c) {
    var o;
    if (c.type === 'ev') {
      o = { kind: kindOf(c).name, action: c.action, name: c.name || undefined, source: c.label || undefined, screen: c.screen, time: new Date(c.ts).toISOString(), error: c.error || undefined, payload: asValue(c.data) };
    } else {
      var form = formOf(c);
      o = { method: c.method, url: c.url, status: c.status || 'network error', durationMs: c.ms, screen: c.screen, startedAt: new Date(c.ts).toISOString(),
        requestHeaders: c.reqHeaders || {}, requestBody: form ? { formData: form } : asValue(c.reqBody), response: asValue(c.resBody), error: c.error || undefined };
    }
    copyText(JSON.stringify(o, null, 2), c.type === 'ev' ? 'the whole event' : 'the whole call', copyWarn(c));
  }
  function copyItem(c) {
    if (!c) return;
    var text, what;
    if (c.type === 'ev') {
      what = 'payload';
      var pb = c.data ? parseBody(c.data) : null;
      text = pb && pb.kind !== 'text' ? JSON.stringify(pb.value, null, 2) : String(c.data || '');
    } else { what = 'cURL'; text = toCurl(c); }
    writeClipboard(text, function (okc) {
      toast(okc ? 'Copied ' + what + '.' + copyWarn(c) : 'Could not copy. Click in the page and try again.', true);
    });
  }
  function copyBtn(c, cls) {
    var b = btn(cls || 'btn sm', [icon('copy', 13), c.type === 'ev' ? 'Copy payload' : 'Copy cURL'], function (ev) { ev.stopPropagation(); copyItem(c); });
    b.title = c.type === 'ev' ? 'Copy the payload as JSON' : 'Copy this request as a cURL command (with its headers and body)';
    return b;
  }

  function evDetail(e, frag, d) {
    var k = kindOf(e), fail = evFail(e);
    var card = el('div', 'dcard');
    card.appendChild(h('div', 'dtop', [
      el('span', 'pill lg k-' + e.kind + (e.kind === 'console' && e.action === 'warn' ? ' lv-warn' : ''), evTag(e)),
      h('span', 'sbadge ' + (fail ? 'bad' : 'ok'), [el('i'), e.action || 'event']),
      h('span', 'dacts', [btn('btn sm', [icon('copy', 13), 'Copy all'], function () { copyAll(e); }), e.data ? copyBtn(e) : null, closeBtn()])
    ]));
    card.appendChild(el('div', 'dhost', k.name + (e.label && e.label !== e.name ? ' · ' + e.label : '')));
    card.appendChild(el('div', 'dpath', e.name || e.action || k.name));
    card.appendChild(h('div', 'metrics', [
      metric('Time', 'clock', fmtTime(e.ts)),
      metric('Payload', 'box', e.data ? fmtSize(String(e.data).length) : 'None'),
      metric('Screen', 'phone', e.screen || 'Unknown'),
      metric('Source', k.icon, e.kind === 'push' ? (e.label || 'Push') : k.name)
    ]));
    if (e.error) card.appendChild(h('div', 'errbox', [icon('alert', 15), el('span', '', e.error)]));
    frag.appendChild(card);
    var pane = el('div');
    pane.style.marginTop = '16px';
    if (e.kind === 'link') {
      var qp = queryPairs(e.label || '');
      if (qp.length) {
        pane.appendChild(sectionTitle('Query parameters', function () { return qp.map(function (p) { return encodeURIComponent(p[0]) + '=' + encodeURIComponent(p[1]); }).join('&'); }, 'query parameters'));
        pane.appendChild(kvTable(qp));
      }
    }
    pane.appendChild(el('div', 'sub', 'Payload'));
    pane.appendChild(e.data ? jsonView(e.data, 'payload', e, 'data') : el('div', 'none', 'No payload'));
    frag.appendChild(pane);
    d.replaceChildren(frag);
    d.scrollTop = 0;
  }
  function renderDetail() {
    var c = S.selected != null ? S.bySeq.get(S.selected) || null : null;
    main.classList.toggle('has-sel', !!c); // phones: the detail opens as a full-screen sheet
    if (c !== D.shown) D.cur = null; // set again by the JSON view this detail renders
    if (c && c !== D.shown && S.qWhere && S.qWhere.has(c.seq) && c.type === 'api') {
      // a search found this call in its body or headers: open that tab
      var w = S.qWhere.get(c.seq);
      if (w.indexOf('res') !== -1) D.tab = 'res';
      else if (w.indexOf('req') !== -1) D.tab = 'req';
      else if (w.indexOf('header') !== -1 && w.indexOf('url') === -1) D.tab = 'hdr';
    }
    if (c === D.shown) {
      // Unchanged call: keep expand/collapse/find state, but refresh its sequence
      // (an earlier-started, slower call may have just arrived).
      if (c && $('seqV')) { var t = seqTexts(c); $('seqV').textContent = t[0]; $('seqS').textContent = t[1]; }
      return;
    }
    D.shown = c;
    var d = $('detail');
    var frag = document.createDocumentFragment();
    if (!c) {
      var e = el('div', 'empty');
      e.appendChild(h('div', 'eicon', [icon('pointer', 26)]));
      e.appendChild(el('h3', '', 'Select a request'));
      e.appendChild(el('p', '', 'Inspect headers, request and response for any call, or ask Claude to open one for you.'));
      e.appendChild(h('div', 'shortcuts', [
        h('span', '', [el('kbd', '', '↑'), el('kbd', '', '↓'), ' navigate']),
        h('span', '', [el('kbd', '', '/'), ' search']),
        h('span', '', [el('kbd', '', 'Esc'), ' reset'])
      ]));
      frag.appendChild(e);
      d.replaceChildren(frag);
      return;
    }
    if (c.type === 'ev') { evDetail(c, frag, d); return; }
    var fail = isFail(c);
    var u = splitUrl(c.url);
    var card = el('div', 'dcard');
    card.appendChild(h('div', 'dtop', [
      methodPill(c.method, 'lg'),
      h('span', 'sbadge ' + (fail ? 'bad' : 'ok'), [el('i'), statusText(c) + (reason(c) ? ' · ' + reason(c) : '')]),
      h('span', 'dacts', [btn('btn sm', [icon('copy', 13), 'Copy all'], function () { copyAll(c); }), copyBtn(c), closeBtn()])
    ]));
    if (u.host) card.appendChild(el('div', 'dhost', u.host));
    var path = h('div', 'dpath', [u.path]);
    if (u.qs) path.appendChild(el('span', 'qs', u.qs));
    path.title = c.url;
    card.appendChild(path);
    card.appendChild(h('div', 'metrics', [
      metric('Duration', 'clock', fmtMs(c.ms), latClass(c.ms || 0)),
      metric('Response', 'box', c.resBody ? fmtSize(String(c.resBody).length) : 'None'),
      metric('Screen', 'phone', c.screen || 'Unknown'),
      seqMetric(c)
    ]));
    if (c.error) card.appendChild(h('div', 'errbox', [icon('alert', 15), el('span', '', c.error)]));
    frag.appendChild(card);

    var headerPairs = Object.keys(c.reqHeaders || {}).map(function (k) { return [k, c.reqHeaders[k]]; });
    var qp = queryPairs(c.url);
    var tabs = el('div', 'tabs');
    [['res', 'Response', null], ['req', 'Request', qp.length || null], ['hdr', 'Headers', headerPairs.length]].forEach(function (t) {
      var b = btn('tab' + (D.tab === t[0] ? ' on' : ''), [t[1]], function () { D.tab = t[0]; D.shown = undefined; renderDetail(); });
      if (t[2] != null) b.appendChild(el('span', 'cnt', String(t[2])));
      tabs.appendChild(b);
    });
    frag.appendChild(tabs);

    var pane = el('div');
    if (D.tab === 'res') {
      pane.appendChild(jsonView(c.resBody, 'response', c, 'resBody'));
    } else if (D.tab === 'req') {
      if (qp.length) {
        pane.appendChild(sectionTitle('Query parameters', function () { return qp.map(function (p) { return encodeURIComponent(p[0]) + '=' + encodeURIComponent(p[1]); }).join('&'); }, 'query parameters'));
        pane.appendChild(kvTable(qp));
      }
      var form = formOf(c);
      if (form) {
        var fp = formPairs(form);
        pane.appendChild(form.length ? sectionTitle('Form fields (multipart)', function () { return linesOf(fp, ': '); }, 'form fields') : el('div', 'sub', 'Form fields (multipart)'));
        pane.appendChild(form.length ? kvTable(fp) : el('div', 'none', 'Empty form'));
      } else {
        pane.appendChild(el('div', 'sub', 'Body'));
        pane.appendChild(jsonView(c.reqBody, 'request body', c, 'reqBody'));
      }
    } else {
      // Request headers as the app sent them (response headers are not captured).
      if (headerPairs.length) pane.appendChild(sectionTitle('Request headers', function () { return linesOf(headerPairs, ': '); }, 'headers'));
      pane.appendChild(kvTable(headerPairs));
    }
    frag.appendChild(pane);
    d.replaceChildren(frag);
    d.scrollTop = 0;
  }

  render();
})();
