// HEXED rule tests. Run: node --test test/rules.test.mjs
// Boards are fixed literal layouts (opts.board); expected numbers come from the written rules.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeState, dealBoard, legalActions, KINDS } from '../engine.js';

const play = (board, a1, a2 = [], first = 0) => computeState('T', a1, a2, first, { board });

test('deal: 36 tiles, 4 hexes, same seed gives same board', () => {
  const b = dealBoard('ROOM:1');
  assert.equal(b.length, 36);
  assert.equal(b.filter(k => k === 'hex').length, 4);
  assert.deepEqual(dealBoard('ROOM:1'), b);
  assert.notDeepEqual(dealBoard('ROOM:2'), b);
});

test('match, chain bonus, stop banks: Crown 5 then Coins 2+1 = 8', () => {
  const st = play(['crown', 'crown', 'coin', 'coin', 'goblet', 'goblet', 'hex', 'hex'], ['f0', 'f1', 'c', 'f2', 'f3', 's']);
  assert.equal(st.scores[0], 8);
  assert.equal(st.actor, 1);
  assert.equal(st.phase, 'flip1');
});

test('hex loses the unbanked haul and ends the turn', () => {
  const st = play(['crown', 'crown', 'coin', 'coin', 'goblet', 'goblet', 'hex', 'hex'], ['f0', 'f1', 'c', 'f6']);
  assert.equal(st.scores[0], 0);
  assert.equal(st.stats.busts[0], 1);
  assert.equal(st.actor, 1);
  assert.equal(st.gone[6], false, 'hex flips back in place');
  assert.equal(st.gone[0], true, 'claimed tiles stay off the board even when the haul is lost');
});

test('a miss banks the haul and flips both tiles back', () => {
  const st = play(['crown', 'crown', 'coin', 'coin', 'goblet', 'goblet', 'hex', 'hex'], ['f0', 'f1', 'c', 'f2', 'f4']);
  assert.equal(st.scores[0], 5);
  assert.equal(st.actor, 1);
  assert.equal(st.gone[2], false);
  assert.equal(st.gone[4], false);
});

test('amulet makes the next hex harmless and the turn goes on', () => {
  const st = play(['amulet', 'amulet', 'hex', 'coin', 'coin', 'goblet', 'goblet', 'hex'], ['f0', 'f1', 'c', 'f2', 'f3', 'f4', 's']);
  assert.equal(st.stats.saves[0], 1);
  assert.equal(st.scores[0], 4, 'amulet 1 + coins 2+1');
  assert.equal(st.amulets[0], 0, 'amulet used up');
});

test('seal banks the haul at once, so a later hex loses nothing', () => {
  const st = play(['crown', 'crown', 'seal', 'seal', 'hex', 'coin', 'coin', 'hex'], ['f0', 'f1', 'c', 'f2', 'f3', 'c', 'f4']);
  assert.equal(st.scores[0], 7, 'crown 5 + seal 1+1');
  assert.equal(st.stats.busts[0], 1);
  assert.equal(st.stats.lost[0], 0);
});

test('hand steals a banked pair into the haul; it keeps its points', () => {
  const board = ['crown', 'crown', 'hand', 'hand', 'coin', 'coin', 'hex', 'hex', 'goblet', 'goblet'];
  const st = play(board, ['f0', 'f1', 's'], ['f2', 'f3', 't0', 's']);
  assert.deepEqual(st.scores, [0, 6]);
  assert.equal(st.stats.steals[1], 1);
});

test('a stolen pair is lost again if the thief hits a hex', () => {
  const board = ['crown', 'crown', 'hand', 'hand', 'coin', 'coin', 'hex', 'hex', 'goblet', 'goblet'];
  const st = play(board, ['f0', 'f1', 's'], ['f2', 'f3', 't0', 'c', 'f6']);
  assert.deepEqual(st.scores, [0, 0]);
});

test('mirror swaps two face-down tiles', () => {
  const st = play(['mirror', 'mirror', 'crown', 'coin', 'crown', 'coin', 'hex', 'hex'], ['f0', 'f1', 'w3.4', 'c', 'f2', 'f3', 's']);
  assert.equal(st.board[3], 'crown');
  assert.equal(st.board[4], 'coin');
  assert.equal(st.scores[0], 7, 'mirror 1 + crown 5+1');
});

test('torch peek logs the two kinds for the actor, then waits for continue or stop', () => {
  const st = play(['torch', 'torch', 'crown', 'coin', 'crown', 'coin', 'hex', 'hex'], ['f0', 'f1', 'p2.6']);
  const peek = st.log.find(e => e.t === 'power' && e.power === 'peek');
  assert.deepEqual(peek.kinds, ['crown', 'hex']);
  assert.equal(st.phase, 'decide');
});

test('steal is skipped when the rival has nothing banked', () => {
  const st = play(['hand', 'hand', 'coin', 'coin', 'hex', 'hex'], ['f0', 'f1']);
  assert.equal(st.phase, 'decide');
});

test('game ends when only hexes remain; higher score wins', () => {
  const st = play(['coin', 'coin', 'crown', 'crown', 'hex', 'hex'], ['f0', 'f1', 's'], ['f2', 'f3']);
  assert.equal(st.phase, 'over');
  assert.deepEqual(st.scores, [2, 5]);
  assert.equal(st.winner, 1);
});

test('equal score: more pairs wins', () => {
  const st = play(['crown', 'crown', 'coin', 'coin', 'coin', 'coin', 'hex', 'hex'], ['f0', 'f1', 's'], ['f2', 'f3', 'c', 'f4', 'f5']);
  assert.deepEqual(st.scores, [5, 5]);
  assert.equal(st.winner, 1);
});

test('invalid actions are consumed with no effect', () => {
  const st = play(['crown', 'crown', 'coin', 'coin', 'hex', 'hex'], ['f0', 'f1', 'c', 'f0', 'f2', 'f3', 's']);
  assert.ok(st.log.some(e => e.t === 'invalid' && e.a === 'f0'));
  assert.equal(st.scores[0], 5 + 3);
});

test('first = 1: seat 2 starts and seat 1 waits', () => {
  const st = play(['crown', 'crown', 'coin', 'coin', 'hex', 'hex'], ['f2'], ['f0', 'f1', 's'], 1);
  assert.deepEqual(st.scores, [0, 5]);
  assert.equal(st.actor, 0);
  assert.equal(st.phase, 'flip2', "seat 1's flip is used once it is their turn");
});

test('legal actions follow the phase', () => {
  const st = play(['crown', 'crown', 'coin', 'coin', 'hex', 'hex'], ['f0']);
  assert.ok(!legalActions(st).includes('f0'));
  assert.equal(legalActions(st).length, 5);
  assert.equal(KINDS.hex.copies, 4);
});
