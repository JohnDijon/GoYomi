import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DAY, INTERVALS, difficultyOf, schedule, pickQueue, problemId } from '../src/trainer.js';

test('difficultyOf: an answer the network sees at once is easy, one it barely considers is hard', () => {
  assert.equal(difficultyOf(0.5, 3), 'easy');
  assert.equal(difficultyOf(0.2, 3), 'medium');
  assert.equal(difficultyOf(0.2, 12), 'easy', 'a big mistake with a fairly obvious answer');
  assert.equal(difficultyOf(0.05, 12), 'hard');
  assert.equal(difficultyOf(null, 5), 'medium', 'no prior: medium');
});

test('schedule: solved at the first try waits longer each time, missed comes back tomorrow', () => {
  const now = 1000 * DAY;
  let p = { id: 'x', box: 0, due: now };
  p = schedule(p, true, now);
  assert.equal(p.box, 1);
  assert.equal(p.due, now + INTERVALS[1] * DAY);
  p = schedule(p, true, now);
  assert.equal(p.box, 2);
  assert.equal(p.due, now + INTERVALS[2] * DAY);
  p = schedule(p, false, now);
  assert.equal(p.box, 0);
  assert.equal(p.due, now + DAY);
  assert.deepEqual([p.attempts, p.solved, p.last], [3, 2, now]);
  let top = { box: INTERVALS.length - 1 };
  top = schedule(top, true, now);
  assert.equal(top.box, INTERVALS.length - 1, 'the last box is the last');
});

test('pickQueue: due problems of the chosen level, most overdue first; all of them on request', () => {
  const now = 50 * DAY;
  const list = [
    { id: 'a', level: 'easy', due: now - DAY, created: 1 },
    { id: 'b', level: 'hard', due: now - 3 * DAY, created: 2 },
    { id: 'c', level: 'easy', due: now + DAY, created: 3 },
  ];
  assert.deepEqual(pickQueue(list, { now }).map(p => p.id), ['b', 'a']);
  assert.deepEqual(pickQueue(list, { now, level: 'easy' }).map(p => p.id), ['a']);
  assert.deepEqual(pickQueue(list, { now, level: 'easy', all: true }).map(p => p.id), ['a', 'c']);
});

test('problemId: the board size and the moves that led to the position', () => {
  assert.equal(problemId(19, [60, 300]), '19:60.300');
  assert.notEqual(problemId(13, [60, 300]), problemId(19, [60, 300]));
});
