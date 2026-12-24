import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stepInto, replyOf, answerLine, tsQueue, levelKey, sgfPt, ptSgf, logTry, LOG, tagStats, levelAdvice, tagName, hintArea, nearRight } from '../src/tsumego.js';

// Black C17 lives (White B19, Black B17); Black B19 fails (White C17).
const TREE = [
  ['cc', [['bb', [['cb', [], 'R', '']], 'R', '']], 'R', 'Верно!'],
  ['ba', [['cc', [], 'W', '']], 'W', 'Неверно.'],
];

test('stepInto and replyOf follow the tree: the opponent answers along the same kind of line', () => {
  const right = stepInto(TREE, 'cc');
  assert.equal(right[3], 'Верно!');
  assert.equal(replyOf(right)[0], 'bb');
  assert.equal(replyOf(stepInto(TREE, 'ba'))[0], 'cc');
  assert.equal(stepInto(TREE, 'dd'), null, 'a move the tree does not know');
  assert.equal(replyOf(['cb', [], 'R', '']), null, 'the end of the line');
});

test('answerLine: the right answers from the start, both colours', () => {
  assert.deepEqual(answerLine(TREE), ['cc', 'bb', 'cb']);
});

test('tsQueue: due reviews of the level first, then problems not tried yet, in order', () => {
  const now = 100;
  const ps = [1, 2, 3, 4, 5].map(i => ({ id: `p${i}`, coll: 'k', level: 'a' })).concat([{ id: 'x', coll: 'k', level: 'b' }]);
  const progress = [{ id: 'p2', due: 50 }, { id: 'p4', due: 10 }, { id: 'p5', due: 500 }];
  assert.deepEqual(tsQueue(ps, levelKey(ps[0]), progress, { now }).map(p => p.id), ['p4', 'p2', 'p1', 'p3']);
  assert.deepEqual(tsQueue(ps, 'k|a', progress, { now, fresh: 1 }).map(p => p.id), ['p4', 'p2', 'p1']);
});

test('SGF points and board points convert both ways', () => {
  for (const s of ['aa', 'cc', 'ia', 'ai']) assert.equal(ptSgf(sgfPt(s)), s);
});

test('tsQueue: a topic keeps only its problems; new ones come easiest first (highest prior)', () => {
  const ps = [
    { id: 'a', coll: 'k', level: 'a', prior: 0.2, tags: ['kill', 'throwin'] },
    { id: 'b', coll: 'k', level: 'a', prior: 0.9, tags: ['kill'] },
    { id: 'c', coll: 'k', level: 'a', prior: 0.5, tags: ['live', 'throwin'] },
    { id: 'd', coll: 'k', level: 'a', prior: null, tags: ['throwin'] },
  ];
  assert.deepEqual(tsQueue(ps, 'k|a', [], { now: 1 }).map(p => p.id), ['b', 'c', 'a', 'd']);
  assert.deepEqual(tsQueue(ps, 'k|a', [], { now: 1, tag: 'throwin' }).map(p => p.id), ['c', 'a', 'd']);
});

test('logTry keeps the last tries of a problem', () => {
  let r = { id: 'x' };
  for (let i = 0; i < LOG + 3; i++) r = logTry(r, i % 2 === 0, i);
  assert.equal(r.log.length, LOG);
  assert.deepEqual(r.log.at(-1), [LOG + 2, 1]);
});

test('tagStats: first-try results by topic in the window, weakest first', () => {
  const day = 24 * 3600 * 1000, now = 100 * day;
  const ps = [{ id: 'a', tags: ['kill', 'ko'] }, { id: 'b', tags: ['kill'] }];
  const progress = [
    { id: 'a', log: [[now - 40 * day, 1], [now - day, 0], [now - day, 0], [now - day, 1]] },
    { id: 'b', log: [[now - day, 1], [now - day, 1]] },
  ];
  const st = tagStats(ps, progress, { now });
  assert.deepEqual(st.map(s => [s.key, s.ok, s.tries]), [['ko', 1, 3], ['kill', 3, 5]]);
  assert.equal(st[0].name, tagName('ko'));
  assert.deepEqual(tagStats(ps, progress, { now, min: 4 }).map(s => s.key), ['kill']);
});

test('levelAdvice: up after 80%, down under 50%, nothing in between or too few tries', () => {
  const levels = [{ coll: 'k', level: '1' }, { coll: 'c', level: 'x' }, { coll: 'k', level: '2' }, { coll: 'k', level: '3' }];
  const ps = Array.from({ length: 30 }, (_, i) => ({ id: `p${i}`, coll: 'k', level: '2' }));
  const prog = rate => ps.map((p, i) => ({ id: p.id, log: [[i, i < rate * 30 ? 1 : 0]] }));
  const up = levelAdvice(ps, levels, 'k|2', prog(0.9));
  assert.equal(up.dir, 'up');
  assert.equal(levelKey(up.to), 'k|3');
  const down = levelAdvice(ps, levels, 'k|2', prog(0.3));
  assert.equal(down.dir, 'down');
  assert.equal(levelKey(down.to), 'k|1');      // skips the other collection
  assert.equal(levelAdvice(ps, levels, 'k|2', prog(0.6)).to, null);
  assert.equal(levelAdvice(ps, levels, 'k|2', prog(0.9).slice(0, 10)), null);
  assert.equal(levelAdvice(ps, levels, 'k|3', prog(0.9)), null);
  assert.equal(levelAdvice(ps.map(p => ({ ...p, level: '3' })), levels, 'k|3', prog(0.9)).to, null);   // top level: no higher one
});

test('joseki drills: their topics have names and count in the statistics', () => {
  assert.equal(tagName('jk-hoshi'), 'Джосеки 4-4');
  assert.equal(tagName('jk-punish'), 'Наказать ошибку');
  const now = 10 * 24 * 3600 * 1000;
  const ps = [{ id: 'j1', coll: 'joseki19', level: 'hoshi-1', tags: ['jk-hoshi', 'jk-trap'] }];
  const progress = [{ id: 'j1', box: 1, due: 0, log: [[now - 1000, 1], [now - 900, 0], [now - 800, 0]] }];
  const st = tagStats(ps, progress, { now });
  assert.deepEqual(st.map(s => [s.key, s.tries, s.ok]), [['jk-hoshi', 3, 1], ['jk-trap', 3, 1]]);
});

test('hintArea: a 5x5 square on the board that holds the answer', () => {
  for (const m of ['aa', 'ss', 'pd', 'qc', 'jj', 'sa', 'as']) {
    const [x0, y0, x1, y1] = hintArea(m, 5, 19), x = m.charCodeAt(0) - 97, y = m.charCodeAt(1) - 97;
    assert.equal(x1 - x0, 4); assert.equal(y1 - y0, 4);
    assert.ok(x0 >= 0 && y0 >= 0 && x1 <= 18 && y1 <= 18, m);
    assert.ok(x0 <= x && x <= x1 && y0 <= y && y <= y1, m);
  }
});

test('nearRight: a right answer one point away, never a wrong one or the move itself', () => {
  const nodes = [['pc', [], 'W', 'плохо'], ['qd', [], 'R', 'верно'], ['oc', [], 'R', 'тоже']];
  assert.equal(nearRight(nodes, 'qe')[0], 'qd');   // below
  assert.equal(nearRight(nodes, 're')[0], 'qd');   // diagonal
  assert.equal(nearRight(nodes, 'nb')[0], 'oc');
  assert.equal(nearRight(nodes, 'qf'), null);      // two points away
  assert.equal(nearRight(nodes, 'qd'), null);      // not the move itself; oc is two points away
  assert.equal(nearRight(nodes, 'pd')[0], 'qd');   // next to pc (wrong) and qd (right): the right one
  assert.equal(nearRight([['pc', [], 'W', null]], 'pd'), null);
});
