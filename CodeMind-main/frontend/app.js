/* CodeMind frontend. Vanilla JS, talks to the FastAPI backend. */
'use strict';

/* ================= helpers ================= */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage unavailable */ } }
};
const push = (map, k, v) => { if (!map.has(k)) map.set(k, []); map.get(k).push(v); };

function toast(message, kind = '') {
  const el = document.createElement('div');
  el.className = 'toast ' + kind;
  el.textContent = message;
  $('#toasts').append(el);
  setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 300); }, kind === 'bad' ? 4500 : 2600);
}

async function copyText(text, label = 'Copied') {
  try { await navigator.clipboard.writeText(text); toast(label); }
  catch { toast('Copy is blocked by the browser', 'bad'); }
}

function download(name, text) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

function countUp(el, to) {
  if (document.documentElement.dataset.motion === 'off') { el.textContent = to.toLocaleString(); return; }
  const t0 = performance.now();
  const step = t => {
    const p = Math.min(1, (t - t0) / 700);
    el.textContent = Math.round(to * (1 - Math.pow(1 - p, 3))).toLocaleString();
    if (p < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

/* ================= preferences ================= */
const THEMES = {
  light: ['#f6f5f2', '#16181d'], dark: ['#0c1016', '#e8ebf0'], nord: ['#2e3440', '#eceff4'],
  dracula: ['#21222c', '#f8f8f2'], solarized: ['#fdf6e3', '#073642'], midnight: ['#000000', '#f2f2f7'], forest: ['#0f1a14', '#e4f0e8']
};
const LIGHT = new Set(['light', 'solarized']);
const ACCENTS = { indigo: '#6366f1', blue: '#2f81f7', teal: '#14b8a6', green: '#22c55e', amber: '#f5a524', rose: '#f43f5e', violet: '#a855f7', orange: '#fb7a2b' };

let prefs = { theme: 'dark', accent: 'indigo', motion: true, size: 'm', api: '', ...store.get('codemind-prefs', {}) };
if (!THEMES[prefs.theme] && prefs.theme !== 'system') prefs.theme = 'dark';
if (!ACCENTS[prefs.accent]) prefs.accent = 'indigo';

const media = matchMedia('(prefers-color-scheme: dark)');
const resolved = () => prefs.theme === 'system' ? (media.matches ? 'dark' : 'light') : prefs.theme;
const apiBase = () => (prefs.api || window.CODEMIND_API ||
  (location.protocol.startsWith('http') && location.port === '8000' ? location.origin : 'http://127.0.0.1:8000')).replace(/\/$/, '');

function applyPrefs() {
  const d = document.documentElement.dataset;
  d.theme = resolved(); d.accent = prefs.accent; d.size = prefs.size;
  if (prefs.motion) delete d.motion; else d.motion = 'off';
  store.set('codemind-prefs', prefs);
  renderSettings();
}
media.addEventListener('change', () => { if (prefs.theme === 'system') applyPrefs(); });
$('#modeBtn').onclick = () => { prefs.theme = LIGHT.has(resolved()) ? 'dark' : 'light'; applyPrefs(); };

function renderSettings() {
  $('#modeChips').innerHTML = ['light', 'dark', 'system'].map(m =>
    `<button class="chip ${(m === 'system' ? prefs.theme === 'system' : prefs.theme !== 'system' && resolved() === m) ? 'sel' : ''}" data-m="${m}">${m}</button>`).join('');
  $('#themeGrid').innerHTML = Object.entries(THEMES).map(([k, [bg, tx]]) =>
    `<button class="theme-card ${k === prefs.theme ? 'sel' : ''}" data-t="${k}" style="--p-bg:${bg};--p-tx:${tx}"><b>${k}</b><span class="dots"><i style="background:${ACCENTS[prefs.accent]}"></i><i style="background:${tx}"></i></span></button>`).join('');
  $('#accentGrid').innerHTML = Object.entries(ACCENTS).map(([k, c]) =>
    `<button class="sw ${k === prefs.accent ? 'sel' : ''}" data-a="${k}" title="${k}" aria-label="${k}" style="background:${c}"></button>`).join('');
  $('#motionSw').setAttribute('aria-checked', String(prefs.motion));
  $('#sizeSeg').innerHTML = [['s', 'Small'], ['m', 'Medium'], ['l', 'Large']].map(([k, l]) => `<button class="${prefs.size === k ? 'sel' : ''}" data-s="${k}">${l}</button>`).join('');
}
$('#view-settings').addEventListener('click', e => {
  const t = e.target.closest('button'); if (!t) return;
  if (t.dataset.m) prefs.theme = t.dataset.m;
  else if (t.dataset.t) prefs.theme = t.dataset.t;
  else if (t.dataset.a) prefs.accent = t.dataset.a;
  else if (t.dataset.s) prefs.size = t.dataset.s;
  else if (t.id === 'motionSw') prefs.motion = !prefs.motion;
  else return;
  applyPrefs();
});
$('#apiUrl').value = prefs.api;
$('#apiSave').onclick = async () => {
  prefs.api = $('#apiUrl').value.trim(); store.set('codemind-prefs', prefs);
  await pollHealth(true); await loadRepos();
};

/* ================= API ================= */
async function api(path, { method = 'POST', body, signal } = {}) {
  let res;
  try {
    res = await fetch(apiBase() + path, {
      method, signal,
      headers: { 'Content-Type': 'application/json' },
      body: method === 'GET' || method === 'DELETE' ? undefined : JSON.stringify(body ?? {})
    });
  } catch (err) {
    if (err.name === 'AbortError') throw err;
    throw new Error(`Cannot reach the CodeMind backend at ${apiBase()}. Is it running?`);
  }
  if (!res.ok) {
    const e = await res.json().catch(() => ({}));
    throw new Error(typeof e.detail === 'string' ? e.detail : `Request failed (${res.status})`);
  }
  return res.json();
}

async function pollHealth(announce = false) {
  const el = $('#health'), label = $('#health span');
  try {
    const h = await api('/health', { method: 'GET' });
    const o = h.ollama || {};
    el.className = 'health ' + (o.available ? 'ok' : 'warn');
    label.textContent = o.available ? `Ready · ${o.name}` : (o.error || 'Ollama unavailable');
    el.title = label.textContent;
    if (announce) toast(o.available ? 'Backend and model are ready' : label.textContent, o.available ? '' : 'bad');
  } catch (err) {
    el.className = 'health bad'; label.textContent = 'Backend offline'; el.title = err.message;
    if (announce) toast(err.message, 'bad');
  }
}
$('#health').onclick = () => pollHealth(true);

/* ================= state ================= */
const S = { repos: [], repoId: null, g: null, chat: [], view: 'repos', recent: store.get('codemind-recent', { impact: [], tests: [] }) };
const symName = n => n.type === 'method' && n.class ? `${n.class}.${n.label}` : n.label;
const repoName = () => S.repos.find(r => r.repo_id === S.repoId)?.name || 'None selected';

function indexGraph(g) {
  const byId = new Map(g.nodes.map(n => [n.id, n]));
  const out = new Map(), inn = new Map(), byLoc = new Map();
  g.edges.forEach(e => { if (e.type === 'calls') { push(out, e.source, e.target); push(inn, e.target, e.source); } });
  g.nodes.forEach(n => byLoc.set(`${n.file}:${n.line}`, n.id));
  const symbols = g.nodes.filter(n => n.type !== 'file');
  const deg = id => (out.get(id)?.length || 0) + (inn.get(id)?.length || 0);
  return { ...g, byId, out, inn, byLoc, symbols, deg };
}

/* ================= navigation ================= */
const TITLES = { repos: 'Repositories', graph: 'Graph explorer', explain: 'Ask the code', impact: 'Blast radius', tests: 'Write tests', debug: 'Debug', settings: 'Settings' };
const VIEWS = Object.keys(TITLES);

function show(view, { push: pushHash = true } = {}) {
  if (!TITLES[view]) view = 'repos';
  S.view = view;
  $$('.view').forEach(v => v.classList.toggle('active', v.id === 'view-' + view));
  $$('.nav').forEach(b => b.classList.toggle('active', b.dataset.view === view));
  $('#viewTitle').textContent = TITLES[view];
  closeRail();
  if (pushHash) history.replaceState(null, '', '#' + view);
  if (view === 'graph') requestAnimationFrame(() => { bigGraph.resume(); });
  if (view === 'explain') requestAnimationFrame(() => { miniGraph.resume(); $('#q').focus(); });
}
$('#nav').onclick = e => { const b = e.target.closest('.nav'); if (b) show(b.dataset.view); };
$('#railSwitch').onclick = () => show('repos');
const closeRail = () => { $('#rail').classList.remove('open'); $('#scrim').classList.remove('show'); };
$('#menuBtn').onclick = () => { $('#rail').classList.toggle('open'); $('#scrim').classList.toggle('show'); };
$('#scrim').onclick = closeRail;

const busy = async (btn, fn) => {
  if (!btn || btn.disabled) return;
  const label = btn.textContent; btn.disabled = true;
  try { await fn(); } catch (err) { if (err.name !== 'AbortError') toast(err.message || 'Something went wrong', 'bad'); }
  finally { btn.disabled = false; btn.textContent = label; }
};

/* ================= interactive graph engine ================= */
class GraphView {
  constructor(el, { mini = false, onSelect = () => {}, onOpen = () => {} } = {}) {
    Object.assign(this, {
      el, mini, onSelect, onOpen, nodes: [], edges: [], adj: new Map(), map: new Map(), sel: null, hover: null,
      alpha: 0, paused: false, raf: 0, view: { x: 0, y: 0, k: 1 }, q: '', needsFit: false,
      types: new Set(['file', 'class', 'function', 'method']), callsOnly: false,
      uid: 'a' + Math.random().toString(36).slice(2, 7)
    });
    el.classList.add('gv');
    el.innerHTML = `<svg class="gsvg" tabindex="0" role="img" aria-label="Interactive code graph"><defs><marker id="${this.uid}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0 0L10 5L0 10z"/></marker></defs><g class="vp"><g class="el"></g><g class="nl"></g></g></svg><div class="gtip" hidden></div><div class="gempty"></div>${mini ? '' : '<div class="zoom"><button data-z="in" aria-label="Zoom in">+</button><button data-z="out" aria-label="Zoom out">−</button></div>'}`;
    this.svg = $('svg', el); this.vp = $('.vp', el); this.tip = $('.gtip', el); this.emptyEl = $('.gempty', el);
    this.bind();
    new ResizeObserver(() => { if (this.nodes.length && this.needsFit && this.size().w) this.fit(); }).observe(el);
    this.setEmpty('No graph yet.');
  }
  size() { const r = this.svg.getBoundingClientRect(); return { w: r.width, h: r.height, l: r.left, t: r.top }; }
  setEmpty(msg) { this.emptyEl.innerHTML = msg ? `<div>${msg}</div>` : ''; this.emptyEl.hidden = !msg; }
  motion() { return document.documentElement.dataset.motion !== 'off'; }

  load(nodes, edges, { cap = 300 } = {}) {
    this.total = nodes.length;
    if (!nodes.length) { this.nodes = []; this.edges = []; this.render(); this.setEmpty(this.emptyMsg || 'No graph data. Only Python files are analysed.'); return; }
    const deg = {};
    edges.forEach(e => { deg[e.source] = (deg[e.source] || 0) + 1; deg[e.target] = (deg[e.target] || 0) + 1; });
    const list = [...nodes].sort((a, b) => (deg[b.id] || 0) - (deg[a.id] || 0)).slice(0, cap);
    this.nodes = list.map((n, i) => {
      const a = i * 2.4, r = 14 * Math.sqrt(i + 1), d = deg[n.id] || 0;
      return { ...n, rank: i, deg: d, x: Math.cos(a) * r * 3, y: Math.sin(a) * r * 3, vx: 0, vy: 0, fx: null, fy: null, r: 5 + Math.min(10, Math.sqrt(d) * 2.2) };
    });
    this.map = new Map(this.nodes.map(n => [n.id, n]));
    const seen = new Set();
    this.edges = edges.filter(e => {
      const k = `${e.source}|${e.target}|${e.type}`;
      if (seen.has(k) || e.source === e.target || !this.map.has(e.source) || !this.map.has(e.target)) return false;
      seen.add(k); return true;
    }).map(e => ({ type: e.type, s: this.map.get(e.source), t: this.map.get(e.target) }));
    this.adj = new Map();
    this.edges.forEach(e => { (this.adj.get(e.s.id) || this.adj.set(e.s.id, new Set()).get(e.s.id)).add(e.t.id); (this.adj.get(e.t.id) || this.adj.set(e.t.id, new Set()).get(e.t.id)).add(e.s.id); });
    this.sel = null; this.setEmpty('');
    this.render(); this.refresh();
    this.alpha = 1; for (let i = 0; i < (this.mini ? 60 : 90); i++) this.step();
    this.draw();
    this.needsFit = true; if (this.size().w) this.fit();
    this.kick(.25);
  }

  render() {
    $('.el', this.el).innerHTML = this.edges.map(e => `<line class="e ${e.type}" ${e.type === 'contains' ? '' : `marker-end="url(#${this.uid})"`}/>`).join('');
    $('.nl', this.el).innerHTML = this.nodes.map((n, i) => `<g class="n t-${n.type}" data-i="${i}"><circle r="${n.r}"/><text x="${n.r + 4}" y="4">${esc(n.label)}</text></g>`).join('');
    this.edgeEls = $$('.e', this.el); this.nodeEls = $$('.n', this.el);
  }

  refresh() {
    const sel = this.sel ? this.map.get(this.sel) : null, nb = sel ? (this.adj.get(sel.id) || new Set()) : null, q = this.q.toLowerCase();
    this.nodes.forEach((n, i) => {
      n.hide = !this.types.has(n.type);
      n.match = !!q && (n.label.toLowerCase().includes(q) || n.file.toLowerCase().includes(q));
      const rel = sel && (n === sel || nb.has(n.id)), g = this.nodeEls[i];
      g.classList.toggle('hide', n.hide);
      g.classList.toggle('dim', !!((sel && !rel) || (q && !n.match)));
      g.classList.toggle('sel', n === sel);
      g.classList.toggle('match', n.match);
      g.classList.toggle('lbl', n.rank < (this.mini ? 14 : 30) || !!rel || n.match || n === this.hover);
    });
    this.edges.forEach((e, i) => {
      const el = this.edgeEls[i], hide = e.s.hide || e.t.hide || (this.callsOnly && e.type === 'contains'), on = sel && (e.s === sel || e.t === sel);
      el.classList.toggle('hide', !!hide); el.classList.toggle('on', !!on && !hide); el.classList.toggle('dim', !!sel && !on);
    });
    this.draw();
  }

  step() {
    const N = this.nodes.filter(n => !n.hide), a = this.alpha;
    for (let i = 0; i < N.length; i++) {
      const p = N[i];
      for (let j = i + 1; j < N.length; j++) {
        const q = N[j]; let dx = q.x - p.x, dy = q.y - p.y, d2 = dx * dx + dy * dy;
        if (d2 > 160000) continue;
        if (d2 < 1) { dx = Math.random() - .5; dy = Math.random() - .5; d2 = 1; }
        const d = Math.sqrt(d2), f = (1800 * a) / Math.max(d2, 120), fx = dx / d * f, fy = dy / d * f;
        p.vx -= fx; p.vy -= fy; q.vx += fx; q.vy += fy;
      }
    }
    this.edges.forEach(e => {
      if (e.s.hide || e.t.hide) return;
      const dx = e.t.x - e.s.x, dy = e.t.y - e.s.y, d = Math.sqrt(dx * dx + dy * dy) || 1;
      const f = (d - (e.type === 'contains' ? 44 : 100)) / d * .05 * a, fx = dx * f, fy = dy * f;
      e.s.vx += fx; e.s.vy += fy; e.t.vx -= fx; e.t.vy -= fy;
    });
    N.forEach(n => {
      n.vx -= n.x * .012 * a; n.vy -= n.y * .012 * a;
      if (n.fx != null) { n.x = n.fx; n.y = n.fy; n.vx = n.vy = 0; return; }
      n.vx *= .8; n.vy *= .8; n.x += n.vx; n.y += n.vy;
    });
    this.alpha *= .975;
  }

  draw() {
    if (!this.edgeEls) return;
    this.edges.forEach((e, i) => {
      const dx = e.t.x - e.s.x, dy = e.t.y - e.s.y, d = Math.sqrt(dx * dx + dy * dy) || 1, k = (e.t.r + 3) / d, el = this.edgeEls[i];
      el.setAttribute('x1', e.s.x.toFixed(1)); el.setAttribute('y1', e.s.y.toFixed(1));
      el.setAttribute('x2', (e.t.x - dx * k).toFixed(1)); el.setAttribute('y2', (e.t.y - dy * k).toFixed(1));
    });
    this.nodes.forEach((n, i) => this.nodeEls[i].setAttribute('transform', `translate(${n.x.toFixed(1)} ${n.y.toFixed(1)})`));
  }

  kick(a = 1) { this.alpha = Math.max(this.alpha, a); if (!this.raf && !this.paused) this.loop(); }
  loop() {
    this.raf = requestAnimationFrame(() => {
      this.raf = 0;
      if (this.paused || !this.el.offsetParent) return;
      this.step(); this.draw();
      if (this.alpha > .015) this.loop();
    });
  }
  resume() { if (!this.nodes.length) return; if (this.needsFit && this.size().w) this.fit(); this.kick(.1); }
  setPaused(p) { this.paused = p; if (!p) this.kick(.3); }
  shuffle() { this.nodes.forEach(n => { n.x += (Math.random() - .5) * 400; n.y += (Math.random() - .5) * 400; }); this.kick(1); }

  applyView() { this.vp.setAttribute('transform', `translate(${this.view.x} ${this.view.y}) scale(${this.view.k})`); }
  tween(to) {
    const from = { ...this.view }, t0 = performance.now(), dur = this.motion() ? 380 : 1;
    const go = t => {
      const p = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - p, 3);
      this.view = { x: from.x + (to.x - from.x) * e, y: from.y + (to.y - from.y) * e, k: from.k + (to.k - from.k) * e };
      this.applyView(); if (p < 1) requestAnimationFrame(go);
    };
    requestAnimationFrame(go);
  }
  fit() {
    const N = this.nodes.filter(n => !n.hide), { w, h } = this.size();
    if (!N.length || !w) return;
    const xs = N.map(n => n.x), ys = N.map(n => n.y), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const k = clamp(Math.min(w / (x1 - x0 + 140), h / (y1 - y0 + 140)), .15, 1.6);
    const to = { k, x: w / 2 - (x0 + x1) / 2 * k, y: h / 2 - (y0 + y1) / 2 * k };
    if (this.needsFit) { this.view = to; this.applyView(); } else this.tween(to);
    this.needsFit = false;
  }
  zoom(f) {
    const { w, h } = this.size(), k0 = this.view.k, k = clamp(k0 * f, .15, 4);
    this.tween({ k, x: w / 2 - (w / 2 - this.view.x) * k / k0, y: h / 2 - (h / 2 - this.view.y) * k / k0 });
  }
  focus(id) {
    const n = this.map.get(id); if (!n) return false;
    this.select(id, false);
    const { w, h } = this.size(), k = Math.max(this.view.k, 1.1);
    this.tween({ k, x: w / 2 - n.x * k, y: h / 2 - n.y * k });
    return true;
  }
  select(id, emit = true) {
    this.sel = id; this.refresh();
    if (emit) this.onSelect(id ? this.map.get(id) : null);
  }
  setFilter({ types, callsOnly, q }) {
    if (types) this.types = types; if (callsOnly != null) this.callsOnly = callsOnly; if (q != null) this.q = q;
    this.refresh(); this.kick(.4);
  }
  world(e) { const s = this.size(); return { x: (e.clientX - s.l - this.view.x) / this.view.k, y: (e.clientY - s.t - this.view.y) / this.view.k }; }
  showTip(e, n) {
    if (!n) { this.tip.hidden = true; return; }
    const s = this.size();
    this.tip.hidden = false;
    this.tip.innerHTML = `${esc(symName(n))}<small>${esc(n.type)} · ${esc(n.file)}:${n.line}</small>`;
    this.tip.style.left = clamp(e.clientX - s.l + 14, 4, s.w - 240) + 'px';
    this.tip.style.top = clamp(e.clientY - s.t + 14, 4, s.h - 56) + 'px';
  }

  bind() {
    const svg = this.svg;
    svg.addEventListener('pointerdown', e => {
      const g = e.target.closest('.n');
      this.drag = { n: g ? this.nodes[+g.dataset.i] : null, sx: e.clientX, sy: e.clientY, vx: this.view.x, vy: this.view.y, moved: false };
      try { svg.setPointerCapture(e.pointerId); } catch { /* synthetic or ended pointer */ }
      this.tip.hidden = true;
    });
    svg.addEventListener('pointermove', e => {
      const d = this.drag;
      if (!d) {
        const g = e.target.closest('.n'), n = g ? this.nodes[+g.dataset.i] : null;
        if (n !== this.hover) { this.hover = n; if (this.nodeEls) this.refresh(); }
        this.showTip(e, n); return;
      }
      if (Math.abs(e.clientX - d.sx) + Math.abs(e.clientY - d.sy) > 3) d.moved = true;
      if (!d.moved) return;
      if (d.n) { const w = this.world(e); d.n.fx = w.x; d.n.fy = w.y; this.kick(.35); }
      else { this.view.x = d.vx + e.clientX - d.sx; this.view.y = d.vy + e.clientY - d.sy; this.applyView(); }
    });
    svg.addEventListener('pointerup', () => {
      const d = this.drag; this.drag = null; if (!d) return;
      if (d.n) { d.n.fx = d.n.fy = null; if (!d.moved) this.select(d.n.id); }
      else if (!d.moved) this.select(null);
    });
    svg.addEventListener('pointerleave', () => { this.tip.hidden = true; if (this.hover) { this.hover = null; this.refresh(); } });
    svg.addEventListener('dblclick', e => { const g = e.target.closest('.n'); if (g) this.onOpen(this.nodes[+g.dataset.i]); });
    svg.addEventListener('wheel', e => {
      e.preventDefault();
      const k0 = this.view.k, k = clamp(k0 * Math.exp(-e.deltaY * .0015), .15, 4), s = this.size(), mx = e.clientX - s.l, my = e.clientY - s.t;
      this.view = { k, x: mx - (mx - this.view.x) * k / k0, y: my - (my - this.view.y) * k / k0 }; this.applyView();
    }, { passive: false });
    svg.addEventListener('keydown', e => {
      if (e.key === 'Escape') this.select(null);
      else if (e.key === '+' || e.key === '=') this.zoom(1.3);
      else if (e.key === '-') this.zoom(1 / 1.3);
      else if (e.key.toLowerCase() === 'f') this.fit();
    });
    this.el.addEventListener('click', e => { const z = e.target.closest('[data-z]'); if (z) this.zoom(z.dataset.z === 'in' ? 1.35 : 1 / 1.35); });
  }
}

/* ================= graph explorer view ================= */
const TYPE_COLOR = { file: 'var(--muted)', class: 'var(--cls)', function: 'var(--accent)', method: 'var(--mth)' };
const bigGraph = new GraphView($('#bigGraph'), { onSelect: n => inspect(n), onOpen: n => n && n.type !== 'file' && analyze(symName(n)) });
const miniGraph = new GraphView($('#miniGraph'), {
  mini: true,
  onSelect: n => {
    $('#miniInfo').innerHTML = n ? `<b>${esc(symName(n))}</b> <span class="mono">${esc(n.file)}:${n.line}</span><br><button class="btn ghost sm" id="miniOpen" data-id="${esc(n.id)}" style="margin-top:8px">Open in graph explorer</button>` : defaultMiniInfo();
  }
});
const defaultMiniInfo = () => 'Ask a question and the files and symbols it used appear here.';
bigGraph.emptyMsg = 'Select a repository to see its graph.';

$('#gTypes').innerHTML = Object.keys(TYPE_COLOR).map(t => `<button class="lg" data-t="${t}" style="--c:${TYPE_COLOR[t]}"><i></i>${t}</button>`).join('');
$('#gTypes').onclick = e => {
  const b = e.target.closest('.lg'); if (!b) return;
  const types = new Set(bigGraph.types);
  types.has(b.dataset.t) ? types.delete(b.dataset.t) : types.add(b.dataset.t);
  b.classList.toggle('off', !types.has(b.dataset.t));
  bigGraph.setFilter({ types });
};
$('#gCalls').onchange = e => bigGraph.setFilter({ callsOnly: e.target.checked });
$('#gCap').onchange = () => renderBigGraph();
$('#gFit').onclick = () => bigGraph.fit();
$('#gShuffle').onclick = () => bigGraph.shuffle();
$('#gPause').onclick = e => { bigGraph.setPaused(!bigGraph.paused); e.target.textContent = bigGraph.paused ? 'Resume' : 'Pause'; };
$('#gSearch').oninput = e => bigGraph.setFilter({ q: e.target.value.trim() });
$('#gSearch').onkeydown = e => {
  if (e.key !== 'Enter') return;
  const hit = bigGraph.nodes.find(n => n.match); if (hit) bigGraph.focus(hit.id), inspect(hit); else toast('No match in the current view');
};

function renderBigGraph() {
  if (!S.g) { bigGraph.load([], []); renderInspector(null); return; }
  bigGraph.load(S.g.nodes, S.g.edges, { cap: +$('#gCap').value });
  bigGraph.setFilter({ types: bigGraph.types, callsOnly: $('#gCalls').checked, q: $('#gSearch').value.trim() });
  renderInspector(null);
}

function inspect(n) { renderInspector(n); }
function renderInspector(n) {
  const el = $('#inspector');
  if (!S.g) { el.innerHTML = '<p class="sub">Select a repository first.</p>'; return; }
  if (!n) {
    const shown = bigGraph.nodes.length;
    const top = [...S.g.symbols].sort((a, b) => S.g.deg(b.id) - S.g.deg(a.id)).slice(0, 6);
    el.innerHTML = `<h3>${esc(repoName())}</h3>
      <p class="sub" style="margin:0">${S.g.nodes.length} nodes · ${S.g.edges.length} edges${shown < S.g.nodes.length ? ` · showing the ${shown} most connected` : ''}</p>
      <div class="nbrs"><h4>Most connected symbols</h4>${top.map(t => `<button class="nbr" data-focus="${esc(t.id)}">${esc(symName(t))}</button>`).join('') || '<span class="sub">None found</span>'}</div>
      <p class="sub" style="margin:0">Click any node to see what calls it and what it calls.</p>`;
    return;
  }
  const g = S.g, callers = (g.inn.get(n.id) || []).map(id => g.byId.get(id)).filter(Boolean), callees = (g.out.get(n.id) || []).map(id => g.byId.get(id)).filter(Boolean);
  const list = (title, arr) => `<div class="nbrs"><h4>${title} (${arr.length})</h4>${arr.slice(0, 12).map(x => `<button class="nbr" data-focus="${esc(x.id)}">${esc(symName(x))}</button>`).join('') || '<span class="sub">None</span>'}${arr.length > 12 ? `<span class="sub">and ${arr.length - 12} more</span>` : ''}</div>`;
  const isFile = n.type === 'file';
  const members = isFile ? g.nodes.filter(m => m.file === n.file && m.type !== 'file').length : 0;
  el.innerHTML = `<div><span class="kind" style="--c:${TYPE_COLOR[n.type]}"><i></i>${esc(n.type)}</span><h3>${esc(symName(n))}</h3></div>
    <div class="loc">${esc(n.file)}:${n.line}</div>
    ${isFile ? `<p class="sub" style="margin:0">Contains ${members} symbol${members === 1 ? '' : 's'}.</p>` : `<div class="acts">
      <button class="btn sm" data-act="impact">Blast radius</button>
      <button class="btn ghost sm" data-act="ask">Explain</button>
      ${n.type !== 'class' ? '<button class="btn ghost sm" data-act="tests">Tests</button>' : ''}</div>
      ${list('Called by', callers)}${list('Calls', callees)}`}
    <button class="btn ghost sm" data-act="copy">Copy path</button>`;
  el.dataset.id = n.id;
}
$('#inspector').addEventListener('click', e => {
  const f = e.target.closest('[data-focus]'), a = e.target.closest('[data-act]');
  if (f) { if (!bigGraph.focus(f.dataset.focus)) toast('Not in the current view. Raise the node limit.'); renderInspector(S.g.byId.get(f.dataset.focus)); return; }
  if (!a) return;
  const n = S.g.byId.get($('#inspector').dataset.id); if (!n) return;
  if (a.dataset.act === 'impact') analyze(symName(n));
  else if (a.dataset.act === 'tests') makeTests(symName(n));
  else if (a.dataset.act === 'ask') { show('explain'); ask(`Explain how ${symName(n)} in ${n.file} works and what depends on it.`); }
  else if (a.dataset.act === 'copy') copyText(`${n.file}:${n.line}`, 'Path copied');
});
$('#miniInfo').addEventListener('click', e => { const b = e.target.closest('#miniOpen'); if (b) openSymbol(b.dataset.id); });

function openSymbol(id) {
  show('graph');
  setTimeout(() => {
    if (bigGraph.focus(id)) renderInspector(S.g.byId.get(id));
    else toast('That node is outside the current graph view. Raise the node limit.');
  }, 60);
}
function openByLocation(file, symbol, line) {
  if (!S.g) return;
  let id = line ? S.g.byLoc.get(`${file}:${line}`) : null;
  if (!id && symbol) { const last = symbol.split('.').pop(); id = S.g.symbols.find(n => n.file === file && n.label === last)?.id; }
  if (!id) id = S.g.nodes.find(n => n.type === 'file' && n.file === file)?.id;
  id ? openSymbol(id) : toast('Could not find that symbol in the graph');
}

/* ================= repositories ================= */
const EXAMPLES = ['https://github.com/pallets/click', 'https://github.com/psf/requests', 'https://github.com/pallets/flask'];
$('#examples').insertAdjacentHTML('beforeend', EXAMPLES.map(u => `<button class="chip mono" data-url="${u}">${u.replace('https://github.com/', '')}</button>`).join(''));
$('#examples').onclick = e => { const c = e.target.closest('[data-url]'); if (c) { $('#repoUrl').value = c.dataset.url; $('#repoUrl').focus(); } };
$('#repoUrl').addEventListener('keydown', e => { if (e.key === 'Enter') $('#indexBtn').click(); });
$('#repoFilter').oninput = renderRepos;

function renderRepos() {
  const q = $('#repoFilter').value.trim().toLowerCase();
  const list = S.repos.filter(r => r.name.toLowerCase().includes(q));
  $('#repoCount').textContent = S.repos.length ? `(${S.repos.length})` : '';
  if (!list.length) {
    $('#repoList').innerHTML = S.repos.length
      ? `<div class="empty-state"><h3>No match</h3>Nothing is called “${esc(q)}”.</div>`
      : `<div class="empty-state"><h3>No repositories yet</h3>Paste a GitHub URL above, or pick one of the examples, to build your first graph.<br><button class="btn" id="emptyTry">Use ${EXAMPLES[0].replace('https://github.com/', '')}</button></div>`;
    return;
  }
  $('#repoList').innerHTML = list.map(r => `<article class="repo ${r.repo_id === S.repoId ? 'sel' : ''}" data-id="${esc(r.repo_id)}">
    <div class="repo-top"><b>${esc(r.name)}</b>${r.repo_id === S.repoId ? '<span class="badge">active</span>' : ''}</div>
    <div class="stats"><div><strong data-n="${r.files}">0</strong><span>files</span></div><div><strong data-n="${r.symbols}">0</strong><span>symbols</span></div><div><strong data-n="${r.edges}">0</strong><span>edges</span></div></div>
    <div class="repo-act"><button class="btn sm" data-go="graph">Explore graph</button><button class="btn ghost sm" data-go="explain">Ask</button><button class="btn ghost sm" data-del>Delete</button></div>
  </article>`).join('');
  $$('#repoList [data-n]').forEach(el => countUp(el, +el.dataset.n));
}
$('#repoList').addEventListener('click', async e => {
  if (e.target.closest('#emptyTry')) { $('#repoUrl').value = EXAMPLES[0]; $('#indexBtn').click(); return; }
  const card = e.target.closest('.repo'); if (!card) return;
  const id = card.dataset.id, del = e.target.closest('[data-del]'), go = e.target.closest('[data-go]');
  if (del) {
    if (!del.dataset.sure) { del.dataset.sure = 1; del.textContent = 'Really delete?'; del.classList.add('stop'); setTimeout(() => { if (del.isConnected) { delete del.dataset.sure; del.textContent = 'Delete'; del.classList.remove('stop'); } }, 3000); return; }
    del.disabled = true;
    try { await api(`/repos/${encodeURIComponent(id)}`, { method: 'DELETE' }); S.repos = S.repos.filter(r => r.repo_id !== id); store.set('codemind-chat-' + id, []);
      if (id === S.repoId) await selectRepo(S.repos.at(-1)?.repo_id ?? null); renderRepos(); toast('Repository deleted'); }
    catch (err) { del.disabled = false; toast(err.message, 'bad'); }
    return;
  }
  await selectRepo(id);
  if (go) show(go.dataset.go);
});

async function selectRepo(id) {
  S.repoId = id; store.set('codemind-active', id);
  $('#activeRepo').textContent = repoName();
  S.g = null; renderRepos(); refreshSuggestions();
  if (!id) { renderBigGraph(); miniGraph.load([], []); loadChat(); return; }
  bigGraph.setEmpty('Loading graph…');
  try { S.g = indexGraph(await api(`/repos/${encodeURIComponent(id)}/graph`, { method: 'GET' })); }
  catch (err) { toast(err.message, 'bad'); bigGraph.setEmpty('Could not load the graph.'); return; }
  $('#symList').innerHTML = S.g.symbols.slice(0, 800).map(n => `<option value="${esc(symName(n))}">`).join('');
  renderBigGraph(); miniGraph.load([], []); $('#miniInfo').innerHTML = defaultMiniInfo(); loadChat(); refreshSuggestions();
}

async function loadRepos() {
  $('#repoList').innerHTML = '<div class="skel"></div><div class="skel"></div><div class="skel"></div>';
  try {
    S.repos = (await api('/repos', { method: 'GET' })).repos || [];
    const saved = store.get('codemind-active', null);
    await selectRepo(S.repos.find(r => r.repo_id === saved)?.repo_id ?? S.repos.at(-1)?.repo_id ?? null);
  } catch (err) { S.repos = []; renderRepos(); toast(err.message, 'bad'); }
}

let stageTimers = [];
function setStage(i) { $$('#stages li').forEach((li, j) => { li.classList.toggle('done', j < i); li.classList.toggle('now', j === i); }); }
$('#indexBtn').onclick = e => busy(e.currentTarget, async () => {
  const url = $('#repoUrl').value.trim();
  if (!/^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/?$/.test(url)) { toast('Enter a URL like https://github.com/owner/repository', 'bad'); $('#repoUrl').focus(); return; }
  e.currentTarget.textContent = 'Indexing…';
  $('#stages').classList.remove('hidden'); $('#stageHint').classList.remove('hidden'); setStage(0);
  stageTimers = [setTimeout(() => setStage(1), 5000), setTimeout(() => setStage(2), 12000)];
  try {
    const r = await api('/repos', { body: { url } });
    stageTimers.forEach(clearTimeout); setStage(3); setTimeout(() => setStage(4), 350);
    S.repos = S.repos.filter(x => x.repo_id !== r.repo_id).concat({ repo_id: r.repo_id, name: r.name, files: r.files, symbols: r.symbols, edges: r.edges });
    $('#repoUrl').value = '';
    await selectRepo(r.repo_id);
    toast(`Indexed ${r.name}: ${r.symbols} symbols, ${r.edges} edges`);
    setTimeout(() => show('graph'), 500);
  } finally {
    stageTimers.forEach(clearTimeout);
    setTimeout(() => { $('#stages').classList.add('hidden'); $('#stageHint').classList.add('hidden'); }, 1200);
  }
});

/* ================= ask the code (chat) ================= */
const chat = { busy: false, ctl: null };
const chatKey = () => 'codemind-chat-' + S.repoId;
const saveChat = () => S.repoId && store.set(chatKey(), S.chat.slice(-40).map(({ role, text, cites, cited, error }) => ({ role, text, cites, cited, error })));
function loadChat() { S.chat = S.repoId ? store.get(chatKey(), []) : []; renderChat(); }

function formatAnswer(text) {
  return String(text ?? '').split(/```[\w+-]*\n?/).map((part, i) => i % 2
    ? `<pre>${esc(part.trimEnd())}</pre>`
    : esc(part).replace(/`([^`\n]+)`/g, '<code>$1</code>').replace(/\*\*([^*\n]+)\*\*/g, '<b>$1</b>').replace(/\[(S\d+)\]/g, '<sup class="ref">$1</sup>').replace(/\n/g, '<br>')).join('');
}

function suggestions() {
  const base = ['Give me an overview of this repository', 'Where does the program start?', 'How are errors handled?'];
  const top = S.g ? [...S.g.symbols].filter(n => n.type !== 'class').sort((a, b) => S.g.deg(b.id) - S.g.deg(a.id)).slice(0, 2) : [];
  return top.map(n => `How does ${symName(n)} work?`).concat(base).slice(0, 5);
}
function refreshSuggestions() { $('#chatSub').textContent = S.repoId ? `Asking about ${repoName()}` : 'Select a repository to begin.'; }

function msgHTML(m, i, last) {
  if (m.role === 'user') return `<div class="msg user">${esc(m.text)}</div>`;
  const body = m.error ? `${m.text ? formatAnswer(m.text) + '<br>' : ''}<span class="err">${esc(m.error)}</span>` : m.text ? formatAnswer(m.text) : '<span class="typing"><i></i><i></i><i></i></span>';
  const cites = (m.cites || []).map(c => `<button class="cite" data-file="${esc(c.file)}" data-sym="${esc(c.symbol)}" data-line="${c.start_line}" title="Open in graph explorer">${esc(c.id)} · ${esc(c.file)}:${c.start_line}-${c.end_line}</button>`).join('');
  return `<div class="msg bot" data-i="${i}"><div class="body">${body}</div>${cites ? `<div class="cites">${cites}</div>` : ''}${m.cited === false && m.cites?.length ? '<p class="hint">The model did not cite sources. These are the snippets it was given.</p>' : ''}
    ${m.text && !(chat.busy && last) ? `<div class="macts"><button class="mb" data-copy="${i}">Copy</button>${last ? '<button class="mb" data-regen>Regenerate</button>' : ''}</div>` : ''}</div>`;
}
function renderChat() {
  const box = $('#msgs');
  if (!S.repoId) { box.innerHTML = '<div class="welcome"><h3>Pick a repository first</h3><p>CodeMind answers from the code it has indexed.</p><div class="chips"><button class="chip" data-nav="repos">Choose a repository</button></div></div>'; return; }
  if (!S.chat.length) {
    box.innerHTML = `<div class="welcome"><h3>What do you want to understand?</h3><p>Answers cite the exact files and lines they came from.</p><div class="chips">${suggestions().map(s => `<button class="chip" data-ask="${esc(s)}">${esc(s)}</button>`).join('')}</div></div>`; return;
  }
  box.innerHTML = S.chat.map((m, i) => msgHTML(m, i, i === S.chat.length - 1)).join('');
  box.scrollTop = box.scrollHeight;
}
$('#msgs').addEventListener('click', e => {
  const c = e.target.closest('.cite'), a = e.target.closest('[data-ask]'), cp = e.target.closest('[data-copy]'), rg = e.target.closest('[data-regen]'), nv = e.target.closest('[data-nav]');
  if (c) openByLocation(c.dataset.file, c.dataset.sym, +c.dataset.line);
  else if (a) ask(a.dataset.ask);
  else if (cp) copyText(S.chat[+cp.dataset.copy].text);
  else if (rg && !chat.busy) { const q = S.chat.at(-2)?.text; S.chat.splice(-2, 2); if (q) ask(q); }
  else if (nv) show(nv.dataset.nav);
});

async function streamExplain(body, onEvent, signal) {
  let res;
  try { res = await fetch(apiBase() + '/explain/stream', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal }); }
  catch (err) { if (err.name === 'AbortError') throw err; throw new Error(`Cannot reach the CodeMind backend at ${apiBase()}. Is it running?`); }
  if (!res.ok) { const e = await res.json().catch(() => ({})); throw new Error(e.detail || `Request failed (${res.status})`); }
  const reader = res.body.getReader(), dec = new TextDecoder(); let buf = '';
  for (;;) {
    const { value, done } = await reader.read(); if (done) break;
    buf += dec.decode(value, { stream: true });
    let nl; while ((nl = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, nl).trim(); buf = buf.slice(nl + 1); if (line) onEvent(JSON.parse(line)); }
  }
  if (buf.trim()) onEvent(JSON.parse(buf));
}

function setChatBusy(b) {
  chat.busy = b;
  const btn = $('#askBtn'); btn.textContent = b ? 'Stop' : 'Ask'; btn.classList.toggle('stop', b);
}
function autosize() { const q = $('#q'); q.style.height = 'auto'; q.style.height = Math.min(q.scrollHeight, 140) + 'px'; }

async function ask(text) {
  const q = (typeof text === 'string' ? text : $('#q').value).trim();
  if (!q || chat.busy) return;
  if (!S.repoId) { toast('Select a repository first'); show('repos'); return; }
  show('explain');
  $('#q').value = ''; autosize();
  const bot = { role: 'bot', text: '', cites: [] };
  S.chat.push({ role: 'user', text: q }, bot);
  setChatBusy(true); chat.ctl = new AbortController(); renderChat();
  try {
    await streamExplain({ repo_id: S.repoId, query: q }, ev => {
      if (ev.type === 'token') {
        bot.text += ev.text;
        const body = $('#msgs .msg.bot:last-child .body'); if (body) body.innerHTML = formatAnswer(bot.text);
        const box = $('#msgs'); box.scrollTop = box.scrollHeight;
      } else if (ev.type === 'error') throw new Error(ev.detail);
      else if (ev.type === 'done') {
        bot.text = ev.answer; bot.cites = ev.citations || []; bot.cited = ev.cited_by_model;
        miniGraph.load(ev.nodes || [], ev.edges || [], { cap: 60 });
        $('#miniInfo').innerHTML = bot.cites.length ? `Used <b>${bot.cites.length}</b> snippet${bot.cites.length === 1 ? '' : 's'}. Click a node to inspect it.` : defaultMiniInfo();
      }
    }, chat.ctl.signal);
  } catch (err) {
    if (err.name !== 'AbortError') { bot.error = err.message; toast(err.message, 'bad'); }
    else if (!bot.text) bot.error = 'Stopped.';
  } finally { setChatBusy(false); saveChat(); renderChat(); miniGraph.resume(); }
}
$('#askBtn').onclick = () => chat.busy ? chat.ctl.abort() : ask();
$('#q').addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); ask(); } });
$('#q').addEventListener('input', autosize);
$('#clearChat').onclick = () => { if (chat.busy) chat.ctl.abort(); S.chat = []; saveChat(); renderChat(); toast('Chat cleared'); };

/* ================= impact analysis ================= */
function recentChips(kind, el) {
  const r = S.recent[kind];
  el.innerHTML = r.length ? '<span class="lbl">Recent:</span>' + r.map(s => `<button class="chip mono" data-sym="${esc(s)}">${esc(s)}</button>`).join('') : '';
}
function remember(kind, sym) {
  S.recent[kind] = [sym, ...S.recent[kind].filter(s => s !== sym)].slice(0, 6);
  store.set('codemind-recent', S.recent); recentChips('impact', $('#impactChips')); recentChips('tests', $('#testChips'));
}
$('#impactChips').onclick = e => { const c = e.target.closest('[data-sym]'); if (c) analyze(c.dataset.sym); };
$('#testChips').onclick = e => { const c = e.target.closest('[data-sym]'); if (c) makeTests(c.dataset.sym); };

const riskOf = n => n === 0 ? ['none', 'No dependents found'] : n <= 3 ? ['low', 'Low risk'] : n <= 10 ? ['med', 'Medium risk'] : ['high', 'High risk'];

async function analyze(symbol) {
  if (!S.repoId) { toast('Select a repository first'); show('repos'); return; }
  symbol = (symbol ?? $('#fnName').value).trim();
  if (!symbol) { toast('Enter a function, method or class name'); return; }
  show('impact'); $('#fnName').value = symbol;
  const btn = $('#impactBtn');
  await busy(btn, async () => {
    btn.textContent = 'Analyzing…';
    $('#impactOut').innerHTML = '<div class="skel"></div>';
    let r;
    try { r = await api('/impact', { body: { repo_id: S.repoId, symbol } }); }
    catch (err) { $('#impactOut').innerHTML = `<div class="placeholder"><h3>Nothing to show</h3>${esc(err.message)}</div>`; throw err; }
    remember('impact', symbol);
    const [cls, label] = riskOf(r.total_affected);
    const nodeFor = it => S.g?.byLoc.get(`${it.file}:${it.line}`);
    const row = it => `<button class="imp" data-open="${esc(nodeFor(it) || '')}" title="${esc(it.file)}:${it.line}"><span>${esc(it.n)}</span><div class="bar"><i style="width:${Math.max(12, 100 - it.d * 22)}%"></i></div><small>distance ${it.d}</small></button>`;
    const where = it => `<button class="imp" data-open="${esc(nodeFor(it) || '')}"><span>${esc(it.n)}</span><span></span><small>${esc(it.file)}:${it.line}</small></button>`;
    const aff = r.affected || [], pos = r.possible_callers || [], dep = r.depends_on || [], tests = r.tests || [], byName = r.tests_by_name || [];
    const none = t => `<p class="sub">${t}</p>`;
    $('#impactOut').innerHTML = `<div class="card">
      <h2>${esc(symbol)}</h2>
      <div class="risk"><div class="gauge ${cls}"><i></i><i></i><i></i></div><b>${label}</b><span class="sub" style="margin:0">${r.total_affected} dependent${r.total_affected === 1 ? '' : 's'}</span></div>
      <p>${esc(r.summary)}</p>
      ${(r.defined_in || []).length ? `<p class="sub">Defined in ${r.defined_in.map(d => `<code>${esc(d)}</code>`).join(' ')}${r.defined_in.length > 1 ? '. Several definitions share this name, so results are combined.' : ''}</p>` : ''}
      <div class="tabs" role="tablist">
        <button class="tab sel" data-tab="0">Affected<span>${aff.length}</span></button>
        <button class="tab" data-tab="1">Possible callers<span>${pos.length}</span></button>
        <button class="tab" data-tab="2">Depends on<span>${dep.length}</span></button>
        <button class="tab" data-tab="3">Tests to re-run<span>${tests.length + byName.length}</span></button>
      </div>
      <div class="panel sel">${aff.map(row).join('') || none('Nothing calls this symbol in the analysed files.')}${r.total_affected > aff.length ? none(`Showing ${aff.length} of ${r.total_affected}.`) : ''}</div>
      <div class="panel">${pos.length ? none('Same name, but the analysis could not tie these calls to one definition. Check them by hand.') + pos.map(where).join('') : none('No ambiguous calls.')}</div>
      <div class="panel">${dep.map(row).join('') || none('This symbol calls nothing that CodeMind can resolve.')}</div>
      <div class="panel">${tests.length || byName.length ? `${tests.map(t => `<span class="pill">${esc(t)}</span>`).join('')}${byName.length ? none('These only mention the name:') + byName.map(t => `<span class="pill warn">${esc(t)}</span>`).join('') : ''}<div class="row-r"><span></span><button class="btn ghost sm" data-copytests="${esc(tests.concat(byName).join(' '))}">Copy pytest command</button></div>` : none('No tests in this repository reach this symbol.')}</div>
    </div>`;
  });
}
$('#impactBtn').onclick = () => analyze();
$('#fnName').addEventListener('keydown', e => { if (e.key === 'Enter') analyze(); });
$('#impactOut').addEventListener('click', e => {
  const t = e.target.closest('.tab'), o = e.target.closest('[data-open]'), c = e.target.closest('[data-copytests]');
  if (t) { $$('#impactOut .tab').forEach(x => x.classList.toggle('sel', x === t)); $$('#impactOut .panel').forEach((p, i) => p.classList.toggle('sel', i === +t.dataset.tab)); }
  else if (c) copyText('pytest ' + c.dataset.copytests, 'Command copied');
  else if (o) o.dataset.open ? openSymbol(o.dataset.open) : toast('That location is not a node in the graph');
});

/* ================= test generation ================= */
function codeBlock(code, name, kind = '') {
  const lines = String(code).split('\n').map(l => `<span>${esc(l) || ' '}</span>`).join('');
  return `<div class="code"><div class="code-bar"><span>${esc(name)}</span><button class="mb" data-copycode>Copy</button>${kind === 'test' ? '<button class="mb" data-dl>Download</button>' : ''}</div><pre>${lines}</pre></div>`;
}
async function makeTests(symbol) {
  if (!S.repoId) { toast('Select a repository first'); show('repos'); return; }
  symbol = (symbol ?? $('#testFn').value).trim();
  if (!symbol) { toast('Enter a function name'); return; }
  show('tests'); $('#testFn').value = symbol;
  const btn = $('#testBtn');
  await busy(btn, async () => {
    btn.textContent = 'Generating…';
    $('#testOut').innerHTML = '<div class="placeholder"><h3>Writing tests…</h3>A local model can take a minute.</div>';
    let r;
    try { r = await api('/tests', { body: { repo_id: S.repoId, symbol } }); }
    catch (err) { $('#testOut').innerHTML = `<div class="placeholder"><h3>Could not generate tests</h3>${esc(err.message)}</div>`; throw err; }
    remember('tests', symbol);
    $('#testOut').innerHTML = `<div class="card"><h2>Tests for ${esc(r.symbol)}</h2>
      <div><span class="pill">${esc(r.file)}:${r.line}</span><span class="pill warn">Not executed. Run with pytest and review.</span>${r.ambiguous ? '<span class="pill warn">Several definitions share this name. The first was used.</span>' : ''}</div>
      <div style="margin-top:12px">${codeBlock(r.code, `test_${r.symbol.replace(/\W+/g, '_').replace(/^_|_$/g, '')}.py`, 'test')}</div>
      <div class="row-r"><span></span><button class="btn ghost sm" data-regen-tests="${esc(symbol)}">Generate another version</button></div></div>`;
  });
}
$('#testBtn').onclick = () => makeTests();
$('#testFn').addEventListener('keydown', e => { if (e.key === 'Enter') makeTests(); });
document.addEventListener('click', e => {
  const cc = e.target.closest('[data-copycode]'), dl = e.target.closest('[data-dl]'), rg = e.target.closest('[data-regen-tests]');
  const code = cc || dl ? [...e.target.closest('.code').querySelectorAll('pre>span')].map(s => s.textContent).join('\n') : '';
  if (cc) copyText(code);
  else if (dl) download($('.code-bar span', e.target.closest('.code')).textContent, code + '\n');
  else if (rg) makeTests(rg.dataset.regenTests);
});

/* ================= debug ================= */
const PRESETS = {
  'None is not subscriptable': ['def get_user(users, uid):\n    for u in users:\n        if u["id"] == uid:\n            return u\n    return None\n\ndef greet(users, uid):\n    user = get_user(users, uid)\n    return "Hello " + user["name"]', "TypeError: 'NoneType' object is not subscriptable"],
  'Index out of range': ['def last_word(text):\n    words = text.split()\n    return words[len(words)]', 'IndexError: list index out of range'],
  'Missing key': ['def total(order):\n    return order["price"] * order["qty"] + order["tax"]\n\nprint(total({"price": 5, "qty": 2}))', "KeyError: 'tax'"]
};
$('#dbgPresets').insertAdjacentHTML('beforeend', Object.keys(PRESETS).map(k => `<button class="chip" data-p="${esc(k)}">${esc(k)}</button>`).join(''));
$('#dbgPresets').onclick = e => { const c = e.target.closest('[data-p]'); if (c) { [$('#dbgCode').value, $('#dbgErr').value] = PRESETS[c.dataset.p]; $('#dbgOut').innerHTML = ''; placeholderDbg(); } };
const placeholderDbg = () => { if (!$('#dbgOut').innerHTML.trim()) $('#dbgOut').innerHTML = '<div class="placeholder"><h3>Root cause and patch appear here</h3>Pick an example or paste your own code and error.</div>'; };
[$('#dbgCode').value, $('#dbgErr').value] = PRESETS['None is not subscriptable']; placeholderDbg();

function diffLines(a, b) {
  const n = a.length, m = b.length, dp = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const out = []; let i = 0, j = 0;
  while (i < n && j < m) { if (a[i] === b[j]) { out.push({ t: ' ', s: a[i] }); i++; j++; } else if (dp[i + 1][j] >= dp[i][j + 1]) out.push({ t: '-', s: a[i++] }); else out.push({ t: '+', s: b[j++] }); }
  while (i < n) out.push({ t: '-', s: a[i++] }); while (j < m) out.push({ t: '+', s: b[j++] });
  return out;
}
const dbg = { result: null, mode: 'split' };
function renderDiff() {
  const r = dbg.result; if (!r) return;
  const d = diffLines(r.original, r.patched), span = (x, c = '') => `<span class="${c}">${esc(x) || ' '}</span>`;
  const body = dbg.mode === 'unified'
    ? `<div class="code"><div class="code-bar"><span>Changes</span></div><pre>${d.map(x => span((x.t === ' ' ? '  ' : x.t + ' ') + x.s, x.t === '+' ? 'add' : x.t === '-' ? 'del' : '')).join('')}</pre></div>`
    : `<div class="cols"><div class="code"><div class="code-bar"><span>Original</span></div><pre>${d.filter(x => x.t !== '+').map(x => span(x.s, x.t === '-' ? 'del' : '')).join('')}</pre></div>
       <div class="code"><div class="code-bar"><span>Suggested patch</span><button class="mb" data-copycode>Copy</button></div><pre>${d.filter(x => x.t !== '-').map(x => span(x.s, x.t === '+' ? 'add' : '')).join('')}</pre></div></div>`;
  $('#diffBox').innerHTML = body;
  $$('#dbgOut [data-mode]').forEach(b => b.classList.toggle('sel', b.dataset.mode === dbg.mode));
}
async function runDebug() {
  const code = $('#dbgCode').value, error = $('#dbgErr').value;
  if (!code.trim() || !error.trim()) { toast('Enter both the code and the error message'); return; }
  await busy($('#dbgBtn'), async () => {
    $('#dbgBtn').textContent = 'Analyzing…';
    $('#dbgOut').innerHTML = '<div class="placeholder"><h3>Reading the traceback…</h3>A local model can take a minute.</div>';
    let r;
    try { r = await api('/debug', { body: { code, error } }); } catch (err) { $('#dbgOut').innerHTML = ''; placeholderDbg(); throw err; }
    dbg.result = r;
    const sx = r.syntax_ok === true ? '<span class="pill ok">Syntax check passed</span>' : r.syntax_ok === false ? '<span class="pill bad">Syntax check failed</span>' : '<span class="pill">Syntax check not available</span>';
    $('#dbgOut').innerHTML = `<div class="card"><h2>Root cause</h2><p style="margin-top:8px">${formatAnswer(r.root_cause)}</p>
      <div>${sx}<span class="pill warn">AI suggestion, not executed</span>${r.changed ? '' : '<span class="pill warn">No change proposed</span>'}</div>
      <div class="row-r"><div class="seg"><button data-mode="split">Side by side</button><button data-mode="unified">Unified</button></div>
      <div class="acts"><button class="btn ghost sm" data-use>Use patched code as input</button></div></div></div><div id="diffBox"></div>`;
    renderDiff();
  });
}
$('#dbgBtn').onclick = runDebug;
$('#view-debug').addEventListener('keydown', e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); runDebug(); } });
$('#dbgOut').addEventListener('click', e => {
  const m = e.target.closest('[data-mode]'), u = e.target.closest('[data-use]');
  if (m) { dbg.mode = m.dataset.mode; renderDiff(); }
  else if (u && dbg.result) { $('#dbgCode').value = dbg.result.patched.join('\n'); toast('Patched code is now the input'); }
});

/* ================= command palette ================= */
const pal = { items: [], on: 0 };
function paletteItems() {
  const items = VIEWS.map((v, i) => ({ label: `Go to ${TITLES[v]}`, hint: `Key ${i + 1}`, run: () => show(v) }));
  items.push({ label: 'Toggle light and dark mode', hint: 'Appearance', run: () => $('#modeBtn').click() });
  Object.keys(THEMES).forEach(t => items.push({ label: `Theme: ${t}`, hint: 'Appearance', run: () => { prefs.theme = t; applyPrefs(); } }));
  Object.keys(ACCENTS).forEach(a => items.push({ label: `Accent: ${a}`, hint: 'Appearance', run: () => { prefs.accent = a; applyPrefs(); } }));
  items.push({ label: 'Fit graph to screen', hint: 'Graph', run: () => { show('graph'); setTimeout(() => bigGraph.fit(), 80); } });
  items.push({ label: 'Clear chat', hint: 'Ask the code', run: () => $('#clearChat').click() });
  items.push({ label: 'Check backend status', hint: 'System', run: () => pollHealth(true) });
  S.repos.forEach(r => items.push({ label: `Open repository: ${r.name}`, hint: `${r.files} files`, run: async () => { await selectRepo(r.repo_id); show('graph'); } }));
  (S.g?.symbols || []).slice().sort((a, b) => S.g.deg(b.id) - S.g.deg(a.id)).slice(0, 300).forEach(n => items.push({ label: `Symbol: ${symName(n)}`, hint: `${n.file}:${n.line}`, run: () => openSymbol(n.id) }));
  return items;
}
function fuzzy(q, s) {
  q = q.toLowerCase(); s = s.toLowerCase(); let i = 0, score = 0, last = -2;
  for (let j = 0; j < s.length && i < q.length; j++) if (s[j] === q[i]) { score += j === last + 1 ? 3 : 1; last = j; i++; }
  return i === q.length ? score - s.length * .01 : -1;
}
function renderPalette() {
  const q = $('#palIn').value.trim();
  const ranked = (q ? pal.items.map(it => [fuzzy(q, it.label), it]).filter(x => x[0] >= 0).sort((a, b) => b[0] - a[0]).map(x => x[1]) : pal.items).slice(0, 40);
  pal.shown = ranked; pal.on = clamp(pal.on, 0, Math.max(0, ranked.length - 1));
  $('#palList').innerHTML = ranked.length ? ranked.map((it, i) => `<li role="option" data-i="${i}" class="${i === pal.on ? 'on' : ''}"><span>${esc(it.label)}</span><small>${esc(it.hint)}</small></li>`).join('') : '<li class="none">Nothing matches. Try a view, theme or symbol name.</li>';
  $('#palList .on')?.scrollIntoView({ block: 'nearest' });
}
function openPalette() { pal.items = paletteItems(); pal.on = 0; $('#pal').hidden = false; $('#palIn').value = ''; renderPalette(); $('#palIn').focus(); }
function closePalette() { $('#pal').hidden = true; }
function runPalette(i) { const it = pal.shown[i]; if (!it) return; closePalette(); it.run(); }
$('#palBtn').onclick = openPalette;
$('#palIn').oninput = () => { pal.on = 0; renderPalette(); };
$('#palIn').onkeydown = e => {
  if (e.key === 'ArrowDown') { pal.on = Math.min(pal.on + 1, pal.shown.length - 1); renderPalette(); e.preventDefault(); }
  else if (e.key === 'ArrowUp') { pal.on = Math.max(pal.on - 1, 0); renderPalette(); e.preventDefault(); }
  else if (e.key === 'Enter') runPalette(pal.on);
};
$('#palList').onclick = e => { const li = e.target.closest('li[data-i]'); if (li) runPalette(+li.dataset.i); };
$('#pal').onmousedown = e => { if (e.target === $('#pal')) closePalette(); };

/* ================= keyboard shortcuts ================= */
document.addEventListener('keydown', e => {
  const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName);
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); $('#pal').hidden ? openPalette() : closePalette(); return; }
  if (e.key === 'Escape') { closePalette(); closeRail(); return; }
  if (typing || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === '/') { e.preventDefault(); show('explain'); $('#q').focus(); }
  else if (/^[1-7]$/.test(e.key)) show(VIEWS[+e.key - 1]);
});
window.addEventListener('hashchange', () => show(location.hash.slice(1), { push: false }));

/* ================= init ================= */
applyPrefs();
recentChips('impact', $('#impactChips')); recentChips('tests', $('#testChips'));
show(location.hash.slice(1) || 'repos', { push: false });
renderChat(); refreshSuggestions();
pollHealth(); setInterval(pollHealth, 20000);
loadRepos();
