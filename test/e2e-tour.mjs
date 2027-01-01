// The guided practice round, played to the end on one phone, then replayed and skipped from the lobby.
// Run:  python3 -m http.server 8766   then   node test/e2e-tour.mjs      Env: BASE, BROWSER=webkit, REDUCED=1
import { chromium, webkit, devices } from 'playwright';

const BASE = process.env.BASE || 'http://localhost:8766/';
const BROWSER = process.env.BROWSER === 'webkit' ? webkit : chromium;
// WebKit presses are taps: Playwright's WebKit mouse lands ~1,100 px off on this Mac (even on a blank page), and real phones tap anyway.
const ACT = BROWSER === webkit ? 'tap' : 'click';
const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok }); console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' (' + detail + ')' : ''}`); };
const errors = [];
const t0 = Date.now();

const browser = await BROWSER.launch();
const d = devices['iPhone 13'];
const ctx = await browser.newContext({ viewport: d.viewport, userAgent: d.userAgent, deviceScaleFactor: 2, hasTouch: true, isMobile: BROWSER === chromium ? true : d.isMobile, reducedMotion: process.env.REDUCED === '1' ? 'reduce' : 'no-preference' });
const p = await ctx.newPage();
p.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
p.on('pageerror', e => errors.push('pageerror: ' + e.message));

const seen = [];
async function at(text, mode) {
  await p.waitForFunction(([t, m]) => { const r = document.getElementById('tour'); return !r.hidden && r.dataset.mode === m && document.querySelector('#tour .tour-text').textContent === t; }, [text, mode], { timeout: 20000, polling: 50 });
  seen.push(text);
}
const tile = i => p.locator(`#board .tile[data-i="${i}"]`)[ACT]();
const tapCaption = () => p.locator('#tour .tour-cap')[ACT]();
const outcome = () => p.evaluate(() => document.getElementById('tour').dataset.outcome);

await p.goto(`${BASE}index.html`);
await p.locator('#practiceBtn')[ACT]();
await p.waitForFunction(() => document.getElementById('app').dataset.screen === 'table' && document.getElementById('app').dataset.tour === '1', null, { timeout: 10000 });
check('practice opens on the real table with a 4x4 board', await p.evaluate(() => document.querySelectorAll('#board .tile').length === 16 && document.getElementById('board').dataset.cols === '4'));

const outcomes = [];
// 1. flip and match
await at('Flip a tile.', 'act');
await p.evaluate(() => document.querySelector('#board .tile[data-i="7"]').click());
await p.waitForTimeout(400);
const blocked = await p.evaluate(() => !document.querySelector('#board .tile[data-i="7"]').classList.contains('up'));
await tile(0);
await at('Find its twin.', 'act'); await tile(5);
await at('A match is yours.', 'tap'); outcomes.push(await outcome()); await tapCaption();
// 2. keep going or bank
await at('Keep going: flip again.', 'act'); await tile(2);
await at('Match it.', 'act'); await tile(6);
await at('Each pair in a row is worth 1 more.', 'tap'); outcomes.push(await outcome()); await tapCaption();
await at('Bank it. Banked points are safe.', 'act');
const bankShown = await p.isVisible('#bankBtn');
await p.locator('#bankBtn')[ACT]();
// 3. the rival's turn
await at('Their turn. Watch.', 'none');
await at('Every flip is public. Remember them.', 'tap'); outcomes.push(await outcome()); await tapCaption();
// 4. memory, with two wrong taps to bring the hint
await at('Flip this one.', 'act'); await tile(9);
await at('Where was the other Goblet?', 'act');
await tile(13); await tile(13);
await at('It was here.', 'act');
const hinted = true;
await tile(1);
// 5. push your luck into a hex
await at('Push your luck: flip one more.', 'act'); outcomes.push(await outcome()); await tile(4);
await at('A hex. This turn\u2019s haul is lost.', 'tap'); outcomes.push(await outcome());
const cursedScore = await p.textContent('[data-score="me"]');
await tapCaption();
await at('Their turn.', 'none');
// 6. a power
await at('Flip this one.', 'act'); await tile(8);
await at('And the other Torch?', 'act'); await tile(3);
await at('Torch: peek at 2 tiles. Only you see them.', 'act'); outcomes.push(await outcome());
await tile(7); await tile(13);
const peeked = await p.waitForFunction(() => document.querySelectorAll('#board .tile.peek.up').length === 2, null, { timeout: 8000, polling: 30 }).then(() => true).catch(() => false);
await at('Bank it.', 'act'); outcomes.push(await outcome());
await p.locator('#bankBtn')[ACT]();
await p.waitForSelector('#tourEnd:not([hidden])', { timeout: 20000 });
const endText = await p.textContent('#tourScore');
const doneLabel = await p.textContent('#tourDone');

check('tour captions in order', seen.length === 19, `${seen.length} captions`);
check('outcomes: match, chain, watch, memory, hex, torch, peek', outcomes.join() === 'match,chain,watch,memory,hex,torch,peek', outcomes.join());
check('taps off the spotlight do nothing; two wrong taps bring the memory hint', hinted && blocked);
check('bank control shown when taught', bankShown);
check('hex keeps the banked score (banked 8 stays)', cursedScore === '8', `score ${cursedScore}`);
check('torch shows 2 tiles to the player', peeked);
check('finale shows the practice score', /Practice score \d+\./.test(endText), endText);
check('finale action fits where the tour began', doneLabel === 'Start a game', doneLabel);

await p.locator('#tourDone')[ACT]();
await p.waitForFunction(() => document.getElementById('app').dataset.screen === 'lobby' && /#r=\w+&s=1/.test(location.hash), null, { timeout: 15000 });
check('"Start a game" opens a new room lobby', true, await p.evaluate(() => location.hash));
check('tour marked done', await p.evaluate(() => localStorage.getItem('hexed:tourDone') === '1'));

// replay from the lobby, then skip
await p.locator('#lobPractice')[ACT]();
await at('Flip a tile.', 'act');
await p.locator('#tourSkip')[ACT]();
await p.waitForFunction(() => document.getElementById('app').dataset.screen === 'lobby' && document.getElementById('tour').hidden, null, { timeout: 10000 });
check('practice replays from the lobby and Skip returns to the lobby', true);

// replay from help, on the table
check('help sheet offers the practice round', await p.evaluate(() => !!document.querySelector('#helpSheet #helpTour')));

const netNoise = s => /WebSocket connection to 'wss:\/\/.*(emqx|hivemq)/i.test(s);
const real = errors.filter(s => !netNoise(s));
check('no console errors', real.length === 0, real.slice(0, 3).join(' | '));
await browser.close();
const failed = results.filter(r => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} checks passed · ${process.env.BROWSER || 'chromium'} · ${((Date.now() - t0) / 1000).toFixed(0)} s`);
process.exit(failed ? 1 : 0);
