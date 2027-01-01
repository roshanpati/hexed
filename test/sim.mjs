// Bot simulation for HEXED balance. Run: node test/sim.mjs [games] [variant]
// Bots have imperfect memory (they forget), take risks by personality, and use powers simply.
import { computeState, KINDS } from '../engine.js';

const N = Number(process.argv[2] || 1000);
const VARIANT = process.argv[3] || 'base';
let s = 987654321;
const rand = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
const pick = arr => arr[Math.floor(rand() * arr.length)];

// variants to compare (all must total an even board)
const V = {
  base: KINDS,
  hex2: { ...KINDS, hex: { ...KINDS.hex, copies: 2 }, coin: { ...KINDS.coin, copies: 10 } },
  hex6: { ...KINDS, hex: { ...KINDS.hex, copies: 6 }, coin: { ...KINDS.coin, copies: 6 } },
  steal4: { ...KINDS, hand: { ...KINDS.hand, copies: 4 }, coin: { ...KINDS.coin, copies: 6 } },
  pass: KINDS, nobonus: KINDS, bonus2: KINDS,
  flat: { ...KINDS, crown: { ...KINDS.crown, pts: 5 }, goblet: { ...KINDS.goblet, pts: 3 } },
  flatter: { ...KINDS, crown: { ...KINDS.crown, pts: 4 }, goblet: { ...KINDS.goblet, pts: 3 }, coin: { ...KINDS.coin, pts: 2 } },
  hex2steal4: { ...KINDS, hex: { ...KINDS.hex, copies: 2 }, hand: { ...KINDS.hand, copies: 4 }, coin: { ...KINDS.coin, copies: 8 }, goblet: { ...KINDS.goblet, copies: 6 }, seal: { ...KINDS.seal, copies: 4 }, torch: { ...KINDS.torch, copies: 4 } },
  jump: KINDS, cap3: KINDS, jumpcap4: KINDS, jumpsteal4: { ...KINDS, hand: { ...KINDS.hand, copies: 4 }, coin: { ...KINDS.coin, copies: 6 } },
  passsteal4: { ...KINDS, hand: { ...KINDS.hand, copies: 4 }, coin: { ...KINDS.coin, copies: 6 } },
  small: { ...KINDS, goblet: { ...KINDS.goblet, copies: 4 }, coin: { ...KINDS.coin, copies: 6 }, seal: { ...KINDS.seal, copies: 2 } }, // 30 tiles
};
const kinds = V[VARIANT];
const hexPass = VARIANT.startsWith('pass');
const hexJump = VARIANT.includes('jump');
const chainBonus = VARIANT.includes('nobonus') ? 0 : VARIANT.includes('bonus2') ? 2 : undefined;
const maxChain = VARIANT.includes('cap3') ? 3 : VARIANT.includes('cap4') ? 4 : 0;
const EQ = process.env.EQ === '1';

function persona() {
  return { rem: EQ ? Number(process.env.REM || 0.75) : 0.55 + rand() * 0.4, forget: EQ ? Number(process.env.FORGET || 0.05) : 0.02 + rand() * 0.08, risk: process.env.SAME ? 7 : 3 + Math.floor(rand() * 10), careful: process.env.SAME ? true : rand() < 0.5 };
}

function playGame(seed, first, P) {
  const acts = [[], []];
  const mem = [new Map(), new Map()];
  let st = computeState(seed, acts[0], acts[1], first, { kinds, chainBonus });
  let seen = 0, guard = 0, leadChanges = 0, lastLead = -1; const snaps = []; let turnStart = [0, 0], bigTurn = 0;
  const learn = (who, pos, kind, p) => { if (rand() < p) mem[who].set(pos, kind); };
  while (st.phase !== 'over' && guard++ < 2000) {
    const me = st.actor, M = mem[me], Pm = P[me];
    const down = []; st.gone.forEach((g, i) => { if (!g) down.push(i); });
    const known = down.filter(i => M.has(i));
    const unknown = down.filter(i => !M.has(i));
    const knownSafe = known.filter(i => M.get(i) !== 'hex');
    const byKind = {}; knownSafe.forEach(i => (byKind[M.get(i)] ||= []).push(i));
    const knownPair = Object.values(byKind).find(v => v.length >= 2);
    let a;
    if (st.phase === 'flip1') {
      if (knownPair) a = 'f' + knownPair[0];
      else a = 'f' + (unknown.length ? pick(unknown) : pick(knownSafe.length ? knownSafe : down));
    } else if (st.phase === 'flip2') {
      const kA = st.board[st.A];
      const mate = knownSafe.find(i => i !== st.A && M.get(i) === kA);
      const safeOther = knownSafe.filter(i => i !== st.A);
      const unk = unknown.filter(i => i !== st.A);
      if (mate !== undefined) a = 'f' + mate;
      else if (Pm.careful && st.haulPts >= Pm.risk && safeOther.length) a = 'f' + pick(safeOther);
      else a = 'f' + (unk.length ? pick(unk) : pick(safeOther.length ? safeOther : down.filter(i => i !== st.A)));
    } else if (st.phase === 'decide') {
      a = knownPair || st.haulPts < Pm.risk ? 'c' : 's';
    } else if (st.phase === 'power') {
      if (st.power === 'steal') {
        const b = st.banks[1 - me]; let j = 0; b.forEach((p, i) => { if (p.pts > b[j].pts) j = i; }); a = 't' + j;
      } else {
        const pool = unknown.length >= 2 ? unknown : down;
        const x = pick(pool); let y = pick(pool); let tries = 0; while (y === x && tries++ < 20) y = pick(down);
        if (x === y) a = 'k'; else a = (st.power === 'peek' ? 'p' : 'w') + x + '.' + y;
      }
    }
    acts[me].push(a);
    st = computeState(seed, acts[0], acts[1], first, { kinds, chainBonus });
    // memory updates from new events
    for (; seen < st.log.length; seen++) {
      const e = st.log[seen];
      if (e.t === 'flip') { learn(e.actor, e.at, e.kind, 0.95); learn(1 - e.actor, e.at, e.kind, P[1 - e.actor].rem); }
      if (e.t === 'match') for (const w of [0, 1]) e.at.forEach(i => mem[w].delete(i));
      if (e.t === 'power' && e.power === 'peek' && e.at) e.at.forEach((i, j) => learn(e.actor, i, e.kinds[j], 0.95));
      if (e.t === 'power' && e.power === 'swap' && e.at) for (const w of [0, 1]) {
        const [x, y] = e.at, kx = mem[w].get(x), ky = mem[w].get(y);
        if (rand() < P[w].rem) { mem[w].delete(x); mem[w].delete(y); if (ky) mem[w].set(x, ky); if (kx) mem[w].set(y, kx); }
        else { mem[w].delete(x); mem[w].delete(y); }
      }
      if (e.t === 'turnEnd') { const sc = [0,1].map(w => st.banks[w].reduce((a, p) => a + p.pts, 0)); snaps.push(sc); }
      if (e.t === 'jump') for (const w of [0, 1]) mem[w].delete(e.from);
      if (e.t === 'turnEnd') for (const w of [0, 1]) for (const k of [...mem[w].keys()]) if (rand() < P[w].forget) mem[w].delete(k);
    }
    const lead = st.scores[0] === st.scores[1] ? lastLead : st.scores[0] > st.scores[1] ? 0 : 1;
    if (lastLead >= 0 && lead !== lastLead) leadChanges++;
    lastLead = lead;
  }
  // biggest single-turn gain
  let prev = [0, 0]; for (const sc of snaps) { bigTurn = Math.max(bigTurn, sc[0] - prev[0], sc[1] - prev[1]); prev = sc; }
  const at = snaps[Math.floor(snaps.length * 2 / 3)] || [0, 0];
  return { st, leadChanges, guard, bigTurn, at23: at };
}

const R = { games: 0, seatWins: [0, 0, 0], firstWins: 0, turns: [], acts: [], busts: [], saves: 0, steals: 0, margins: [], scores: [], chains: [], lead: [], lost: [], stuck: 0, betterMemWins: 0, betterMemGames: 0, riskWins: 0, riskGames: 0 };
for (let g = 0; g < N; g++) {
  const P = [persona(), persona()];
  const first = g % 2;
  const { st, leadChanges, guard, bigTurn, at23 } = playGame('SIM' + g, first, P);
  if (st.phase !== 'over') { R.stuck++; continue; }
  // invariants: every claimed pair is banked or lost to a hex; replay is identical
  const matched = st.log.filter(e => e.t === 'match').length;
  const lost = st.log.filter(e => e.t === 'hex').reduce((a, e) => a + e.lost.length, 0);
  const banked = st.banks[0].length + st.banks[1].length;
  if (matched !== banked + lost) { R.err = (R.err || 0) + 1; if (R.err < 3) console.error('pair count mismatch', g, matched, banked, lost); }
  if (st.gone.filter(Boolean).length !== matched * 2) { R.err = (R.err || 0) + 1; }
  if (!st.board.every((k, i) => st.gone[i] || k === 'hex')) { R.err = (R.err || 0) + 1; console.error('pairs left at end', g); }
  R.games++;
  (R.big ||= []).push(bigTurn); R.cb = (R.cb || 0) + (st.winner < 2 && at23[st.winner] < at23[1 - st.winner] ? 1 : 0); R.share = (R.share || []); R.share.push(bigTurn / Math.max(1, st.scores[st.winner < 2 ? st.winner : 0]));
  R.seatWins[st.winner]++;
  if (st.winner === first) R.firstWins++;
  R.turns.push(st.turnNo + 1); R.acts.push(st.used[0] + st.used[1]);
  R.busts.push(st.stats.busts[0] + st.stats.busts[1]);
  R.saves += st.stats.saves[0] + st.stats.saves[1]; R.steals += st.stats.steals[0] + st.stats.steals[1];
  R.margins.push(Math.abs(st.scores[0] - st.scores[1])); R.scores.push(...st.scores);
  R.chains.push(...st.stats.bestChain); R.lead.push(leadChanges); R.lost.push(st.stats.lost[0] + st.stats.lost[1]);
  if (Math.abs(P[0].risk - P[1].risk) >= 5 && st.winner < 2) { R.riskGames++; if (st.winner === (P[0].risk > P[1].risk ? 0 : 1)) R.riskWins++; }
  if (Math.abs(P[0].rem - P[1].rem) > 0.2 && st.winner < 2) { R.betterMemGames++; if (st.winner === (P[0].rem > P[1].rem ? 0 : 1)) R.betterMemWins++; }
}
const med = a => { const x = a.slice().sort((p, q) => p - q); return x[Math.floor(x.length / 2)]; };
const mean = a => (a.reduce((p, q) => p + q, 0) / a.length).toFixed(1);
const pct = (a, b) => (100 * a / b).toFixed(1) + '%';
console.log(`variant=${VARIANT} games n=${R.games} stuck=${R.stuck} invariant errors=${R.err || 0}`);
console.log(`first player wins ${pct(R.firstWins, R.games)} | draws ${R.seatWins[2]}`);
console.log(`turns median ${med(R.turns)} (actions median ${med(R.acts)}) | busts/game mean ${mean(R.busts)} | points lost to hexes/game mean ${mean(R.lost)}`);
console.log(`score median ${med(R.scores)} | margin median ${med(R.margins)}, margin<=5 ${pct(R.margins.filter(m => m <= 5).length, R.margins.length)} | lead changes/game mean ${mean(R.lead)}`);
console.log(`best chain per player median ${med(R.chains)}, >=4: ${pct(R.chains.filter(c => c >= 4).length, R.chains.length)} | steals/game ${(R.steals / R.games).toFixed(2)} | amulet saves/game ${(R.saves / R.games).toFixed(2)}`);
console.log(`biggest single turn median ${med(R.big)} pts (${(100*med(R.share)).toFixed(0)}% of winner score) | winner was behind at 2/3 of the game: ${pct(R.cb, R.games)}`);
console.log(`better-memory player wins ${pct(R.betterMemWins, R.betterMemGames)} (n=${R.betterMemGames} games with memory gap > 0.2) | bolder player wins ${pct(R.riskWins, R.riskGames)} (n=${R.riskGames})`);
