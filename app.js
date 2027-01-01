// HEXED — user interface. Rules: engine.js. Sync: net.js. Sound: sound.js. Motion values: ui-anim.js (M). Tile art: tiles.js.
// The screen is driven by the engine log: each phone keeps a count of events already shown and animates only new
// ones, in order, with the same timing on both phones. Face-down kinds are never put in the page.
import { computeState, KINDS, RULES_SHORT } from './engine.js';
import { createSync, newRoomCode } from './net.js';
import { sfx, unlock, haptic, isMuted, setMuted } from './sound.js';
import { M, reduced, applyMotionVars, wait, anim, rect, fly, spring, countUp } from './ui-anim.js';
import { tileArt, chipHTML, glyph } from './tiles.js';
import { TOUR_BOARD, TOUR_BOT, TOUR_STEPS, createOverlay } from './tour.js';

applyMotionVars();
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const app = $('#app');

const JUMP_EVENTS = 6;            // more new events than this at once (reload, reconnect): jump to the end state
const AWAY_GRACE_MS = 9000;       // not motion: how long a silent rival counts as "still loading"
const STATUS_POLL_MS = 2000;
const POLL_MS = 50;
const EMOTES = ['Nice', 'Hmm\u2026', 'Lucky', 'Oops', 'I saw that', 'GG'];
const ALIASES = ['Jackal', 'Scarab', 'Ibis', 'Cobra', 'Falcon', 'Lynx', 'Moth', 'Viper', 'Raven', 'Wren', 'Otter', 'Heron'];
const NAME_KEY = 'hexed:name', TOUR_FLAG = 'hexed:tourDone';
const POWER_NAME = { peek: 'Torch', swap: 'Mirror', steal: 'Hand' };
const POWER_KIND = { peek: 'torch', swap: 'mirror', steal: 'hand' };
const POWER_LABEL = { peek: 'Pick 2', swap: 'Pick 2 to swap', steal: 'Take a pair' };
const KIND_ORDER = ['crown', 'goblet', 'coin', 'torch', 'mirror', 'hand', 'amulet', 'seal', 'hex'];
const wideMQ = matchMedia('(min-width: 900px) and (min-aspect-ratio: 5/4)');

const store = (s) => ({ get: k => { try { return s.getItem(k); } catch { return null; } }, set: (k, v) => { try { s.setItem(k, v); } catch {} } });
const LS = store(globalThis.localStorage), SS = store(globalThis.sessionStorage);
const cleanName = s => String(s || '').replace(/\s+/g, ' ').trim().slice(0, 14);
const escapeHTML = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function defaultName() {
  let n = cleanName(LS.get(NAME_KEY));
  if (!n) { n = ALIASES[Math.floor(Math.random() * ALIASES.length)]; LS.set(NAME_KEY, n); }
  return n;
}
const sum = list => list.reduce((s, p) => s + p.pts, 0);

document.addEventListener('pointerdown', () => unlock(), { capture: true });

// ---------- sound toggle ----------
const SVG_ON = '<svg viewBox="0 0 24 24"><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/></svg>';
const SVG_OFF = '<svg viewBox="0 0 24 24"><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M16 9.5l5 5M21 9.5l-5 5"/></svg>';
function renderMute() {
  const b = $('#muteBtn');
  b.innerHTML = isMuted() ? SVG_OFF : SVG_ON;
  b.setAttribute('aria-label', isMuted() ? 'Sound off' : 'Sound on');
  b.setAttribute('aria-pressed', String(!isMuted()));
}
$('#muteBtn').addEventListener('click', () => { setMuted(!isMuted()); renderMute(); sfx.select(); });
renderMute();

// ---------- routing ----------
function parseHash() {
  const h = new URLSearchParams(location.hash.slice(1));
  const room = (h.get('r') || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
  const seat = Number(h.get('s'));
  return room && (seat === 1 || seat === 2) ? { room, seat } : null;
}
window.addEventListener('hashchange', () => location.reload());

// ---------- landing ----------
function showLanding() {
  app.dataset.screen = 'landing';
  const inp = $('#nameInput');
  inp.value = defaultName();
  $('#landForm').onsubmit = e => {
    e.preventDefault();
    LS.set(NAME_KEY, cleanName(inp.value) || defaultName());
    const room = newRoomCode();
    history.replaceState(null, '', `#r=${room}&s=1`);
    sfx.select(); haptic('select');
    startGame(room, 1);
  };
  heroIntro();
}

// One short story on arrival (not a loop): two crowns pair up, then a hex flares and hides again.
async function heroIntro() {
  const kinds = ['goblet', 'crown', 'coin', 'hex', 'torch', 'crown'];
  const hero = $('#landHero');
  hero.innerHTML = kinds.map(() => '<div class="tile"><span class="tile-in"><span class="face back"></span><span class="face front"></span></span></div>').join('');
  const t = $$('.tile', hero);
  const up = i => { const f = t[i].querySelector('.front'); f.innerHTML = tileArt(kinds[i]); f.dataset.kind = kinds[i]; t[i].classList.add('up'); };
  const still = () => app.dataset.screen === 'landing';
  if (reduced()) { up(1); up(5); return; }
  await wait(M.intro); if (!still()) return; up(1); sfx.flip(1);
  await wait(M.intro); if (!still()) return; up(5); sfx.flip(2);
  await wait(M.flip); t[1].classList.add('snap'); t[5].classList.add('snap'); sfx.match(1);
  await wait(M.intro * 2); if (!still()) return; up(3);
  await wait(M.flip); t[3].classList.add('hexed');
  await wait(M.hexHold); t[3].classList.remove('up', 'hexed');
  await wait(M.flip); t[3].querySelector('.front').innerHTML = '';
}

// ---------- game context ----------
let G = null;

function newCtx(extra) {
  return {
    t0: Date.now(), status: { connected: false }, shownTable: false, hold: false, tour: null,
    disp: null, view: null, shown: 0, running: false, pending: false, queued: false, sent: false,
    pick: [], tiles: [], cols: 6, scoreShown: [null, null], endKey: '', overCache: null, result: '',
    lastEmote: 0, lastEmoteAt: 0, ...extra,
  };
}

function startGame(room, seat) {
  const ctx = newCtx({ room, seat, me: seat - 1, them: 2 - seat, lastEmote: Number(SS.get(`hexed:${room}:${seat}:emote`) || 0) });
  G = ctx;
  if (!window.mqtt) console.warn('mqtt library missing');
  ctx.sync = createSync({
    mqtt: window.mqtt, room, seat,
    onChange: schedule,
    onStatus: s => { ctx.status = s; renderStatus(); schedule(); },
  });
  setInterval(() => { renderStatus(); if (G && !G.shownTable) schedule(); }, STATUS_POLL_MS);
  schedule();
}

function schedule() {
  if (!G || G.queued) return;
  G.queued = true;
  const g = G;                                           // the tour swaps G: clear the flag on the context that asked
  requestAnimationFrame(() => { g.queued = false; if (g === G) update(); });
}

const myName = () => cleanName(G.sync.mine.name) || defaultName();
const theirName = () => cleanName(G.sync.theirs.name) || 'Rival';
const who = i => (i === G.me ? 'You' : escapeHTML(theirName()));
const plateOf = i => (i === G.me ? $('#plateMe') : $('#plateThem'));

function compute() {
  const { mine, theirs } = G.sync;
  const am = Array.isArray(mine.acts) ? mine.acts : [], at = Array.isArray(theirs.acts) ? theirs.acts : [];
  const [a1, a2] = G.seat === 1 ? [am, at] : [at, am];
  if (G.tour) return computeState('tour', a1, a2, 0, { board: TOUR_BOARD });
  const m = mine.match | 0;
  return computeState(`${G.room}:${m}`, a1, a2, m % 2);
}

function update() {
  if (!G) return;
  if (G.running) { G.pending = true; return; }
  G.pending = false;
  const { sync } = G;
  if (!G.tour && sync.ready && !sync.mine.name) { sync.update({ name: defaultName() }); return; }
  if (G.hold) return;                                    // seat-2 first-visit offer is showing
  if (!G.shownTable) {
    if (sync.theirs.seq > 0 || sync.peerOnline) enterTable();
    else { renderLobby(); return; }
  }
  handleEmote(sync.theirs.emote);
  renderNames();
  const mm = sync.mine.match | 0, tm = sync.theirs.match | 0;
  if (!G.tour && mm !== tm) { G.sent = false; showOver(G.overCache, true); updateCanAct(); return; }
  const st = compute();
  G.sent = false;
  if (!G.disp || G.disp.seed !== st.seed || !G.view) { newGame(st); return; }
  const fresh = st.log.length - G.shown;
  if (fresh > JUMP_EVENTS) { G.shown = st.log.length; restRender(st); return; }
  if (fresh > 0) { runQueue(); return; }
  restRender(st);
}

function enterTable() {
  G.shownTable = true;
  app.dataset.screen = 'table';
}

function newGame(st) {
  hideOver(); closeSheets(); hideEmotes();
  G.shown = st.log.length; G.pick = []; G.scoreShown = [null, null]; G.endKey = '';
  buildBoard(st.board.length);
  restRender(st);
  if (st.log.length === 0) dealIn();
}

const viewFrom = st => ({
  up: new Map(st.phase === 'flip2' && st.A >= 0 ? [[st.A, st.board[st.A]]] : []),
  gone: st.gone.slice(), haul: st.haul.slice(), banks: [st.banks[0].slice(), st.banks[1].slice()],
  amulets: st.amulets.slice(), actor: st.phase === 'over' ? -1 : st.actor,
});

/** The settled picture of the state: everything from the engine's truth, no animation. */
function restRender(st) {
  G.disp = st;
  G.view = viewFrom(st);
  if (st.phase !== 'power' || st.actor !== G.me) G.pick = [];
  app.dataset.phase = st.phase;
  app.dataset.actor = st.phase === 'over' ? '' : st.actor === G.me ? 'me' : 'them';
  app.dataset.turn = st.turnNo; app.dataset.power = st.power || ''; app.dataset.shown = G.shown;
  $('#gameLabel').textContent = G.tour ? 'Practice' : `Game ${(G.sync.mine.match | 0) + 1}`;
  paintBoard();
  renderPlates();
  let line = lastTurnLine(st.log);
  if (st.phase === 'power' && st.actor !== G.me) line = `${glyph(POWER_KIND[st.power])}${escapeHTML(theirName())} \u00b7 ${POWER_NAME[st.power]}`;
  if (st.phase === 'over') line = 'Game over';
  setResult(line);
  syncPower(st);
  if (st.phase === 'over' && !G.tour) { G.overCache = st; showOver(st, false); } else hideOver();
  updateCanAct();
}

// ---------- the animation queue ----------
async function runQueue() {
  const g = G;
  g.running = true; app.dataset.busy = '1'; updateCanAct();
  try {
    for (;;) {
      if (g !== G) return;
      const st = compute();
      if (st.seed !== g.disp.seed || g.shown >= st.log.length) break;
      const ev = st.log[g.shown++];
      app.dataset.shown = g.shown;
      await playEvent(ev, st);
    }
  } catch (e) { console.error(e); }
  finally {
    g.running = false;
    if (g === G) { delete app.dataset.busy; update(); }
  }
}

async function playEvent(ev, st) {
  const v = G.view, T = G.tiles, mine = ev.actor === G.me;
  switch (ev.t) {
    case 'flip': {
      v.up.set(ev.at, ev.kind);
      showFace(ev.at, ev.kind);
      sfx.flip(ev.which); if (mine) haptic('tick');
      announce(`${who(ev.actor)} flipped ${KINDS[ev.kind].name}`);
      return wait(M.flip);
    }
    case 'match': {
      const [a, b] = ev.at;
      T[a].classList.add('snap'); T[b].classList.add('snap');
      sfx.match(ev.chain); if (mine) haptic('snap');
      await wait(M.matchHold);
      const fromA = rect(T[a]), fromB = rect(T[b]);
      v.actor = ev.actor;
      v.haul.push({ kind: ev.kind, pts: ev.pts, chain: ev.chain - 1, at: ev.at, by: ev.actor });
      for (const i of [a, b]) { v.up.delete(i); v.gone[i] = true; T[i].classList.remove('snap', 'up'); clearFront(T[i]); paintTile(i); }
      renderPlates(); renderTray(true);
      const to = lastChipRect();
      await Promise.all([fly(flyFace(ev.kind), fromA, to), fly(flyFace(ev.kind), fromB, to, { delay: M.flyStagger })]);
      revealLastChip();
      floatNum(`+${ev.pts}`, $('#haulPts'), mine ? 'good' : 'them');
      announce(`Match. ${KINDS[ev.kind].name}, ${ev.pts}`);
      return;
    }
    case 'miss': {
      sfx.miss();
      announce('No match');
      await wait(M.missHold);
      for (const i of ev.at) { v.up.delete(i); hideFace(i); }
      return wait(M.flip);
    }
    case 'hex': {
      const lost = sum(v.haul);
      T[ev.at].classList.add('hexed');
      $('#board').classList.add('cursed');
      sfx.hex(); if (mine) haptic('alarm');
      if (v.haul.length) { dropChips(); floatNum(`\u2212${lost}`, $('#haulPts'), 'bad'); }
      announce(`Hex. ${who(ev.actor)} lost ${lost}`);
      await wait(M.hexHold);
      $('#board').classList.remove('cursed');
      v.haul = []; renderTray();
      for (const i of [ev.at, ev.other]) if (i >= 0) { v.up.delete(i); hideFace(i); }
      return wait(M.flip);
    }
    case 'shielded': {
      T[ev.at].classList.add('shielded');
      const am = plateOf(ev.actor).querySelector('.pl-amulet');
      if (!am.hidden && !reduced()) anim(am, [{ transform: 'scale(1)', opacity: 1 }, { transform: 'scale(1.7)', opacity: 0 }], { duration: M.shieldHold, easing: M.easeOut, fill: 'none' });
      sfx.shield(); if (mine) haptic('snap');
      announce('Amulet. The hex is harmless');
      await wait(M.shieldHold);
      v.amulets[ev.actor] = Math.max(0, v.amulets[ev.actor] - 1);
      renderPlates();
      v.up.delete(ev.at); hideFace(ev.at);
      return wait(M.flip);
    }
    case 'power': return playPower(ev, mine);
    case 'turnEnd': {
      if (ev.reason !== 'hex' && v.haul.length) await bankHaul(ev.actor);
      v.haul = [];
      v.actor = 1 - ev.actor;
      setResult(lastTurnLine(st.log.slice(0, G.shown)));
      app.dataset.actor = v.actor === G.me ? 'me' : 'them';
      renderPlates(); renderTray();
      if (v.actor === G.me) sfx.turn();
      return wait(M.turnSlide);
    }
    case 'over': {
      if (v.haul.length) await bankHaul(ev.actor);
      v.actor = -1; renderPlates();
      return wait(M.overDelay);
    }
    default: return undefined;                            // 'continue', 'invalid'
  }
}

async function playPower(ev, mine) {
  const v = G.view, T = G.tiles;
  if (ev.skipped) return;
  if (ev.power === 'shield') {
    v.amulets[ev.actor]++;
    renderPlates();
    const am = plateOf(ev.actor).querySelector('.pl-amulet');
    if (!reduced()) anim(am, [{ transform: 'scale(.3)', opacity: 0 }, { transform: 'scale(1)', opacity: 1 }], { duration: M.chipIn, easing: M.easePunch, fill: 'none' });
    sfx.shield();
    return wait(M.chipIn);
  }
  if (ev.power === 'seal') { announce('Seal. Banked'); return bankHaul(ev.actor); }
  if (ev.power === 'peek') {
    const [x, y] = ev.at;
    sfx.torch();
    if (mine && ev.kinds) {                               // only the actor ever sees what the torch shows
      showFace(x, ev.kinds[0], 'peek'); showFace(y, ev.kinds[1], 'peek');
      await wait(M.flip + M.peekHold);
      hideFace(x); hideFace(y);
    } else {
      announce(`${theirName()} used the Torch`);
      T[x].classList.add('glow'); T[y].classList.add('glow');
      await wait(M.flip + M.peekHold);
      T[x].classList.remove('glow'); T[y].classList.remove('glow');
    }
    return wait(M.flip);
  }
  if (ev.power === 'swap') {
    sfx.swap();
    announce('Mirror. Two tiles swapped');
    return swapTiles(ev.at[0], ev.at[1]);
  }
  if (ev.power === 'steal' && ev.pair) {
    const bank = v.banks[1 - ev.actor];
    const j = bank.findIndex(p => p.kind === ev.pair.kind && String(p.at) === String(ev.pair.at));
    const src = plateOf(1 - ev.actor);
    const chip = $$('.pl-bank .chip', src)[Math.max(0, $$('.pl-bank .chip', src).length - (bank.length - j))];
    const from = rect(j >= 0 && chip ? chip : src.querySelector('[data-score]'));
    if (j >= 0) bank.splice(j, 1);
    v.haul.push({ ...ev.pair, stolen: true }); v.actor = ev.actor;
    renderPlates(); renderTray(true);
    sfx.steal(); if (mine) haptic('snap');
    announce(`${who(ev.actor)} took ${KINDS[ev.pair.kind].name}`);
    await fly(flyFace(ev.pair.kind), { left: from.left, top: from.top, width: Math.max(from.width, 28), height: Math.max(from.height, 28) }, lastChipRect(), { dur: M.fly * 1.3, arc: 40 });
    revealLastChip();
  }
}

async function swapTiles(a, b) {
  const A = G.tiles[a], B = G.tiles[b];
  const ra = rect(A), rb = rect(B);
  const dx = rb.left - ra.left, dy = rb.top - ra.top;
  A.classList.add('lift', 'swapping'); B.classList.add('lift', 'swapping');
  if (reduced()) {
    const f = [{ opacity: 1 }, { opacity: 0.25 }, { opacity: 1 }];
    await Promise.all([anim(A, f, { duration: M.swap, fill: 'none' }), anim(B, f, { duration: M.swap, fill: 'none' })]);
  } else {
    const path = (x, y, s) => [{ translate: '0 0', scale: 1 }, { translate: `${x / 2}px ${y / 2 - s}px`, scale: 1.14, offset: 0.5 }, { translate: `${x}px ${y}px`, scale: 1 }];
    const lift = Math.min(18, ra.height * 0.3);
    await Promise.all([anim(A, path(dx, dy, lift), { duration: M.swap, easing: M.ease, fill: 'none' }), anim(B, path(-dx, -dy, -lift), { duration: M.swap, easing: M.ease, fill: 'none' })]);
  }
  A.classList.remove('lift', 'swapping'); B.classList.remove('lift', 'swapping');
}

async function bankHaul(actor) {
  const v = G.view, haul = v.haul;
  if (!haul.length) return;
  const chips = $$('#haulChips .chip');
  const tr = rect(plateOf(actor).querySelector('[data-score]'));
  const to = { left: tr.left + tr.width / 2 - 14, top: tr.top + tr.height / 2 - 14, width: 28, height: 28 };
  sfx.bank(haul.length); if (actor === G.me) haptic('bank');
  const flights = chips.map((c, k) => fly(flyFace(c.dataset.kind), rect(c), to, { dur: M.bankFly, delay: k * M.bankStagger, fade: true }));
  chips.forEach(c => { c.style.visibility = 'hidden'; });
  await Promise.all(flights);
  v.banks[actor].push(...haul); v.haul = [];
  renderPlates(); renderTray();
}

function dropChips() {
  $$('#haulChips .chip').forEach((c, k) => {
    const frames = reduced() ? [{ opacity: 1 }, { opacity: 0 }]
      : [{ transform: 'none', opacity: 1 }, { transform: `translateY(34px) rotate(${k % 2 ? 24 : -20}deg) scale(.8)`, opacity: 0 }];
    anim(c, frames, { duration: M.fall, delay: k * M.bankStagger, easing: M.easeIn });
  });
}

// ---------- board ----------
function buildBoard(n) {
  const cols = Math.round(Math.sqrt(n));
  const b = $('#board');
  b.dataset.cols = cols; b.style.setProperty('--cols', cols);
  b.innerHTML = Array.from({ length: n }, (_, i) => `<button class="tile" type="button" data-i="${i}"><span class="tile-in"><span class="face back"></span><span class="face front"></span></span></button>`).join('');
  G.tiles = $$('.tile', b); G.cols = cols;
}

function label(i) {
  const el = G.tiles[i]; if (!el) return;
  const k = G.view.up.get(i), r = Math.floor(i / G.cols) + 1, c = (i % G.cols) + 1;
  el.setAttribute('aria-label', `Row ${r}, tile ${c}, ${G.view.gone[i] ? 'empty' : k ? KINDS[k].name : 'face down'}`);
}
function clearFront(el) { const f = el.querySelector('.front'); f.innerHTML = ''; delete f.dataset.kind; }
function showFace(i, kind, cls) {
  const el = G.tiles[i]; if (!el) return;
  clearTimeout(el._clearT); el._clearT = 0;
  const f = el.querySelector('.front');
  if (f.dataset.kind !== kind) { f.innerHTML = tileArt(kind); f.dataset.kind = kind; }
  el.classList.add('up'); if (cls) el.classList.add(cls);
  label(i);
}
function hideFace(i) {
  const el = G.tiles[i]; if (!el) return;
  el.classList.remove('up', 'peek', 'hexed', 'shielded', 'snap');
  clearTimeout(el._clearT);
  el._clearT = setTimeout(() => { el._clearT = 0; if (!el.classList.contains('up')) clearFront(el); }, M.flip);   // nothing of it stays in the page
  label(i);
}
function paintTile(i) {
  const el = G.tiles[i]; if (!el) return;
  const v = G.view, gone = v.gone[i], kind = gone ? null : v.up.get(i);
  el.classList.toggle('gone', gone);
  el.disabled = gone;
  if (gone) { el.classList.remove('up', 'peek', 'glow', 'sel'); clearFront(el); }
  else if (kind) showFace(i, kind);
  else if (el.classList.contains('up')) hideFace(i);
  else if (el.querySelector('.front').dataset.kind && !el._clearT) clearFront(el);
  el.classList.toggle('sel', G.pick.includes(i));
  label(i);
}
function paintBoard() { G.tiles.forEach((_, i) => paintTile(i)); }

function dealIn() {
  G.tiles.forEach((t, i) => {
    if (reduced()) { anim(t, [{ opacity: 0 }, { opacity: 1 }], { duration: M.fade, fill: 'none' }); return; }
    anim(t, [{ opacity: 0, transform: 'translateY(16px) scale(.7)' }, { opacity: 1, transform: 'translateY(0) scale(1)' }], { duration: M.deal, delay: i * M.dealStagger, easing: M.easeOut, fill: 'backwards' });
    if (i % 6 === 0) sfx.deal(i / 6);
  });
}

const flyFace = kind => `<div class="flyface">${tileArt(kind)}</div>`;
function lastChipRect() { const c = $('#haulChips').lastElementChild; return rect(c || $('#haulChips')); }
function revealLastChip() {
  const c = $('#haulChips').lastElementChild; if (!c) return;
  c.style.visibility = '';
  if (!reduced()) anim(c, [{ transform: 'scale(1.35)' }, { transform: 'scale(1)' }], { duration: M.chipIn, easing: M.easePunch, fill: 'none' });
}
function floatNum(text, near, cls) {
  if (!near) return;
  const r = rect(near), el = document.createElement('div');
  el.className = 'float ' + cls; el.textContent = text;
  el.style.left = (r.left + r.width / 2) + 'px'; el.style.top = (r.top - 6) + 'px';
  $('#fx').appendChild(el);
  const frames = reduced()
    ? [{ opacity: 0, transform: 'translate(-50%, -10px)' }, { opacity: 1, transform: 'translate(-50%, -10px)', offset: 0.2 }, { opacity: 0, transform: 'translate(-50%, -10px)' }]
    : [{ opacity: 0, transform: 'translate(-50%, 6px) scale(.8)' }, { opacity: 1, transform: 'translate(-50%, -12px) scale(1.06)', offset: 0.25 }, { opacity: 0, transform: 'translate(-50%, -38px) scale(1)' }];
  anim(el, frames, { duration: M.floatUp, easing: M.easeOut }).then(() => el.remove());
}
function announce(t) { $('#live').textContent = t; }

// ---------- input ----------
function canAct() {
  const st = G && G.disp;
  return !!st && !!G.view && G.sync.ready && !G.running && !G.sent && st.phase !== 'over' && st.actor === G.me
    && app.dataset.screen === 'table' && $('#over').hidden && !(G.tour && G.tour.block) && $('#helpSheet').hidden && $('#nameSheet').hidden;
}
function updateCanAct() {
  app.dataset.canAct = canAct() ? '1' : '0';
  renderTray();
}
function send(list) {
  if (!G.sync.ready) return;
  G.sent = true; updateCanAct();
  boardEl.classList.remove('picking'); boardEl.dataset.power = '';
  G.sync.update({ acts: [...(Array.isArray(G.sync.mine.acts) ? G.sync.mine.acts : []), ...list] });
}
function nudge(el) {
  sfx.nudge();
  if (reduced() || !el) return;
  el.classList.remove('nudge'); void el.offsetWidth; el.classList.add('nudge');
  setTimeout(() => el.classList.remove('nudge'), M.nudge);
}

const boardEl = $('#board');
boardEl.addEventListener('click', e => {
  const t = e.target.closest('.tile'); if (!t || !G) return;
  onTile(Number(t.dataset.i), t);
});
function onTile(i, el) {
  const st = G.disp;
  if (!canAct() || G.view.gone[i]) { if (st && st.actor === G.me && !G.running) nudge(el); return; }
  const T = G.tour;
  if (T && T.only !== null && !T.only.includes(i)) {
    nudge(el);
    if (T.memory && ++T.wrong >= 2 && T.hint) { const h = T.hint; T.hint = null; h(); }
    return;
  }
  if (st.phase === 'power' && (st.power === 'peek' || st.power === 'swap')) { togglePick(i); return; }
  if (st.phase === 'flip1' || (st.phase === 'flip2' && i !== st.A)) send(['f' + i]);
  else if (st.phase === 'decide') send(['c', 'f' + i]);
}
function togglePick(i) {
  const st = G.disp;
  const k = G.pick.indexOf(i);
  if (k >= 0) G.pick.splice(k, 1); else G.pick.push(i);
  sfx.select(); haptic('select');
  G.tiles[i].classList.toggle('sel', G.pick.includes(i));
  if (G.pick.length === 2) {
    const [a, b] = G.pick;
    G.pick = [];
    send([(st.power === 'peek' ? 'p' : 'w') + a + '.' + b]);
  }
}
// P88: a subtle tilt toward the finger on the tile under it
let tilted = null;
boardEl.addEventListener('pointerdown', e => {
  const t = e.target.closest('.tile');
  if (!t || reduced() || !G || !canAct() || t.classList.contains('gone')) return;
  tilted = t; t.classList.add('tilting'); tiltTo(e);
});
function tiltTo(e) {
  if (!tilted) return;
  const r = rect(tilted);
  const x = Math.max(-1, Math.min(1, ((e.clientX - r.left) / r.width) * 2 - 1)), y = Math.max(-1, Math.min(1, ((e.clientY - r.top) / r.height) * 2 - 1));
  tilted.style.setProperty('--rx', `${(-y * M.tilt).toFixed(1)}deg`);
  tilted.style.setProperty('--ry', `${(x * M.tilt).toFixed(1)}deg`);
}
addEventListener('pointermove', tiltTo);
const untilt = () => { if (!tilted) return; tilted.classList.remove('tilting'); tilted.style.removeProperty('--rx'); tilted.style.removeProperty('--ry'); tilted = null; };
addEventListener('pointerup', untilt); addEventListener('pointercancel', untilt);

$('#bankBtn').addEventListener('click', () => {
  if (!canAct() || G.disp.phase !== 'decide' || (G.tour && !G.tour.bankOk)) { nudge($('#bankBtn')); return; }
  sfx.select();
  send(['s']);
});
$('#powerSkip').addEventListener('click', () => {
  if (!canAct() || G.disp.phase !== 'power' || G.tour) { nudge($('#powerSkip')); return; }
  closeSheet($('#stealSheet'));
  send(['k']);
});
$('#stealOpen').addEventListener('click', () => openSteal());

// ---------- plates ----------
function bankHTML(bank) {
  if (wideMQ.matches) return bank.map(p => chipHTML(p)).join('');
  const show = bank.slice(-4), more = bank.length - show.length;
  return (more > 0 ? `<span class="more">+${more}</span>` : '') + show.map(p => chipHTML(p)).join('');
}
function renderPlates() {
  const v = G.view; if (!v) return;
  for (const [k, i] of [[0, G.me], [1, G.them]]) {
    const root = plateOf(i), bank = v.banks[i], total = sum(bank);
    root.classList.toggle('active', v.actor === i);
    const el = root.querySelector('[data-score]');
    if (G.scoreShown[k] === null || reduced()) el.textContent = total;
    else if (G.scoreShown[k] !== total) countUp(el, G.scoreShown[k], total);
    G.scoreShown[k] = total;
    root.querySelector('.pl-pairs').textContent = `${bank.length} pair${bank.length === 1 ? '' : 's'}`;
    const bk = root.querySelector('.pl-bank'), key = bank.map(p => p.kind + p.pts + (p.stolen ? 's' : '')).join(',') + wideMQ.matches;
    if (bk.dataset.k !== key) { bk.dataset.k = key; bk.innerHTML = bankHTML(bank); }
    const am = root.querySelector('.pl-amulet'), n = v.amulets[i];
    am.hidden = !n;
    am.innerHTML = n ? glyph('amulet') + (n > 1 ? `<b>\u00d7${n}</b>` : '') : '';
    am.setAttribute('aria-label', n ? 'Amulet ready' : '');
  }
  renderStates();
}
wideMQ.addEventListener('change', () => { if (G && G.view) renderPlates(); });

function peerAway() { return G.shownTable && !G.tour && !G.sync.peerOnline && Date.now() - G.t0 > AWAY_GRACE_MS; }
function renderStates() {
  if (!G || !G.view) return;
  const v = G.view, over = G.disp && G.disp.phase === 'over';
  const meS = $('#plateMe .pl-state'), thS = $('#plateThem .pl-state');
  meS.textContent = !over && v.actor === G.me ? 'Your turn' : '';
  thS.className = 'pl-state';
  if (peerAway()) { thS.classList.add('away'); thS.textContent = 'Away'; }
  else if (!G.tour && G.sync.theirs.tour) thS.textContent = 'Practising';
  else thS.textContent = !over && v.actor === G.them ? 'Their turn' : '';
}
function renderNames() {
  $('#plateThem .pl-name').textContent = theirName();
  $('#myName').textContent = myName();
}

// ---------- tray: this turn ----------
function setResult(html) { G.result = html; $('#resultLine').innerHTML = html; }

function renderTray(ghostLast = false) {
  if (!G || !G.view || !G.disp) return;
  const tray = $('#tray'), v = G.view, st = G.disp, idle = !G.running;
  const myTurn = st.actor === G.me && st.phase !== 'over';
  let mode = 'result';
  if (idle && myTurn && st.phase === 'power') mode = 'power';
  else if (v.haul.length || (idle && myTurn && st.phase === 'decide')) mode = 'haul';
  tray.dataset.mode = mode;
  tray.dataset.bank = idle && myTurn && st.phase === 'decide' ? '1' : '0';
  if (mode === 'haul') {
    const pts = sum(v.haul), chips = $('#haulChips');
    const key = v.haul.map(p => p.kind + p.pts + (p.stolen ? 's' : '')).join(',');
    if (chips.dataset.k !== key || ghostLast) { chips.dataset.k = key; chips.innerHTML = v.haul.map(p => chipHTML(p)).join(''); }
    if (ghostLast && chips.lastElementChild) chips.lastElementChild.style.visibility = 'hidden';
    chips.classList.toggle('many', v.haul.length > 4);
    $('#haulPts').textContent = pts;
    const next = idle && st.phase === 'decide' ? ` \u00b7 next +${st.chain}` : '';
    $('#haulSub').textContent = (v.actor !== G.me ? `${theirName()} \u00b7 ` : '') + 'at risk' + next;
    tray.dataset.risk = pts > 0 ? '1' : '0';
    $('#bankBtn b').textContent = pts;
    $('#bankBtn').setAttribute('aria-label', `Bank ${pts}`);
  } else if (mode === 'power') {
    const pw = st.power;
    $('#powerBar .pw-icon').innerHTML = glyph(POWER_KIND[pw]);
    $('#powerBar .pw-label').innerHTML = `${POWER_NAME[pw]}<small>${POWER_LABEL[pw]}</small>`;
    $('#stealOpen').hidden = pw !== 'steal';
    $('#powerSkip').hidden = !!G.tour;
  }
}

/** One short line for the turn that just ended. */
function lastTurnLine(log) {
  let i = log.length - 1;
  while (i >= 0 && log[i].t !== 'turnEnd') i--;
  if (i < 0) {
    if (!G.disp) return '';
    const f = G.disp.first;
    return f === G.me ? 'You start' : `${escapeHTML(theirName())} starts`;
  }
  const end = log[i];
  let haul = 0, sealed = 0, lost = 0;
  for (const e of log) {
    if (e.turn !== end.turn) continue;
    if (e.t === 'match') haul += e.pts;
    else if (e.t === 'power' && e.power === 'steal' && e.pair) haul += e.pair.pts;
    else if (e.t === 'power' && e.power === 'seal' && !e.skipped) { sealed += haul; haul = 0; }
    else if (e.t === 'hex') { lost = e.lostPts; haul = 0; }
  }
  const w = who(end.actor);
  if (end.reason === 'hex') return `<span class="hx">Hex</span> \u00b7 ${w} lost ${lost}`;
  const banked = haul + sealed;
  if (end.reason === 'stop') return `${w} banked ${banked}`;
  return banked ? `${w} missed \u00b7 banked ${banked}` : `${w} missed`;
}

// ---------- powers ----------
function syncPower(st) {
  const mine = st.phase === 'power' && st.actor === G.me;
  boardEl.classList.toggle('picking', mine && (st.power === 'peek' || st.power === 'swap'));
  boardEl.dataset.power = mine ? st.power : '';
  if (mine && st.power === 'steal') { if (G.stealFor !== st.log.length) { G.stealFor = st.log.length; openSteal(); } }
  else if (!$('#stealSheet').hidden) closeSheet($('#stealSheet'));
}
function openSteal() {
  const st = G.disp;
  if (!st || st.phase !== 'power' || st.power !== 'steal' || st.actor !== G.me) return;
  const bank = st.banks[G.them], el = $('#stealSheet');
  el.innerHTML = `<div class="grab" aria-hidden="true"></div><h2>Take a pair</h2>
    <div class="steal-list">${bank.map((p, j) => `<button class="steal-pair" type="button" data-j="${j}" aria-label="${KINDS[p.kind].name}, ${p.pts} points">${chipHTML(p, { pts: false })}${p.pts}<span>${KINDS[p.kind].name}</span></button>`).join('')}</div>
    <div class="sheet-foot">${G.tour ? '' : '<button class="btn text" type="button" id="stealSkip">Skip</button>'}</div>`;
  $$('.steal-pair', el).forEach(b => b.addEventListener('click', () => {
    if (!canAct() || G.disp.phase !== 'power') return;
    closeSheet(el); sfx.select();
    send(['t' + b.dataset.j]);
  }));
  const sk = $('#stealSkip', el);
  if (sk) sk.addEventListener('click', () => { closeSheet(el); if (canAct()) send(['k']); });
  openSheet(el);
}

// ---------- sheets (P07: drag follows the finger, release springs) ----------
function openSheet(el) {
  $('#sheetBack').hidden = false;
  el.hidden = false;
  el.style.translate = '';
  if (!reduced()) anim(el, [{ translate: '0 60px', opacity: 0 }, { translate: '0 0', opacity: 1 }], { duration: M.sheet, easing: M.easeOut, fill: 'none' });
  else anim(el, [{ opacity: 0 }, { opacity: 1 }], { duration: M.fade, fill: 'none' });
  if (G) updateCanAct();
}
function closeSheet(el) {
  el.hidden = true;
  el.style.translate = '';
  $('#sheetBack').hidden = $$('.sheet').every(s => s.hidden);
  if (G && G.view) updateCanAct();
}
function closeSheets() { $$('.sheet').forEach(closeSheet); }
$('#sheetBack').addEventListener('click', closeSheets);
function draggable(el) {
  let drag = null;
  el.addEventListener('pointerdown', e => {
    if (e.clientY - rect(el).top > 64 || e.target.closest('button:not(.grab), input')) return;
    drag = { y0: e.clientY, dy: 0, lastY: e.clientY, lastT: e.timeStamp, v: 0 };
    el.setPointerCapture(e.pointerId);
  });
  el.addEventListener('pointermove', e => {
    if (!drag) return;
    const raw = e.clientY - drag.y0;
    drag.dy = raw > 0 ? raw : raw * M.rubber;
    const dt = e.timeStamp - drag.lastT;
    if (dt > 0) drag.v = (e.clientY - drag.lastY) / dt;
    drag.lastY = e.clientY; drag.lastT = e.timeStamp;
    el.style.translate = `0 ${drag.dy}px`;
  });
  const up = () => {
    if (!drag) return;
    const d = drag; drag = null;
    const set = y => { el.style.translate = `0 ${y}px`; };
    if (d.dy > Math.min(140, el.offsetHeight * 0.35) || d.v > 0.6) spring(d.dy, el.offsetHeight + 40, Math.max(d.v, 0.6), set).then(() => closeSheet(el));
    else spring(d.dy, 0, d.v, set).then(() => { el.style.translate = ''; });
  };
  el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
}
$$('.sheet').forEach(draggable);

$('#helpBtn').addEventListener('click', () => openSheet($('#helpSheet')));
function buildHelp() {
  const text = k => k === 'hex' ? KINDS[k].text : KINDS[k].power ? `1 point. ${KINDS[k].text}` : KINDS[k].text;
  $('#helpSheet').innerHTML = `<div class="grab" aria-hidden="true"></div>
    <button class="icon-btn sheet-close" type="button" aria-label="Close" id="helpClose"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button>
    <h2>How to play</h2>
    <ol class="rules">${RULES_SHORT.map(r => `<li>${escapeHTML(r)}</li>`).join('')}</ol>
    <h3>Tiles</h3>
    <div class="kind-list">${KIND_ORDER.map(k => `<div class="kind-row">${chipHTML({ kind: k, pts: KINDS[k].pts }, { pts: false, cls: k === 'hex' ? 'dark' : '' })}<p><strong>${KINDS[k].name}</strong>${escapeHTML(text(k))}</p></div>`).join('')}</div>
    <button class="btn ghost help-tour" type="button" id="helpTour">Practice round</button>`;
  $('#helpClose').addEventListener('click', () => closeSheet($('#helpSheet')));
  $('#helpTour').addEventListener('click', () => { closeSheet($('#helpSheet')); startTour(); });
}
buildHelp();

// ---------- names ----------
$('#myName').addEventListener('click', () => {
  if (!G || G.tour) return;
  $('#nameEdit').value = myName();
  openSheet($('#nameSheet'));
  setTimeout(() => $('#nameEdit').focus(), M.sheet);
});
function saveName(n) {
  n = cleanName(n);
  if (!n || !G) return;
  LS.set(NAME_KEY, n);
  if (G.sync.ready && n !== G.sync.mine.name) G.sync.update({ name: n });
}
$('#nameForm').addEventListener('submit', e => { e.preventDefault(); saveName($('#nameEdit').value); closeSheet($('#nameSheet')); renderNames(); });

// ---------- lobby ----------
const seatUrl = s => `${location.origin}${location.pathname}#r=${G.room}&s=${s}`;
function renderLobby() {
  app.dataset.screen = 'lobby';
  $('#roomCode').textContent = G.room;
  const host = G.seat === 1;
  $('#lobHost').hidden = !host;
  $('#lobEyebrow').textContent = host ? 'Your room' : 'Joining room';
  const st = $('#lobStatus'), connected = G.status.connected;
  st.classList.toggle('warn', !connected);
  if (!connected) st.textContent = 'Reconnecting\u2026';
  else if (host) st.innerHTML = '<span class="dot"></span>Waiting for your rival';
  else st.innerHTML = Date.now() - G.t0 > 15000 ? 'No one here yet' : '<span class="dot"></span>Finding your rival';
  if (host) {
    if ($('#inviteLink').value !== seatUrl(2)) $('#inviteLink').value = seatUrl(2);
    if ($('#selfLink').value !== seatUrl(1)) $('#selfLink').value = seatUrl(1);
  }
  const ni = $('#lobName');
  if (document.activeElement !== ni) ni.value = myName();
}
$('#lobName').addEventListener('change', e => saveName(e.target.value));
$('#lobName').addEventListener('keydown', e => { if (e.key === 'Enter') e.target.blur(); });
$('#shareBtn').addEventListener('click', async () => {
  const url = seatUrl(2);
  if (navigator.share) {
    try { await navigator.share({ title: 'HEXED', text: 'Play HEXED with me.', url }); return; } catch (e) { if (e && e.name === 'AbortError') return; }
  }
  copyText(url, $('#copyBtn'), $('#inviteLink'));
});
$('#copyBtn').addEventListener('click', () => copyText(seatUrl(2), $('#copyBtn'), $('#inviteLink')));
$('#copySelf').addEventListener('click', () => copyText(seatUrl(1), $('#copySelf'), $('#selfLink')));
async function copyText(url, btn, input) {
  let ok = false;
  try { await navigator.clipboard.writeText(url); ok = true; } catch {}
  if (!ok) { input.select(); try { ok = document.execCommand('copy'); } catch {} }
  btn.textContent = ok ? 'Copied' : 'Select';
  sfx.select();
  setTimeout(() => { btn.textContent = 'Copy'; }, M.bubble);
}

// ---------- status ----------
function renderStatus() {
  if (!G) return;
  $('#netStatus').hidden = !!G.status.connected;
  if (!G.shownTable) { if (app.dataset.screen === 'lobby') renderLobby(); return; }
  renderStates();
}

// ---------- emotes ----------
function handleEmote(e) {
  if (!e || typeof e.n !== 'number' || e.n <= G.lastEmote || G.tour) return;
  G.lastEmote = e.n;
  SS.set(`hexed:${G.room}:${G.seat}:emote`, String(e.n));
  const age = Date.now() - Number(e.at || 0);
  if (age > 10000 || age < -10000) return;               // retained or replayed: never re-show old ones
  const text = EMOTES[e.id];
  if (!text) return;
  showBubble($('#plateThem .bubble'), text);
  sfx.emote();
}
function showBubble(el, text) {
  el.textContent = text; el.hidden = false;
  clearTimeout(el._t);
  anim(el, [{ opacity: 0, transform: 'translateY(6px) scale(.9)' }, { opacity: 1, transform: 'none' }], { duration: M.fade, easing: M.easeOut });
  el._t = setTimeout(() => { anim(el, [{ opacity: 1 }, { opacity: 0 }], { duration: M.fade }).then(() => { el.hidden = true; }); }, M.bubble);
}
const emoteMenu = $('#emoteMenu');
emoteMenu.innerHTML = EMOTES.map((t, i) => `<button type="button" role="menuitem" data-i="${i}">${t}</button>`).join('');
$('#emoteBtn').addEventListener('click', () => {
  if (!emoteMenu.hidden) return hideEmotes();
  const r = rect($('#emoteBtn'));
  emoteMenu.hidden = false;
  const w = emoteMenu.offsetWidth, h = emoteMenu.offsetHeight;
  emoteMenu.style.left = Math.max(8, Math.min(innerWidth - w - 8, r.left - 10)) + 'px';
  emoteMenu.style.top = Math.max(8, r.top - h - 8) + 'px';
  $('#emoteBtn').setAttribute('aria-expanded', 'true');
  anim(emoteMenu, [{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { duration: M.fade, easing: M.easeOut });
});
emoteMenu.addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  hideEmotes();
  if (!G || !G.sync.ready || Date.now() - G.lastEmoteAt < M.bubble / 2) return;
  G.lastEmoteAt = Date.now();
  const i = Number(b.dataset.i);
  const prevN = (G.sync.mine.emote && G.sync.mine.emote.n) || 0;
  G.sync.update({ emote: { id: i, n: prevN + 1, at: Date.now() } });
  showBubble($('#plateMe .bubble'), EMOTES[i]);
  sfx.emote();
});
function hideEmotes() { emoteMenu.hidden = true; $('#emoteBtn').setAttribute('aria-expanded', 'false'); }
document.addEventListener('pointerdown', e => { if (!emoteMenu.hidden && !e.target.closest('#emoteMenu, #emoteBtn')) hideEmotes(); });

// ---------- game over ----------
function showOver(st, gap) {
  const el = $('#over');
  closeSheets(); hideEmotes();
  const key = st ? st.seed : 'gap';
  if (el.hidden || G.endKey !== key) {
    G.endKey = key;
    const actions = '<div class="over-actions"><p class="over-wait" id="overWait"></p><button id="rematchBtn" class="btn primary" type="button">Rematch</button><button id="newRoomBtn" class="btn text" type="button">New room</button></div>';
    if (!st) {
      el.dataset.winner = ''; el.dataset.scores = '';
      el.innerHTML = `<div class="over-card"><h1 class="over-title">Rematch</h1>${actions}</div>`;
    } else {
      const me = G.me, them = G.them;
      const w = st.winner === 2 ? 'draw' : st.winner === me ? 'me' : 'them';
      const title = w === 'draw' ? 'Draw' : w === 'me' ? 'You win' : `${escapeHTML(theirName())} wins`;
      const col = (i, side) => `<div class="os-col ${side} ${st.winner === i ? 'win' : ''}"><span class="os-name">${side === 'me' ? 'You' : escapeHTML(theirName())}</span><span class="os-pts">${st.scores[i]}</span><span class="os-pairs">${st.banks[i].length} pairs</span></div>`;
      const s = st.stats, bits = [];
      const best = Math.max(s.bestChain[me], s.bestChain[them]);
      if (best > 1) bits.push(`Best chain ${best} by ${s.bestChain[me] >= s.bestChain[them] ? 'you' : escapeHTML(theirName())}`);
      bits.push(`Hexes ${s.busts[me]}\u2013${s.busts[them]}`);
      if (s.steals[0] + s.steals[1]) bits.push(`Steals ${s.steals[me]}\u2013${s.steals[them]}`);
      const shown = st.banks[st.winner === them ? them : me].slice().sort((a, b) => b.pts - a.pts).slice(0, 12);
      el.dataset.winner = w; el.dataset.scores = `${st.scores[me]}-${st.scores[them]}`;
      el.innerHTML = `<div class="over-card">
        <h1 class="over-title">${title}</h1>
        <div class="over-scores">${col(me, 'me')}${col(them, 'them')}</div>
        <div class="over-chips">${shown.map(p => chipHTML(p)).join('')}</div>
        <p class="over-stat">${bits.join(' \u00b7 ')}</p>${actions}</div>`;
      if (!gap) celebrate(el, w);
    }
    el.hidden = false;
    $('#rematchBtn').addEventListener('click', () => {
      if (!G.sync.ready) return;
      const mm = G.sync.mine.match | 0, tm = G.sync.theirs.match | 0;
      G.sync.update({ match: Math.max(mm + 1, tm), acts: [] });
      sfx.select(); haptic('select');
    });
    $('#newRoomBtn').addEventListener('click', () => { history.replaceState(null, '', location.pathname); location.reload(); });
  }
  updateRematch();
}
function celebrate(el, w) {
  if (w === 'me') { sfx.win(); haptic('snap'); } else sfx.lose();
  anim(el, [{ opacity: 0 }, { opacity: 1 }], { duration: M.sheet, fill: 'none' });
  if (reduced()) return;
  anim($('.over-title', el), [{ transform: 'scale(.7)', opacity: 0 }, { transform: 'scale(1.04)', opacity: 1, offset: 0.6 }, { transform: 'scale(1)', opacity: 1 }], { duration: M.fly * 2, delay: M.fade, easing: M.easeOut });
  $$('.over-chips .chip', el).forEach((c, i) => anim(c, [{ transform: 'translateY(-40px) rotate(-16deg)', opacity: 0 }, { transform: 'translateY(3px)', opacity: 1, offset: 0.75 }, { transform: 'none', opacity: 1 }], { duration: M.fly, delay: M.fly + i * M.bankStagger, easing: M.easeOut }));
}
function updateRematch() {
  const btn = $('#rematchBtn'), w = $('#overWait');
  if (!btn) return;
  const mm = G.sync.mine.match | 0, tm = G.sync.theirs.match | 0;
  if (mm > tm) { btn.hidden = true; w.textContent = `Waiting for ${theirName()}\u2026`; }
  else { btn.hidden = false; w.textContent = tm > mm ? `${theirName()} wants a rematch` : ''; }
  $('#over').dataset.rematch = mm > tm ? 'waiting' : tm > mm ? 'asked' : 'none';
}
function hideOver() { const el = $('#over'); if (!el.hidden) { el.hidden = true; if (G) G.endKey = ''; } }

// ---------- guided practice round (rules taught by playing on the real table; board from tour.js) ----------
const tourEl = $('#tour');
let tourOverlay = null;
$('#practiceBtn').addEventListener('click', () => startTour());
$('#lobPractice').addEventListener('click', () => startTour());
$('#offerTour').addEventListener('click', () => startTour());
$('#offerSkip').addEventListener('click', () => { LS.set(TOUR_FLAG, '1'); if (G) { G.hold = false; schedule(); } });
$('#tourSkip').addEventListener('click', () => endTour('skip'));
$('#tourDone').addEventListener('click', () => endTour('done'));

function showOffer() { G.hold = true; app.dataset.screen = 'offer'; $('#offerTour').focus({ preventScroll: true }); }

function startTour() {
  if (G && G.tour) return;
  if (G && G.running) { setTimeout(startTour, M.tourSettle); return; }
  unlock();
  const saved = G;
  const origin = !G ? 'landing' : G.hold ? 'offer' : G.shownTable ? 'table' : 'lobby';
  if (saved) { closeSheets(); hideEmotes(); hideOver(); if (saved.sync.ready) saved.sync.update({ tour: true }); }
  const name = saved ? myName() : (cleanName($('#nameInput').value) || defaultName());
  const sync = {
    mine: { v: 1, seq: 1, name, match: 0, acts: [] }, theirs: { v: 1, seq: 1, name: 'Nix', match: 0, acts: [] },
    ready: true, peerOnline: true, update(patch) { sync.mine = { ...sync.mine, ...patch, seq: sync.mine.seq + 1 }; schedule(); }, close() {},
  };
  G = newCtx({ room: 'TOUR', seat: 1, me: 0, them: 1, sync, status: { connected: true }, shownTable: true });
  const T = G.tour = { saved, origin, block: true, only: [], bankOk: false, memory: false, wrong: 0, hint: null, dead: false, tap: null };
  app.dataset.screen = 'table'; app.dataset.tour = '1';
  tourEl.hidden = false; $('#tourEnd').hidden = true; delete tourEl.dataset.outcome;
  $('#tourDone').textContent = { landing: 'Start a game', lobby: 'Back to your room', offer: 'Go to the table', table: 'Back to the game' }[origin];
  tourOverlay = createOverlay(tourEl, { reduced, onTap: () => T.tap && T.tap(), ease: M.ease });
  schedule();
  tourScript(T).catch(e => { if (!T.dead) console.error(e); });
}

async function tourScript(T) {
  const until = pred => new Promise((res, rej) => {
    const id = setInterval(() => { if (T.dead) { clearInterval(id); rej(new Error('tour ended')); } else if (pred()) { clearInterval(id); res(); } }, POLL_MS);
  });
  const settled = () => until(() => G.disp && G.view && !G.running && !G.pending && !G.queued && G.shown === compute().log.length);
  const n = () => G.sync.mine.acts.length;
  const tile = i => G.tiles[i];
  const say = (step, sels, msg, mode = 'act') => {
    tourOverlay.dots(step);
    T.block = mode !== 'act'; updateCanAct();
    tourOverlay.show(sels.map(s => (typeof s === 'string' ? $(s) : s)), msg, mode, M.sheet);
    if (mode !== 'tap') return null;
    return new Promise(res => { T.tap = () => { T.tap = null; sfx.select(); res(); }; });
  };
  const act = async k => { await until(() => n() >= k); T.block = true; T.only = []; updateCanAct(); tourOverlay.clear(M.fade); await settled(); };
  const bot = async list => {
    for (const a of list) {
      await wait(M.botThink);
      G.sync.theirs = { ...G.sync.theirs, acts: [...G.sync.theirs.acts, a], seq: G.sync.theirs.seq + 1 };
      schedule(); await settled();
    }
  };
  const out = k => { tourEl.dataset.outcome = k; };

  await settled(); await wait(reduced() ? M.fade : M.deal * 2);
  // 1. flip and match
  T.only = [0]; say(1, [tile(0)], 'Flip a tile.');
  await act(1);
  T.only = [5]; say(1, [tile(0), tile(5)], 'Find its twin.');
  await act(2); out('match');
  await say(1, ['#tray'], 'A match is yours.', 'tap');
  // 2. keep going or bank
  T.only = [2]; say(2, [tile(2)], 'Keep going: flip again.');
  await act(4);
  T.only = [6]; say(2, [tile(2), tile(6)], 'Match it.');
  await act(5); out('chain');
  await say(2, ['#tray'], 'Each pair in a row is worth 1 more.', 'tap');
  T.bankOk = true; say(2, ['#bankBtn'], 'Bank it. Banked points are safe.');
  await act(6); T.bankOk = false; out('banked');
  // 3. every flip is public
  say(3, ['#board'], 'Their turn. Watch.', 'none');
  await bot(TOUR_BOT[0]); out('watch');
  await say(3, ['#board'], 'Every flip is public. Remember them.', 'tap');
  // 4. memory
  T.only = [9]; say(4, [tile(9)], 'Flip this one.');
  await act(7);
  T.only = [1]; T.memory = true; T.wrong = 0; T.hint = () => say(4, [tile(1)], 'It was here.');
  say(4, ['#board'], 'Where was the other Goblet?');
  await act(8); T.memory = false; out('memory');
  // 5. push your luck into a hex
  T.only = [4]; say(5, [tile(4)], 'Push your luck: flip one more.');
  await act(10); out('hex');
  await say(5, [tile(4), '#plateMe'], 'A hex. This turn\u2019s haul is lost.', 'tap');
  say(5, ['#board'], 'Their turn.', 'none');
  await bot(TOUR_BOT[1]);
  // 6. a power: the Torch
  T.only = [8]; say(6, [tile(8)], 'Flip this one.');
  await act(11);
  T.only = [3]; T.memory = true; T.wrong = 0; T.hint = () => say(6, [tile(3)], 'It was here.');
  say(6, ['#board'], 'And the other Torch?');
  await act(12); T.memory = false; out('torch');
  T.only = null; say(6, ['#board'], 'Torch: peek at 2 tiles. Only you see them.');
  await act(13); out('peek');
  T.bankOk = true; say(6, ['#bankBtn'], 'Bank it.');
  await act(14); T.bankOk = false;
  tourFinale(T);
}

function tourFinale(T) {
  tourOverlay.dots(TOUR_STEPS + 1);
  T.block = true; updateCanAct();
  tourOverlay.show([], '', 'none', M.fade);
  $('#tourScore').textContent = `Practice score ${G.disp.scores[G.me]}.`;
  const end = $('#tourEnd');
  end.hidden = false;
  tourEl.dataset.outcome = 'end';
  sfx.win(); haptic('snap');
  if (reduced()) anim(end, [{ opacity: 0 }, { opacity: 1 }], { duration: M.fade, fill: 'none' });
  else anim(end, [{ opacity: 0, transform: 'translate(-50%, -46%) scale(.92)' }, { opacity: 1, transform: 'translate(-50%, -50%) scale(1)' }], { duration: M.sheet, easing: M.easePunch, fill: 'none' });
  setTimeout(() => $('#tourDone').focus({ preventScroll: true }), M.fade);
}

function endTour(how) {
  const T = G && G.tour;
  if (!T || T.ending) return;
  T.ending = true; T.dead = true;
  LS.set(TOUR_FLAG, '1');
  const go = () => {
    if (G.running) { setTimeout(go, M.fade); return; }
    tourOverlay.clear(M.fade); tourOverlay.destroy(); tourOverlay = null;
    tourEl.hidden = true; delete app.dataset.tour; delete tourEl.dataset.outcome;
    closeSheets();
    G = T.saved;
    if (!G) { showLanding(); if (how === 'done') $('#createBtn').click(); return; }
    if (G.sync.ready) G.sync.update({ tour: false });
    G.hold = false; G.disp = null; G.view = null; G.scoreShown = [null, null]; G.endKey = '';
    app.dataset.screen = G.shownTable ? 'table' : 'lobby';
    schedule();
  };
  go();
}

// ---------- boot ----------
const p = parseHash();
if (p) {
  const firstVisit = p.seat === 2 && !LS.get(TOUR_FLAG) && !LS.get(`hexed:${p.room}:2`);
  startGame(p.room, p.seat);
  if (firstVisit) showOffer();
} else showLanding();
