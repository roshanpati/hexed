// Two phones, one room, one FULL game played by tapping tiles, then a rematch.
// Truth comes from the engine in Node, computed from the docs each phone keeps in its own storage.
// Run:  python3 -m http.server 8766   then   node test/e2e.mjs
// Env:  BASE=http://localhost:8766/   BROWSER=webkit   REDUCED=1   SEED=<number> (bot randomness)
import { chromium, webkit, devices } from 'playwright';
import { computeState } from '../engine.js';

const BASE = process.env.BASE || 'http://localhost:8766/';
const BROWSER = process.env.BROWSER === 'webkit' ? webkit : chromium;
// WebKit presses are taps: Playwright's WebKit mouse lands ~1,100 px off on this Mac (even on a blank page), and real phones tap anyway.
const ACT = BROWSER === webkit ? 'tap' : 'click';
const REDUCED = process.env.REDUCED === '1';
const room = 'E' + Math.random().toString(36).slice(2, 8).toUpperCase();
let seed = Number(process.env.SEED || Date.now() % 100000);
const rand = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
const pickOne = list => list[Math.floor(rand() * list.length)];

const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok }); console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' (' + detail + ')' : ''}`); };
const errors = { A: [], B: [] };

const browser = await BROWSER.launch();
async function phone(n, name, device) {
  const d = devices[device];
  const ctx = await browser.newContext({
    viewport: d.viewport, userAgent: d.userAgent, deviceScaleFactor: 2, hasTouch: true,
    isMobile: BROWSER === chromium ? true : d.isMobile, reducedMotion: REDUCED ? 'reduce' : 'no-preference',
  });
  await ctx.addInitScript(nm => { try { localStorage.setItem('hexed:name', nm); localStorage.setItem('hexed:tourDone', '1'); } catch {} }, name);
  const p = await ctx.newPage();
  p.on('console', m => { if (m.type() === 'error') errors[n].push(m.text()); });
  p.on('pageerror', e => errors[n].push('pageerror: ' + e.message));
  return p;
}
const A = await phone('A', 'Ana', 'iPhone 13');
const B = await phone('B', 'Ben', BROWSER === chromium ? 'Pixel 7' : 'iPhone 13 Mini');
const pages = [A, B];

async function docs() {
  const [m1, m2] = await Promise.all([
    A.evaluate(r => JSON.parse(localStorage.getItem(`hexed:${r}:1`) || '{}'), room),
    B.evaluate(r => JSON.parse(localStorage.getItem(`hexed:${r}:2`) || '{}'), room),
  ]);
  return [m1, m2];
}
async function truth() {
  const [m1, m2] = await docs();
  const match = m1.match | 0;
  return { st: computeState(`${room}:${match}`, m1.acts || [], m2.acts || [], match % 2), match, m1, m2 };
}
const settle = (p, n) => p.waitForFunction(n => { const a = document.getElementById('app'); return a.dataset.screen === 'table' && !a.dataset.busy && Number(a.dataset.shown) >= n; }, n, { timeout: 45000, polling: 50 });
const dom = p => p.evaluate(() => {
  const a = document.getElementById('app');
  return {
    phase: a.dataset.phase, turn: a.dataset.turn, canAct: a.dataset.canAct,
    me: Number(document.querySelector('[data-score="me"]').textContent), them: Number(document.querySelector('[data-score="them"]').textContent),
    up: [...document.querySelectorAll('#board .tile.up')].map(t => Number(t.dataset.i)),
    hiddenKinds: document.querySelectorAll('#board .tile:not(.up) .front[data-kind]').length,
    label: document.querySelector('#board .tile').getAttribute('aria-label'),
  };
});

// ---------- join ----------
const t0 = Date.now();
await A.goto(`${BASE}index.html#r=${room}&s=1`);
await B.goto(`${BASE}index.html#r=${room}&s=2`);
await Promise.all(pages.map(p => p.waitForFunction(() => document.getElementById('app').dataset.screen === 'table', null, { timeout: 40000 })));
check('both phones reach the table', true, `${((Date.now() - t0) / 1000).toFixed(1)} s, room ${room}`);
await Promise.all(pages.map(p => p.waitForFunction(() => document.querySelector('#plateThem .pl-name').textContent !== 'Rival', null, { timeout: 20000 })));
check('names cross over', (await A.textContent('#plateThem .pl-name')) === 'Ben' && (await B.textContent('#plateThem .pl-name')) === 'Ana');
check('tiles labelled for screen readers', /^Row 1, tile 1, face down$/.test((await dom(A)).label), (await dom(A)).label);

// ---------- play ----------
const tally = { peek: 0, swap: 0, steal: 0, skip: 0, hex: 0, miss: 0, bank: 0, chain2: 0, tapContinue: 0, shielded: 0 };
let peekPrivacy = null, restFaults = [], mirrorFaults = [], steps = 0, hexPlanned = false;

function faceDown(st) { const out = []; for (let i = 0; i < st.board.length; i++) if (!st.gone[i] && i !== st.A) out.push(i); return out; }
function pairTiles(st, avoidHand) {
  const by = {};
  for (const i of faceDown(st)) { const k = st.board[i]; if (k === 'hex' || (avoidHand && k === 'hand')) continue; (by[k] ||= []).push(i); }
  return Object.values(by).filter(l => l.length >= 2);
}
function chooseFirst(st) {
  const rivalBank = st.banks[1 - st.actor].length;
  const pairs = pairTiles(st, rivalBank === 0);
  if (pairs.length && rand() < 0.65) return pickOne(pairs)[0];
  const safe = faceDown(st).filter(i => !(rivalBank === 0 && st.board[i] === 'hand'));
  return pickOne(safe.length ? safe : faceDown(st));
}
function chooseSecond(st) {
  const k = st.board[st.A];
  const twins = faceDown(st).filter(i => st.board[i] === k);
  if (twins.length && rand() < 0.7) return twins[0];
  return pickOne(faceDown(st));
}

while (steps < 400) {
  const { st } = await truth();
  if (st.phase === 'over') break;
  const n = st.log.length;
  await Promise.all(pages.map(p => settle(p, n)));
  const actorPage = pages[st.actor], watcher = pages[1 - st.actor];
  await actorPage.waitForFunction(() => document.getElementById('app').dataset.canAct === '1', null, { timeout: 20000, polling: 50 });
  // state check on both phones
  // scores count up over a short animation: give the count-up time to land, then read
  const want = [[st.scores[0], st.scores[1]], [st.scores[1], st.scores[0]]];
  await Promise.all(pages.map((p, k) => p.waitForFunction(([m, t]) => Number(document.querySelector('[data-score="me"]').textContent) === m && Number(document.querySelector('[data-score="them"]').textContent) === t, want[k], { timeout: 2500, polling: 50 }).catch(() => null)));
  const [da, db] = await Promise.all([dom(A), dom(B)]);
  if (da.phase !== st.phase || db.phase !== st.phase || da.turn !== String(st.turnNo) || db.turn !== String(st.turnNo)) mirrorFaults.push(`step ${steps}: phase ${da.phase}/${db.phase} vs ${st.phase}`);
  if (da.me !== st.scores[0] || da.them !== st.scores[1] || db.me !== st.scores[1] || db.them !== st.scores[0]) mirrorFaults.push(`step ${steps}: scores A ${da.me}-${da.them} B ${db.me}-${db.them} engine ${st.scores}`);
  const expectUp = st.phase === 'flip2' ? [st.A] : [];
  for (const [nm, d] of [['A', da], ['B', db]]) {
    if (JSON.stringify(d.up) !== JSON.stringify(expectUp)) restFaults.push(`step ${steps} ${nm}: up ${d.up} expected ${expectUp}`);
    if (d.hiddenKinds) restFaults.push(`step ${steps} ${nm}: ${d.hiddenKinds} face-down tiles hold a kind`);
  }
  const tile = i => actorPage.locator(`#board .tile[data-i="${i}"]`)[ACT]();
  const acts0 = (await truth())[st.actor === 0 ? 'm1' : 'm2'].acts?.length || 0;

  if (st.phase === 'flip1') await tile(chooseFirst(st));
  else if (st.phase === 'flip2') await tile(chooseSecond(st));
  else if (st.phase === 'decide') {
    const hexes = faceDown(st).filter(i => st.board[i] === 'hex');
    if (!hexPlanned && st.haulPts > 0 && !st.amulets[st.actor] && hexes.length) { hexPlanned = true; tally.tapContinue++; await tile(hexes[0]); }
    else if (st.haulPts >= 8 || rand() < 0.35) { tally.bank++; await actorPage.locator('#bankBtn')[ACT](); }
    else { tally.tapContinue++; await tile(chooseFirst(st)); }
  } else if (st.phase === 'power') {
    const p = st.power;
    if (!tally.skip && (p === 'peek' || p === 'swap') && tally[p] >= 1) { tally.skip++; await actorPage.locator('#powerSkip')[ACT](); }
    else if (p === 'steal') {
      await actorPage.locator('#stealSheet .steal-pair').first()[ACT]();
      tally.steal++;
    } else {
      const [x, y] = faceDown(st).sort(() => rand() - 0.5);
      await tile(x); await tile(y);
      tally[p]++;
      if (p === 'peek' && !peekPrivacy) {
        const actorView = await actorPage.waitForFunction(() => { const l = [...document.querySelectorAll('#board .tile.peek.up .front[data-kind]')]; return l.length === 2 ? l.map(f => f.dataset.kind) : null; }, null, { timeout: 8000, polling: 30 }).then(h => h.jsonValue()).catch(() => null);
        const watchView = await watcher.waitForFunction(() => { const g = document.querySelectorAll('#board .tile.glow'); return g.length === 2 ? { glow: g.length, up: document.querySelectorAll('#board .tile.glow.up').length, kinds: document.querySelectorAll('#board .tile.glow .front[data-kind]').length } : null; }, null, { timeout: 8000, polling: 30 }).then(h => h.jsonValue()).catch(() => null);
        const truthKinds = [st.board[x], st.board[y]];
        peekPrivacy = { actorView, watchView, truthKinds };
        if (process.env.SHOTS) { await actorPage.screenshot({ path: 'test/shots/e2e-peek-actor.png' }); await watcher.screenshot({ path: 'test/shots/e2e-peek-watcher.png' }); }
      }
    }
  }
  await actorPage.waitForFunction(([r, s, k]) => (JSON.parse(localStorage.getItem(`hexed:${r}:${s}`) || '{}').acts || []).length > k, [room, st.actor + 1, acts0], { timeout: 10000, polling: 30 });
  steps++;
  if (steps % 20 === 0) console.log(`  step ${steps}: turn ${st.turnNo}, scores ${st.scores.join('-')}, ${((Date.now() - t0) / 1000).toFixed(0)} s`);
}

const { st: end, m1, m2 } = await truth();
for (const e of end.log) {
  if (e.t === 'hex') tally.hex++;
  if (e.t === 'miss') tally.miss++;
  if (e.t === 'shielded') tally.shielded++;
  if (e.t === 'match' && e.chain >= 2) tally.chain2++;
}
const invalid = end.log.filter(e => e.t === 'invalid').length;
console.log('  tally', JSON.stringify(tally), `steps ${steps}, acts ${m1.acts.length}+${m2.acts.length}, log ${end.log.length}`);
check('full game reached game over', end.phase === 'over', `winner ${end.winner}, scores ${end.scores.join('-')}, turns ${end.turnNo}`);
check('no invalid actions sent', invalid === 0, `${invalid}`);
check('scores and phase mirrored every step', mirrorFaults.length === 0, mirrorFaults.slice(0, 3).join('; ') || `${steps} steps`);
check('at rest: only the open flip is face up; no kind left in face-down tiles', restFaults.length === 0, restFaults.slice(0, 3).join('; '));
check('covered: peek, swap, steal, skip, hex, miss, bank, tap-to-continue',
  ['peek', 'swap', 'steal', 'skip', 'hex', 'miss', 'bank', 'tapContinue'].every(k => tally[k] >= 1), JSON.stringify(tally));
if (peekPrivacy) {
  const { actorView, watchView, truthKinds } = peekPrivacy;
  check('torch: actor sees the 2 true kinds', !!actorView && actorView.slice().sort().join() === truthKinds.slice().sort().join(), `${actorView} vs ${truthKinds}`);
  check('torch: watcher sees 2 glowing tiles, face down, no kind in the page', !!watchView && watchView.up === 0 && watchView.kinds === 0, JSON.stringify(watchView));
} else check('torch peek was exercised', false);

await Promise.all(pages.map(p => p.waitForSelector('#over:not([hidden])', { timeout: 30000 })));
const [oa, ob] = await Promise.all(pages.map(p => p.evaluate(() => ({ w: over.dataset.winner, s: over.dataset.scores, title: document.querySelector('.over-title').textContent }))));
const mirrorW = { me: 'them', them: 'me', draw: 'draw' };
const expectA = end.winner === 2 ? 'draw' : end.winner === 0 ? 'me' : 'them';
check('game over shown on both, winner mirrored', oa.w === expectA && ob.w === mirrorW[oa.w], `A "${oa.title}" / B "${ob.title}"`);
check('game over scores mirrored', oa.s === `${end.scores[0]}-${end.scores[1]}` && ob.s === `${end.scores[1]}-${end.scores[0]}`, `${oa.s} / ${ob.s}`);

// ---------- rematch ----------
await A.locator('#rematchBtn')[ACT]();
await A.waitForFunction(() => over.dataset.rematch === 'waiting', null, { timeout: 10000 });
await B.waitForFunction(() => over.dataset.rematch === 'asked', null, { timeout: 20000 });
check('rematch request reaches the rival', true);
await B.locator('#rematchBtn')[ACT]();
await Promise.all(pages.map(p => p.waitForFunction(() => document.getElementById('over').hidden && document.getElementById('app').dataset.phase === 'flip1' && document.getElementById('gameLabel').textContent === 'Game 2', null, { timeout: 20000 })));
const r2 = await truth();
const [ra, rb] = await Promise.all([dom(A), dom(B)]);
check('rematch starts game 2 on both; first player alternates', r2.match === 1 && r2.st.actor === 1 && ra.me === 0 && rb.me === 0 && ra.up.length === 0, `match ${r2.match}, first seat ${r2.st.actor + 1}`);

const netNoise = s => /WebSocket connection to 'wss:\/\/.*(emqx|hivemq)/i.test(s);
const realErr = { A: errors.A.filter(s => !netNoise(s)), B: errors.B.filter(s => !netNoise(s)) };
if (errors.A.length + errors.B.length > realErr.A.length + realErr.B.length) console.log('  broker connection notices ignored:', errors.A.length + errors.B.length - realErr.A.length - realErr.B.length);
check('no console errors', !realErr.A.length && !realErr.B.length, JSON.stringify(realErr).slice(0, 400));

await browser.close();
const failed = results.filter(r => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} checks passed · ${process.env.BROWSER || 'chromium'}${REDUCED ? ' · reduced motion' : ''} · ${((Date.now() - t0) / 1000).toFixed(0)} s`);
process.exit(failed ? 1 : 0);
