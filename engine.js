// HEXED — pure, deterministic rules engine.
// A face-down grid of relic tiles. On your turn flip two: a matching pair is yours and may fire a power.
// Keep going for a growing chain bonus, or stop and bank. Flip a hex and everything found this turn is lost.
// The whole game is derived from: seed + each seat's flat list of actions (only the active seat acts).

export const COLS = 6, ROWS = 6, SIZE = COLS * ROWS;

export const KINDS = {
  crown:  { id: 'crown',  name: 'Crown',  pts: 5, copies: 2, power: null,     text: 'Worth 5.' },
  goblet: { id: 'goblet', name: 'Goblet', pts: 3, copies: 6, power: null,     text: 'Worth 3.' },
  coin:   { id: 'coin',   name: 'Coins',  pts: 2, copies: 8, power: null,     text: 'Worth 2.' },
  torch:  { id: 'torch',  name: 'Torch',  pts: 1, copies: 4, power: 'peek',   text: 'Peek at 2 tiles. Only you see them.' },
  mirror: { id: 'mirror', name: 'Mirror', pts: 1, copies: 4, power: 'swap',   text: 'Swap 2 face-down tiles.' },
  hand:   { id: 'hand',   name: 'Hand',   pts: 1, copies: 2, power: 'steal',  text: 'Steal a pair from your rival.' },
  amulet: { id: 'amulet', name: 'Amulet', pts: 1, copies: 2, power: 'shield', text: 'Your next hex is harmless.' },
  seal:   { id: 'seal',   name: 'Seal',   pts: 1, copies: 4, power: 'seal',   text: 'Bank everything found this turn.' },
  hex:    { id: 'hex',    name: 'Hex',    pts: 0, copies: 4, power: null,     text: 'Lose everything found this turn.' },
};
export const KIND_IDS = Object.keys(KINDS);
export const CHAIN_BONUS = 1;   // each pair after the first in one turn scores +1 more than the last

export const RULES_SHORT = [
  'Flip two tiles. A match is yours.',
  'Match again for a bigger chain bonus, or stop and bank.',
  'Flip a hex: lose everything found this turn.',
  'Power pairs fire when you match them.',
  'Board cleared: most points wins.',
];

// ---------- seeded random (same generator as SWIPE) ----------
function hashSeed(str) {
  let h = 1779033703 ^ str.length;
  for (let i = 0; i < str.length; i++) { h = Math.imul(h ^ str.charCodeAt(i), 3432918353); h = (h << 13) | (h >>> 19); }
  h = Math.imul(h ^ (h >>> 16), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909);
  return (h ^= h >>> 16) >>> 0;
}
export function rng(seedStr) {
  let a = hashSeed(seedStr);
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function shuffle(arr, rand) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

export function dealBoard(seed, kinds = KINDS) {
  const tiles = [];
  for (const k of Object.keys(kinds)) for (let i = 0; i < kinds[k].copies; i++) tiles.push(k);
  return shuffle(tiles, rng(seed + ':board'));
}

/** Points of a pair = base + chain bonus for its place in the turn (0-based index k). */
export function pairPoints(kind, k, kinds = KINDS, bonus = CHAIN_BONUS) { return kinds[kind].pts + k * bonus; }

export function bankTotal(bank) { return bank.reduce((s, p) => s + p.pts, 0); }

/** Kinds that still have a matchable pair face-down on the board. */
function pairsLeft(board, gone) {
  const c = {};
  board.forEach((k, i) => { if (!gone[i] && k !== 'hex') c[k] = (c[k] || 0) + 1; });
  return Object.values(c).some(n => n >= 2);
}

/**
 * Derive the full game state.
 * Actions (strings) by the seat whose turn it is:
 *   'f<i>'      flip tile i                      (phase flip1 / flip2)
 *   'c' | 's'   continue / stop and bank          (phase decide)
 *   'p<a>.<b>'  torch: peek tiles a and b         (phase power, power peek)
 *   'w<a>.<b>'  mirror: swap tiles a and b        (phase power, power swap)
 *   't<j>'      hand: steal rival's bank pair j   (phase power, power steal)
 *   'k'         skip the pending power            (phase power)
 * Invalid actions are skipped (consumed, no effect, logged as 'invalid').
 * @param {string} seed      room + ':' + match number
 * @param {string[]} acts1   seat 1's actions, in order
 * @param {string[]} acts2   seat 2's actions, in order
 * @param {0|1} first        seat index that starts
 */
export function computeState(seed, acts1 = [], acts2 = [], first = 0, opts = {}) {
  const kinds = opts.kinds || KINDS;
  const board = opts.board ? opts.board.slice() : dealBoard(seed, kinds);   // opts.board: fixed layout for tests
  const gone = new Array(board.length).fill(false);
  const banks = [[], []];
  const amulets = [0, 0];
  const acts = [acts1, acts2];
  const ptr = [0, 0];
  const log = [];
  let actor = first;
  let phase = 'flip1';
  let A = -1;                 // first flipped tile this attempt
  let haul = [];              // pairs found this turn, not yet banked
  let chain = 0;              // pairs claimed this turn (for the bonus)
  let power = null;           // pending power
  let turnNo = 0;
  let winner = -1;
  const stats = { busts: [0, 0], saves: [0, 0], steals: [0, 0], bestChain: [0, 0], lost: [0, 0] };

  const faceDown = i => Number.isInteger(i) && i >= 0 && i < board.length && !gone[i];
  const ev = (e) => { log.push({ ...e, actor, turn: turnNo }); };

  function endTurn(reason) {
    if (haul.length) banks[actor].push(...haul);
    haul = []; chain = 0; A = -1; power = null;
    ev({ t: 'turnEnd', reason });
    actor = 1 - actor; phase = 'flip1'; turnNo++;
  }
  function bust(at) {
    const lostPts = bankTotal(haul);
    stats.busts[actor]++; stats.lost[actor] += lostPts;
    ev({ t: 'hex', at, lost: haul.slice(), lostPts, other: A >= 0 && A !== at ? A : -1 });
    haul = [];
    endTurn('hex');
  }
  function checkOver() {
    if (pairsLeft(board, gone)) return false;
    if (haul.length) banks[actor].push(...haul);
    haul = [];
    const s = [bankTotal(banks[0]), bankTotal(banks[1])];
    if (s[0] !== s[1]) winner = s[0] > s[1] ? 0 : 1;
    else if (banks[0].length !== banks[1].length) winner = banks[0].length > banks[1].length ? 0 : 1;
    else winner = 2; // draw
    phase = 'over';
    ev({ t: 'over', scores: s, winner });
    return true;
  }

  // Interleave: always read the next action of whoever must act.
  let guard = 0;
  while (phase !== 'over' && ptr[actor] < acts[actor].length && guard++ < 5000) {
    const a = String(acts[actor][ptr[actor]++]);
    const code = a[0];
    const nums = a.slice(1).split('.').map(Number);

    if ((phase === 'flip1' || phase === 'flip2') && code === 'f' && faceDown(nums[0]) && nums[0] !== A) {
      const i = nums[0], k = board[i];
      ev({ t: 'flip', at: i, kind: k, which: phase === 'flip1' ? 1 : 2 });
      if (k === 'hex') {
        if (amulets[actor] > 0) { amulets[actor]--; stats.saves[actor]++; ev({ t: 'shielded', at: i }); continue; }
        bust(i); continue;
      }
      if (phase === 'flip1') { A = i; phase = 'flip2'; continue; }
      // second flip
      if (board[A] === k) {
        gone[A] = gone[i] = true;
        const pair = { kind: k, pts: pairPoints(k, chain, kinds, opts.chainBonus ?? CHAIN_BONUS), chain, at: [A, i], by: actor };
        haul.push(pair); chain++;
        stats.bestChain[actor] = Math.max(stats.bestChain[actor], chain);
        ev({ t: 'match', at: [A, i], kind: k, pts: pair.pts, chain });
        A = -1;
        const pw = kinds[k].power;
        if (pw === 'shield') { amulets[actor]++; ev({ t: 'power', power: pw }); }
        if (pw === 'seal') { banks[actor].push(...haul); ev({ t: 'power', power: pw, banked: haul.length }); haul = []; }
        if (checkOver()) continue;
        if ((pw === 'peek' || pw === 'swap') && Array.from(gone).filter(g => !g).length >= 2) { power = pw; phase = 'power'; continue; }
        if (pw === 'steal' && banks[1 - actor].length) { power = pw; phase = 'power'; continue; }
        phase = 'decide';
      } else {
        ev({ t: 'miss', at: [A, i] });
        endTurn('miss');
      }
      continue;
    }

    if (phase === 'decide' && (code === 'c' || code === 's')) {
      if (code === 'c') { ev({ t: 'continue' }); phase = 'flip1'; }
      else endTurn('stop');
      continue;
    }

    if (phase === 'power') {
      if (code === 'k') { ev({ t: 'power', power, skipped: true }); power = null; phase = 'decide'; continue; }
      if (power === 'peek' && code === 'p' && faceDown(nums[0]) && faceDown(nums[1]) && nums[0] !== nums[1]) {
        ev({ t: 'power', power, at: [nums[0], nums[1]], kinds: [board[nums[0]], board[nums[1]]] }); // kinds: show to actor only
        power = null; phase = 'decide'; continue;
      }
      if (power === 'swap' && code === 'w' && faceDown(nums[0]) && faceDown(nums[1]) && nums[0] !== nums[1]) {
        const [x, y] = nums; [board[x], board[y]] = [board[y], board[x]];
        ev({ t: 'power', power, at: [x, y] });
        power = null; phase = 'decide'; continue;
      }
      if (power === 'steal' && code === 't' && Number.isInteger(nums[0]) && banks[1 - actor][nums[0]]) {
        const [p] = banks[1 - actor].splice(nums[0], 1);
        haul.push({ ...p, stolen: true });
        stats.steals[actor]++;
        ev({ t: 'power', power, pair: p });
        power = null; phase = 'decide'; continue;
      }
    }
    ev({ t: 'invalid', a });
  }

  const scores = [bankTotal(banks[0]), bankTotal(banks[1])];
  return {
    seed, first, phase, actor, A, power, turnNo,
    // what the table shows: tile kinds only for tiles currently face up or gone; the UI hides the rest
    board, gone,
    banks, haul, haulPts: bankTotal(haul), chain, amulets,
    scores, winner, stats,
    log,
    used: [ptr[0], ptr[1]],                                  // actions consumed per seat
    nextChainPts: (k) => pairPoints(k, chain, kinds),
    hexesLeft: board.filter((k, i) => k === 'hex' && !gone[i]).length,
    faceDownCount: gone.filter(g => !g).length,
  };
}

/** Valid actions for the actor right now (for bots, tests and UI enabling). */
export function legalActions(st) {
  if (st.phase === 'over') return [];
  const down = []; st.gone.forEach((g, i) => { if (!g) down.push(i); });
  if (st.phase === 'flip1') return down.map(i => 'f' + i);
  if (st.phase === 'flip2') return down.filter(i => i !== st.A).map(i => 'f' + i);
  if (st.phase === 'decide') return ['c', 's'];
  if (st.phase === 'power') {
    if (st.power === 'steal') return [...st.banks[1 - st.actor].map((_, j) => 't' + j), 'k'];
    return ['k']; // peek/swap take any two face-down tiles: 'p<a>.<b>' / 'w<a>.<b>'
  }
  return [];
}

/*
UI notes:
- Never show tile kinds that are face down; flipped tiles show briefly (miss: ~1.2 s, then face down again).
  Remembering them is the game. `log` carries every flip with its kind, in order, for animation.
- A 'power' event with power 'peek' carries `kinds`: show them ONLY on the actor's phone; the rival sees which tiles glowed.
- Seat 1 = index 0. `first` alternates by match number.
*/
