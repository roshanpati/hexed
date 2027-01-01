// Screenshots of every key moment at 4 sizes, plus one contact sheet.
// States are reached by giving both phones saved docs (the same storage net.js keeps), built here with the engine.
// Run:  python3 -m http.server 8766   then   node test/shots.mjs        Env: BASE, REDUCED=1
// Output: test/shots/<size>-<moment>.png and test/shots/contact-sheet.png
import { chromium, devices } from 'playwright';
import { computeState } from '../engine.js';
import { mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

const BASE = process.env.BASE || 'http://localhost:8766/';
const OUT = new URL('./shots/', import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });
const SIZES = [
  { id: '390x844', w: 390, h: 844, mobile: true },
  { id: '360x740', w: 360, h: 740, mobile: true },
  { id: '820x1180', w: 820, h: 1180, mobile: true },
  { id: '1440x900', w: 1440, h: 900, mobile: false },
];
const MOMENTS = ['landing', 'lobby', 'table-a', 'table-b', 'peek-actor', 'peek-watcher', 'hex', 'over'];

// ---------- states, played by a seeded bot against the engine ----------
function makeRand(s) { return () => { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648; }; }
function playUntil(room, stop, seed = 7) {
  const rand = makeRand(seed), acts = [[], []];
  const faceDown = st => st.board.map((_, i) => i).filter(i => !st.gone[i] && i !== st.A);
  const pick = l => l[Math.floor(rand() * l.length)];
  for (let n = 0; n < 600; n++) {
    const st = computeState(`${room}:0`, acts[0], acts[1], 0);
    if (stop(st)) return { st, acts };
    if (st.phase === 'over') return null;
    const me = acts[st.actor], fd = faceDown(st);
    const pairs = () => { const by = {}; for (const i of fd) if (st.board[i] !== 'hex') (by[st.board[i]] ||= []).push(i); return Object.values(by).filter(l => l.length > 1); };
    const first = () => { const p = pairs(); return p.length && rand() < 0.6 ? pick(p)[0] : pick(fd); };
    if (st.phase === 'flip1') me.push('f' + first());
    else if (st.phase === 'flip2') { const tw = fd.filter(i => st.board[i] === st.board[st.A]); me.push('f' + (tw.length && rand() < 0.6 ? tw[0] : pick(fd))); }
    else if (st.phase === 'decide') { if (st.haulPts >= 7 || rand() < 0.3) me.push('s'); else me.push('c', 'f' + first()); }
    else if (st.phase === 'power') {
      if (st.power === 'steal') me.push('t0');
      else { const [a, b] = fd.slice().sort(() => rand() - 0.5); me.push((st.power === 'peek' ? 'p' : 'w') + a + '.' + b); }
    }
  }
  return null;
}
function findState(room, stop) { for (let s = 1; s < 60; s++) { const r = playUntil(room, stop, s); if (r) return r; } throw new Error('no state for ' + room); }
const docsFor = (acts, names = ['Ana', 'Ben']) => [0, 1].map(i => ({ v: 1, seq: acts[i].length + 2, name: names[i], match: 0, acts: acts[i], emote: null }));
const code = () => 'S' + Math.random().toString(36).slice(2, 8).toUpperCase();

// ---------- browser ----------
const browser = await chromium.launch();
const errors = [];
async function seat(size, name) {
  const d = devices['iPhone 13'];
  const ctx = await browser.newContext({
    viewport: { width: size.w, height: size.h }, deviceScaleFactor: 2, hasTouch: size.mobile, isMobile: size.mobile,
    userAgent: size.mobile ? d.userAgent : undefined, reducedMotion: process.env.REDUCED === '1' ? 'reduce' : 'no-preference',
  });
  await ctx.addInitScript(nm => { try { localStorage.setItem('hexed:name', nm); localStorage.setItem('hexed:tourDone', '1'); } catch {} }, name);
  const p = await ctx.newPage();
  p.on('console', m => { if (m.type() === 'error' && !/WebSocket connection/.test(m.text())) errors.push(`${size.id} ${name}: ${m.text()}`); });
  p.on('pageerror', e => errors.push(`${size.id} ${name}: ${e.message}`));
  await p.goto(BASE + 'index.html');
  return p;
}
async function open(p, room, s, docs) {
  await p.evaluate(([room, s, docs]) => {
    if (docs) { localStorage.setItem(`hexed:${room}:${s}`, JSON.stringify(docs[s - 1])); localStorage.setItem(`hexed:${room}:${s}:peer`, JSON.stringify(docs[2 - s])); }
  }, [room, s, docs]);
  await p.goto(`${BASE}index.html?v=${room}#r=${room}&s=${s}`);
}
const onTable = p => p.waitForFunction(() => document.getElementById('app').dataset.screen === 'table' && !document.getElementById('app').dataset.busy, null, { timeout: 30000 });
const shot = (p, size, m) => p.screenshot({ path: `${OUT}${size.id}-${m}.png` });

for (const size of SIZES) {
  const t = Date.now();
  const A = await seat(size, 'Ana'), B = await seat(size, 'Ben');
  // landing: the arrival story plays once, then rests
  await A.goto(BASE + 'index.html?landing'); await A.waitForTimeout(5200); await shot(A, size, 'landing');
  // lobby
  await open(A, code(), 1, null);
  await A.waitForFunction(() => document.getElementById('app').dataset.screen === 'lobby' && document.getElementById('inviteLink').value.length > 0);
  await A.waitForTimeout(600); await shot(A, size, 'lobby');
  // mid-game: Ana is deciding with a haul at risk
  let room = code();
  let { st, acts } = findState(room, s => s.turnNo >= 3 && s.faceDownCount >= 20 && s.phase === 'decide' && s.actor === 0 && s.haul.length >= 2 && s.banks[1].length >= 1);
  let docs = docsFor(acts);
  await open(A, room, 1, docs); await open(B, room, 2, docs);
  await Promise.all([onTable(A), onTable(B)]); await A.waitForTimeout(1200);
  await shot(A, size, 'table-a'); await shot(B, size, 'table-b');
  // torch peek: the actor sees 2 tiles, the watcher sees them glow
  room = code();
  ({ st, acts } = findState(room, s => s.phase === 'power' && s.power === 'peek' && s.turnNo >= 2 && s.faceDownCount >= 16));
  docs = docsFor(acts);
  await open(A, room, 1, docs); await open(B, room, 2, docs);
  await Promise.all([onTable(A), onTable(B)]);
  const actor = [A, B][st.actor], watcher = [A, B][1 - st.actor];
  await actor.waitForFunction(() => document.getElementById('app').dataset.canAct === '1', null, { timeout: 20000 });
  const fd = st.board.map((_, i) => i).filter(i => !st.gone[i]);
  await actor.locator(`#board .tile[data-i="${fd[Math.floor(fd.length / 3)]}"]`).click();
  await actor.locator(`#board .tile[data-i="${fd[Math.floor(fd.length * 2 / 3)]}"]`).click();
  await actor.waitForSelector('#board .tile.peek.up', { timeout: 8000 }); await actor.waitForTimeout(450);
  await shot(actor, size, 'peek-actor');
  await watcher.waitForSelector('#board .tile.glow', { timeout: 15000 }); await watcher.waitForTimeout(300);
  await shot(watcher, size, 'peek-watcher');
  // hex: the actor pushes on and flips a hex with a haul at risk
  room = code();
  ({ st, acts } = findState(room, s => s.phase === 'decide' && s.actor === 0 && s.haulPts >= 5 && !s.amulets[0] && s.turnNo >= 2 && s.faceDownCount >= 14));
  docs = docsFor(acts);
  await open(A, room, 1, docs);
  await onTable(A);
  await A.waitForFunction(() => document.getElementById('app').dataset.canAct === '1', null, { timeout: 20000 });
  const hexAt = st.board.findIndex((k, i) => k === 'hex' && !st.gone[i]);
  await A.locator(`#board .tile[data-i="${hexAt}"]`).click();
  await A.waitForSelector('#board.cursed', { timeout: 8000 }); await A.waitForTimeout(380);
  await shot(A, size, 'hex');
  // game over
  room = code();
  ({ st, acts } = findState(room, s => s.phase === 'over' && s.winner === 0));
  docs = docsFor(acts);
  await open(A, room, 1, docs);
  await A.waitForSelector('#over:not([hidden])', { timeout: 30000 }); await A.waitForTimeout(1800);
  await shot(A, size, 'over');
  await A.context().close(); await B.context().close();
  console.log(`  ${size.id}: ${MOMENTS.length} shots, ${((Date.now() - t) / 1000).toFixed(0)} s`);
}
await browser.close();

// ---------- contact sheet (rows: sizes, columns: moments) ----------
execFileSync('python3', ['-c', `
import sys
from PIL import Image, ImageDraw
out, sizes, moments = sys.argv[1], sys.argv[2].split(','), sys.argv[3].split(',')
H = 420
cells = [[Image.open(f"{out}{s}-{m}.png") for m in moments] for s in sizes]
widths = [max(int(c.width * H / c.height) for c in [row[j] for row in cells]) for j in range(len(moments))]
sheet = Image.new('RGB', (sum(widths) + 12 * (len(moments) + 1), (H + 34) * len(sizes) + 40), (236, 238, 242))
d = ImageDraw.Draw(sheet)
x = 12
for j, m in enumerate(moments):
    d.text((x, 12), m, fill=(20, 20, 20)); x += widths[j] + 12
for i, row in enumerate(cells):
    x, y = 12, 40 + i * (H + 34)
    d.text((12, y), sizes[i], fill=(90, 90, 90))
    for j, c in enumerate(row):
        t = c.resize((int(c.width * H / c.height), H))
        sheet.paste(t, (x, y + 16)); x += widths[j] + 12
sheet.save(out + 'contact-sheet.png')
print('contact sheet', sheet.size)
`, OUT, SIZES.map(s => s.id).join(','), MOMENTS.join(',')], { stdio: 'inherit' });
console.log(errors.length ? 'console errors:\n' + errors.join('\n') : 'no console errors');
process.exit(errors.length ? 1 : 0);
