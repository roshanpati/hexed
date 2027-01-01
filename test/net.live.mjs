// Live two-seat HEXED test over the real public brokers. Run: node test/net.live.mjs
// Each seat acts only when ITS OWN derived state says it is its turn (as the phones do).
// Seat 2 reloads mid-game with empty storage and must recover its actions before acting again.
// Cases: both brokers; HiveMQ only; EMQX only.
import mqtt from 'mqtt';
import { createSync, newRoomCode, BROKERS } from '../net.js';
import { computeState } from '../engine.js';

const mem = () => { const m = new Map(); return { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) }; };
const wait = (ms) => new Promise(r => setTimeout(r, ms));
const pick = a => a[Math.floor(Math.random() * a.length)];

function view(sync, seat, seed, first) {
  const a = sync.mine.acts || [], b = sync.theirs.acts || [];
  return seat === 1 ? computeState(seed, a, b, first) : computeState(seed, b, a, first);
}
function chooseAction(st) {
  const down = []; st.gone.forEach((g, i) => { if (!g) down.push(i); });
  if (st.phase === 'flip1') return 'f' + pick(down);
  if (st.phase === 'flip2') return 'f' + pick(down.filter(i => i !== st.A));
  if (st.phase === 'decide') return Math.random() < 0.6 ? 'c' : 's';
  if (st.phase === 'power') {
    if (st.power === 'steal') return 't0';
    const x = pick(down); const y = pick(down.filter(i => i !== x));
    return (st.power === 'peek' ? 'p' : 'w') + x + '.' + y;
  }
  return null;
}

async function playGame(brokers, label) {
  const room = 'TEST' + newRoomCode(6);
  const seed = room + ':0', first = 0;
  const seats = { 1: createSync({ mqtt, room, seat: 1, storage: mem(), brokers }), 2: createSync({ mqtt, room, seat: 2, storage: mem(), brokers }) };
  const t0 = Date.now();
  while (!(seats[1].ready && seats[2].ready)) { if (Date.now() - t0 > 15000) throw new Error(label + ': ready timeout'); await wait(50); }
  let acted = 0, reloaded = false, lastProgress = Date.now();
  const lat = []; let pending = null;
  for (;;) {
    const v1 = view(seats[1], 1, seed, first), v2 = view(seats[2], 2, seed, first);
    if (v1.phase === 'over' && v2.phase === 'over') break;
    // latency: time until the other seat has seen the last action
    if (pending) {
      const other = seats[pending.seat === 1 ? 2 : 1];
      if ((other.theirs.acts || []).length >= pending.n) { lat.push(Date.now() - pending.at); pending = null; }
    }
    for (const s of [1, 2]) {
      const v = s === 1 ? v1 : v2;
      if (pending || v.phase === 'over' || v.actor !== s - 1 || !seats[s].ready) continue;
      const a = chooseAction(v); if (!a) continue;
      const acts = [...(seats[s].mine.acts || []), a];
      seats[s].update({ acts });
      pending = { seat: s, n: acts.length, at: Date.now() };
      acted++; lastProgress = Date.now();
    }
    if (acted === 30 && !reloaded) {
      reloaded = true;
      const before = (seats[2].mine.acts || []).length;
      seats[2].close();
      await wait(300);
      seats[2] = createSync({ mqtt, room, seat: 2, storage: mem(), brokers });
      const r0 = Date.now();
      while (!(seats[2].ready && (seats[2].mine.acts || []).length >= before)) { if (Date.now() - r0 > 20000) throw new Error(label + ': reload recovery timeout'); await wait(50); }
      console.log(`  ${label}: seat 2 reloaded on an empty device, recovered ${before} actions in ${Date.now() - r0} ms`);
      lastProgress = Date.now();
    }
    if (Date.now() - lastProgress > 30000) {
      console.log('DEBUG', JSON.stringify({ s1: [seats[1].mine.seq, (seats[1].mine.acts || []).length, seats[1].theirs.seq, (seats[1].theirs.acts || []).length], s2: [seats[2].mine.seq, (seats[2].mine.acts || []).length, seats[2].theirs.seq, (seats[2].theirs.acts || []).length], v1: [v1.phase, v1.actor], v2: [v2.phase, v2.actor] }));
      throw new Error(label + ': stalled');
    }
    await wait(15);
  }
  const v1 = view(seats[1], 1, seed, first), v2 = view(seats[2], 2, seed, first);
  const same = JSON.stringify([v1.scores, v1.banks, v1.gone]) === JSON.stringify([v2.scores, v2.banks, v2.gone]);
  lat.sort((a, b) => a - b);
  const q = p => lat[Math.min(lat.length - 1, Math.floor(lat.length * p))];
  console.log(`${label}: actions=${acted} turns=${v1.turnNo} scores=${v1.scores.join('-')} sameState=${same} recovered=${reloaded} sync median ${q(0.5)} ms p90 ${q(0.9)} ms max ${lat[lat.length - 1]} ms`);
  seats[1].close(); seats[2].close();
  return same && reloaded;
}

const [EMQX, HIVE] = BROKERS;
const results = [];
results.push(await playGame(BROKERS, 'both brokers'));
results.push(await playGame(['wss://invalid.example.invalid:8084/mqtt', HIVE], 'HiveMQ only'));
results.push(await playGame([EMQX, 'wss://invalid.example.invalid:8884/mqtt'], 'EMQX only'));
console.log(results.every(Boolean) ? 'ALL OK' : 'FAILED');
process.exit(results.every(Boolean) ? 0 : 1);
