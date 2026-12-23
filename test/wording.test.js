import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BLACK, WHITE, parsePt } from '../src/board.js';
import { resolveLevel, levelGrade, verdict, describe, describeNote, atariWarnings, ignoreNote, hintReason, regionName, hideAnswer, mistakeLines, missedLine } from '../src/wording.js';
import { Game } from '../src/game.js';

const P = parsePt;
const KEYS = ['best', 'good', 'inaccuracy', 'mistake', 'blunder'];

test('resolveLevel follows the AI level when set to match it', () => {
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6, 7].map(i => resolveLevel('auto', i)),
    ['beginner', 'beginner', 'beginner', 'improving', 'improving', 'strong', 'strong', 'strong']);
  assert.equal(resolveLevel('strong', 0), 'strong');
  assert.equal(resolveLevel('beginner', 7), 'beginner');
});

test('levelGrade: each level has its own labels and flags', () => {
  const at = level => KEYS.map(grade => levelGrade({ grade }, level));
  assert.deepEqual(at('beginner').map(s => s.label), [
    'Хороший ход',
    'Хороший ход',
    'Хороший ход',
    'Ошибка',
    'Грубая ошибка',
  ]);
  assert.deepEqual(at('improving').map(s => s.label), [
    'Лучший ход',
    'Хорошо',
    'Хорошо',
    'Ошибка',
    'Грубая ошибка',
  ]);
  assert.deepEqual(at('strong').map(s => s.label), [
    'Лучший ход',
    'Хорошо',
    'Неточность',
    'Ошибка',
    'Грубая ошибка',
  ]);
  assert.deepEqual(at('improving').map(s => s.flagged), [false, false, false, true, true]);
  assert.deepEqual(at('strong').map(s => s.flagged), [false, false, true, true, true]);
  // Beginners: losing stones is a mistake even when the points lost are few.
  assert.equal(levelGrade({ grade: 'good', ptLoss: 2 }, 'beginner', [{ type: 'losesStones', stones: [P('C3')] }]).label, 'Ошибка');
  // ...but not when nothing better was available.
  assert.equal(levelGrade({ grade: 'best', ptLoss: 0 }, 'beginner', [{ type: 'losesStones', stones: [P('C3')] }]).label, 'Хороший ход');
  assert.equal(levelGrade({ grade: 'good', ptLoss: 0.4 }, 'beginner', [{ type: 'losesStones', stones: [P('C3')] }]).label, 'Хороший ход');
  assert.equal(levelGrade({ grade: 'good' }, 'improving', [{ type: 'losesStones', stones: [P('C3')] }]).label, 'Хорошо');
});

test('verdict: numbers only above beginner level', () => {
  const g = { grade: 'mistake', ptLoss: 6.2, wrLoss: 0.12, bestMove: P('D4') };
  assert.equal(verdict(g, 'beginner', levelGrade(g, 'beginner')), 'Тренер сыграл бы <b>D4</b>.');
  assert.equal(verdict(g, 'improving', levelGrade(g, 'improving')), 'Лучше было <b>D4</b>. Этот ход теряет около <b>6.2 очка</b>.');
  assert.equal(verdict(g, 'strong', levelGrade(g, 'strong')), 'Лучше было <b>D4</b>. Этот ход теряет около <b>6.2 очка</b> (шансы на победу −12%).');
  const close = { grade: 'good', ptLoss: 0.2, wrLoss: 0.01, bestMove: P('D4') };
  assert.equal(verdict(close, 'beginner', levelGrade(close, 'beginner')), 'Ход не хуже выбора тренера, <b>D4</b>.');
  const small = { grade: 'inaccuracy', ptLoss: 2.5, wrLoss: 0.06, bestMove: P('D4') };
  assert.equal(verdict(small, 'improving', levelGrade(small, 'improving')), 'Хороший ход. Тренер немного предпочёл бы <b>D4</b>.');
  assert.equal(verdict({ grade: 'best', bestMove: P('D4') }, 'beginner', levelGrade({ grade: 'best' }, 'beginner')), 'Именно этот ход выбрал бы тренер.');
});

// The tester's G3 example as facts (see test/explain.test.js for how they arise).
const G3_FACTS = [
  { type: 'atari', double: false, stones: [P('G4')], trapped: null },
  { type: 'threat', move: P('G5'), what: { type: 'capture', stones: [P('G4')], ko: false } },
  { type: 'initiative', sente: true, reply: P('G5') },
  { type: 'purpose', regions: [{ region: 7, kind: 'protects', points: 3.6 }], value: 8 },
  { type: 'otherwise', move: P('G3') },
];
const ctx = (level, extra = {}) => ({ level, mover: BLACK, you: BLACK, shown: { key: 'good', flagged: false }, ...extra });

test('describe: the G3 example at each level', () => {
  assert.deepEqual(describe(G3_FACTS, ctx('beginner')), [
    'Ставит камень ИИ на G4 в атари: у него осталась одна свобода.',
    'ИИ придётся его спасать.',
    'После ответа соперника на G5 ход укрепляет свою территорию на нижней стороне, и право следующего хода (сэнтэ) остаётся за вами.',
    'Это ключевой пункт для обеих сторон: иначе сюда сыграл бы ИИ.',
  ]);
  assert.deepEqual(describe(G3_FACTS, ctx('improving')), [
    'Угрожает захватить камень ИИ на G4.',
    'После ответа соперника на G5 ход укрепляет свою территорию на нижней стороне (≈ +4 очка), и право следующего хода (сэнтэ) остаётся за вами.',
    'Это ключевой пункт для обеих сторон: иначе сюда сыграл бы ИИ.',
  ]);
  assert.deepEqual(describe(G3_FACTS, ctx('strong')), [
    'Сэнтэ: угрожает захватить камень ИИ на G4.',
    'После ответа соперника на G5 ход укрепляет свою территорию на нижней стороне (≈ +4 очка), и право следующего хода (сэнтэ) остаётся за вами. В целом ход стоит около 8 очков.',
    'Это ключевой пункт для обеих сторон: иначе сюда сыграл бы ИИ.',
  ]);
});

test('describe: beginner lines never quote points or percentages', () => {
  const all = [...G3_FACTS, { type: 'capture', stones: [P('A1'), P('B1')], ko: false }, { type: 'fewLibs', stones: 3 },
    { type: 'losesStones', stones: [P('C3')] }, { type: 'initiative', sente: false, reply: P('J9') }];
  for (const line of describe(all, ctx('beginner'))) assert.doesNotMatch(line, /очк|%|≈|\+\d/);
});

test('describe: a lost stone is a sacrifice only when the move was good', () => {
  const f = [{ type: 'stoneLost', stones: 1 }];
  assert.match(describe(f, ctx('improving'))[0], /Жертвует этим камнем/);
  assert.match(describe(f, ctx('improving', { shown: { key: 'mistake', flagged: true } }))[0], /скорее всего, захватят/);
  assert.deepEqual(describe(f, ctx('improving', { shown: undefined })), [], 'not until the grade is known');
});

test('describe: attacks on dead stones are not praised', () => {
  const f = [{ type: 'atari', double: false, stones: [P('D6'), P('E6')], trapped: 'net' }, { type: 'deadTarget', stones: [P('D6'), P('E6')] }];
  const lines = describe(f, ctx('improving', { shown: { key: 'mistake', flagged: true } }));
  assert.ok(!lines.some(l => /Атари/.test(l)), lines.join(' | '));
  assert.match(lines.join(' '), /и так уже мертвы/);
  // A good move next to dead stones is neither praised nor scolded for it.
  assert.deepEqual(describe(f, ctx('improving')), []);
  const taken = [{ type: 'capture', stones: [P('D6')], ko: false }, { type: 'deadTarget', stones: [P('D6')] }];
  assert.deepEqual(describe(taken, ctx('improving', { shown: { key: 'mistake', flagged: true } })), [
    'Захватывает 1 камень, который и так был мёртв.',
  ]);
  assert.deepEqual(describe(taken, ctx('improving')), [
    'Захватывает 1 камень.',
  ]);
});

test('describe: shape lines give way to a tactical point', () => {
  const flagged = ctx('strong', { shown: { key: 'inaccuracy', flagged: true } });
  const f = [{ type: 'atari', double: false, stones: [P('A8'), P('A7')], trapped: null }, { type: 'alreadyConnected', via: 'diagonal' }, { type: 'emptyTriangle' }];
  assert.deepEqual(describe(f, ctx('strong')), [
    'Атари: угрожает следующим ходом захватить 2 камня.',
  ]);
  // Under a mistake the atari is what the move aimed at, not what went wrong: no line for it either.
  assert.deepEqual(describe(f, flagged), []);
});

test('describe: lost stones are a sacrifice when the move was good', () => {
  const f = [{ type: 'losesStones', stones: [P('C3'), P('C4')] }];
  assert.deepEqual(describe(f, ctx('improving')), [
    'Отдаёт ваши 2 камня на C3 — это жертва ради выгоды в другом месте.',
  ]);
  assert.deepEqual(describe(f, ctx('improving', { shown: { key: 'mistake', flagged: true } })), [
    'Оставляет ваши 2 камня на C3 под захват.',
  ]);
  assert.deepEqual(describe([{ type: 'hopelessRescue', stones: [P('B4')] }, { type: 'rescue', stones: [P('B4')], libs: 3 }], ctx('improving')), []);
});

test('describe: "Their idea" gives no careful-advice about the opponent\'s own stones', () => {
  const f = [{ type: 'selfAtari', stones: 1 }, { type: 'fewLibs', stones: 3 }, { type: 'ownEye' }];
  assert.deepEqual(describe(f, { level: 'improving', mover: WHITE, you: BLACK, intent: true }), []);
});

test('describe: empty triangles and first-line moves are only criticised when the grade agrees', () => {
  const flagged = level => ctx(level, { shown: { key: 'mistake', flagged: true } });
  const filled = [{ type: 'alreadyConnected' }, { type: 'emptyTriangle' }];
  assert.deepEqual(describe(filled, flagged('improving')), [
    'Камни уже были связаны по диагонали, поэтому соединение здесь даёт пустой треугольник.',
  ]);
  assert.match(describe(filled, flagged('beginner'))[0], /и так были надёжно связаны по диагонали/);
  assert.deepEqual(describe(filled, ctx('improving')), [
    'Наглухо закрывает диагональную связь.',
  ]);
  assert.deepEqual(describe(filled, ctx('improving', { shown: undefined })), [], 'not until the grade is known');
  const joint = [{ type: 'alreadyConnected', via: 'bamboo' }, { type: 'emptyTriangle' }];
  assert.deepEqual(describe(joint, flagged('improving')), [
    'Камни уже были связаны бамбуковым соединением, поэтому соединение здесь даёт пустой треугольник.',
  ]);
  assert.match(describe(joint, flagged('beginner'))[0], /между ними было два прохода, и на ход соперника в один всегда можно ответить в другой/);
  assert.deepEqual(describe(joint, ctx('improving')), [
    'Наглухо закрывает бамбуковое соединение.',
  ]);
  const bent = [{ type: 'emptyTriangle' }, { type: 'shape', shape: 'extend' }];
  assert.deepEqual(describe(bent, flagged('improving')), [
    'Получается пустой треугольник — неэффективная форма: камни мешают друг другу и дают мало свобод.',
  ]);
  assert.deepEqual(describe(bent, ctx('improving')), [
    'Прочно вытягивается от своих камней.',
  ]);
  const edge = [{ type: 'shape', shape: 'extend' }, { type: 'firstLine' }];
  assert.deepEqual(describe(edge, ctx('improving')), [
    'Прочно вытягивается от своих камней.',
  ]);
  assert.deepEqual(describe(edge, flagged('improving')), [
    'Ходы по первой линии в начале партии обычно слишком малы: они почти не дают территории.',
  ]);
  // Blocking or playing in open space says nothing the board doesn't.
  assert.deepEqual(describe([{ type: 'shape', shape: 'block' }], ctx('improving')), []);
  assert.deepEqual(describe([{ type: 'shape', shape: 'open' }], ctx('beginner')), []);
});

test('describe: study mode names both colours', () => {
  const lines = describe([{ type: 'atari', double: false, stones: [P('G4')], trapped: null }], { level: 'beginner', mover: BLACK, you: 0 });
  assert.deepEqual(lines, [
    'Ставит белый камень на G4 в атари: у него осталась одна свобода.',
  ]);
});

test('describeNote: AI moves get only the urgent facts', () => {
  const f = [{ type: 'atari', double: false, stones: [P('C3'), P('C4')], trapped: null }, { type: 'shape', shape: 'extend' },
    { type: 'capture', stones: [P('J1')], ko: false }];
  assert.deepEqual(describeNote(f, { mover: WHITE, you: BLACK }), [
    'Ваши 2 камня на C3 теперь в атари.',
    'Захватывает ваш камень на J1.',
  ]);
});

test('describe: regions of the same kind share one verb', () => {
  const f = [{ type: 'purpose', regions: [{ region: 1, kind: 'claims', points: 3 }, { region: 0, kind: 'claims', points: 2 }], value: 10 },
    { type: 'purpose', regions: [{ region: 5, kind: 'protects', points: 3 }, { region: 2, kind: 'protects', points: 2 }], value: 9 }];
  assert.deepEqual(describe(f, ctx('improving')), [
    'Ход закрепляет за собой верхнюю сторону (≈ +3 очка) и левый верхний угол (≈ +2 очка).',
    'Ход укрепляет свою территорию на правой стороне (≈ +3 очка) и в правом верхнем углу (≈ +2 очка).',
  ]);
  assert.equal(describe([f[0]], ctx('beginner'))[0], 'Ход закрепляет за собой верхнюю сторону и левый верхний угол.');
});

test('verdict: a flagged move that keeps the score is about win chance', () => {
  const g = { grade: 'mistake', ptLoss: 0.02, wrLoss: 0.07, bestMove: P('D4') };
  assert.equal(verdict(g, 'strong', levelGrade(g, 'strong')), 'По очкам почти как <b>D4</b>, но шансы на победу ниже на 7%.');
  assert.equal(verdict(g, 'improving', levelGrade(g, 'improving')), 'По очкам почти как <b>D4</b>, но рискованнее.');
  assert.equal(verdict(g, 'beginner', levelGrade(g, 'beginner')), 'Тренер сыграл бы <b>D4</b>.');
});

test('describe: the mover\'s own group is named for AI moves', () => {
  assert.deepEqual(describe([{ type: 'ownEye' }], { level: 'improving', mover: WHITE, you: BLACK }), [
    'Заполняет собственный глаз — обычно пустая трата хода, а иногда и гибель группы.',
  ]);
  assert.deepEqual(describe([{ type: 'ownEye' }], { level: 'improving', mover: BLACK, you: BLACK }), [
    'Заполняет собственный глаз — обычно пустая трата хода, а иногда и гибель группы.',
  ]);
});

test('describe: with intent, a cut candidate is worded as an aim', () => {
  const f = [{ type: 'separates', at: [P('D5'), P('F5')] }, { type: 'shape', shape: 'contact' }];
  assert.deepEqual(describe(f, { level: 'improving', mover: WHITE, you: BLACK, intent: true }), [
    'Целится разрезать ваши камни.',
  ]);
  assert.deepEqual(describe(f, { level: 'improving', mover: WHITE, you: BLACK }), [
    'Ход вплотную к камню соперника (контактная игра).',
  ]);
});

const NAMES = { whose: c => c === BLACK ? 'Your' : 'White\'s', who: c => c === BLACK ? 'You' : 'White' };

test('atariWarnings: a capture forbidden by ko is explained, not recommended', () => {
  const g = new Game();
  for (const m of 'D5 F6 E6 G5 E4 F4 F5 E5'.split(' ')) g.play(P(m));
  const chance = atariWarnings(g.board, p => g.check(p), NAMES).find(w => w.kind === 'chance');
  assert.match(chance.text, /захватить на F5 сразу нельзя из-за ко/);
  assert.match(chance.text, /если соперник на неё не ответит, можно будет забрать/);
});

test('atariWarnings: a legal capture is still recommended', () => {
  const g = new Game();
  for (const m of 'A2 A1 B2 J9'.split(' ')) g.play(P(m));
  const chance = atariWarnings(g.board, p => g.check(p), NAMES).find(w => w.kind === 'chance');
  assert.equal(chance.text, 'Камень ИИ на A1 в атари: можно захватить на B1.');
});

test('verdict: when the coach would have passed, it says so in words', () => {
  const g = { grade: 'mistake', bestMove: -1, ptLoss: 4, wrLoss: 0.1 };
  assert.equal(verdict(g, 'beginner', levelGrade(g, 'beginner')), 'Тренер бы спасовал.');
  assert.equal(verdict(g, 'improving', levelGrade(g, 'improving')), 'Лучше было <b>пас</b>. Этот ход теряет около <b>4.0 очка</b>.');
});

test('atariWarnings: on the AI\'s turn, its own stones in atari are described, not advised', () => {
  const g = new Game();
  for (const m of 'A2 A1 B2 J9 J1'.split(' ')) g.play(P(m));
  const AI = { whose: c => c === BLACK ? 'Your' : 'The AI\'s', who: c => c === BLACK ? 'You' : 'AI' };
  const w = atariWarnings(g.board, p => g.check(p), AI).find(x => x.kind === 'warn');
  assert.ok(w, 'a warning for the AI\'s stone');
  assert.doesNotMatch(w.text, /Убегайте на|в другом месте/, w.text);
  assert.match(w.text, /^Камень ИИ на A1 в атари/);
});

test('regionName: beginner and other wording', () => {
  assert.equal(regionName(P('G3'), 'beginner'), 'правый нижний угол');
  assert.equal(regionName(P('E2'), 'improving'), 'нижняя сторона');
  assert.equal(regionName(P('E5'), 'beginner'), 'центр');
});

// Black is the player, White the AI; the last move is White's.
const afterAI = moves => { const g = new Game(); for (const m of moves.split(' ')) g.play(P(m)); return g; };
const read = (...pts) => ({ moves: pts.map(p => ({ move: p === 'pass' ? -1 : P(p) })) });

test('ignoreNote: a far best reply means the AI move needn\'t be answered', () => {
  const g = afterAI('E5 A1');
  assert.equal(ignoreNote(g.board, P('A1'), read('G3'), 'beginner'),
    'Отвечать на этот ход напрямую не обязательно. Самый большой ход сейчас — в правом нижнем углу.');
});

test('ignoreNote: silent when the best reply is near, a pass, or the player is in atari', () => {
  const g = afterAI('E5 A1');
  assert.equal(ignoreNote(g.board, P('A1'), read('B2'), 'beginner'), null, 'near');
  assert.equal(ignoreNote(g.board, P('A1'), read('pass'), 'beginner'), null, 'pass');
  assert.equal(ignoreNote(g.board, P('A1'), null, 'beginner'), null, 'no read');
  const at = afterAI('A1 B1 A2 J9 E5 B2'); // White's B2 leaves Black's A1-A2 with one liberty
  assert.equal(ignoreNote(at.board, P('B2'), read('G7'), 'beginner'), null, 'atari');
});

test('hintReason: a tactical point in words, nothing for plain shape', () => {
  const g = afterAI('A2 A1 B2 J9'); // Black to move; B1 captures A1
  assert.match(hintReason(g.board, P('B1'), { level: 'beginner', you: BLACK }), /^B1: Захватывает 1 камень/);
  const empty = new Game();
  assert.equal(hintReason(empty.board, P('E5'), { level: 'beginner', you: BLACK }), null);
});

test('hideAnswer: drops lines that name the answer (or a mirror image of it), keeps the rest', () => {
  const lines = ['Leaves <b>2 stones</b> in atari.', 'Otherwise White would play <b>D7</b>.', 'After F3 it reduces the lower side.', 'Claims the D-file? No: D70 is not a point.'];
  assert.deepEqual(hideAnswer(lines, [P('D7')]), ['Leaves <b>2 stones</b> in atari.', 'After F3 it reduces the lower side.', 'Claims the D-file? No: D70 is not a point.']);
  assert.deepEqual(hideAnswer(lines, [P('C3'), P('F3')]), ['Leaves <b>2 stones</b> in atari.', 'Otherwise White would play <b>D7</b>.', 'Claims the D-file? No: D70 is not a point.']);
});

test('the coach calls the opponent "the AI" in games against it, and uses colours in study mode', () => {
  const atari = [{ type: 'atari', stones: [P('A1')] }];
  const vsAI = describe(atari, { level: 'beginner', mover: BLACK, you: BLACK }).join(' ');
  assert.match(vsAI, /камень ИИ на A1/);
  assert.doesNotMatch(vsAI, /бел/i);
  assert.match(describe(atari, { level: 'beginner', mover: BLACK, you: 0 }).join(' '), /белый камень на A1/, 'study mode keeps colours');
});

test('strong wording names the right side when the AI\'s own move is described', () => {
  const facts = [{ type: 'otherwise', move: P('C3') }];
  assert.deepEqual(describe(facts, { level: 'strong', mover: WHITE, you: BLACK }), [
    'Это ключевой пункт для обеих сторон: иначе сюда сыграли бы вы.',
  ]);
  assert.deepEqual(describe(facts, { level: 'strong', mover: BLACK, you: BLACK }), [
    'Это ключевой пункт для обеих сторон: иначе сюда сыграл бы ИИ.',
  ]);
  assert.deepEqual(describe(facts, { level: 'strong', mover: BLACK, you: 0 }), [
    'Это ключевой пункт для обеих сторон: иначе сюда сыграли бы белые.',
  ]);
});

test('mistakeLines: only the lines that say what went wrong', () => {
  const flagged = level => ctx(level, { shown: { key: 'mistake', flagged: true } });
  assert.deepEqual(mistakeLines([{ type: 'emptyTriangle' }, { type: 'shape', shape: 'extend' }], flagged('improving')), [
    'Получается пустой треугольник — неэффективная форма: камни мешают друг другу и дают мало свобод.',
  ]);
  assert.deepEqual(mistakeLines([{ type: 'shape', shape: 'block' }, { type: 'firstLine' }], flagged('improving')), [
    'Ходы по первой линии в начале партии обычно слишком малы: они почти не дают территории.',
  ]);
  assert.deepEqual(mistakeLines([{ type: 'shape', shape: 'extend' }], flagged('improving')), [], 'a plain shape line is no reason');
  assert.deepEqual(mistakeLines([{ type: 'losesStones', stones: [P('C3'), P('C4')] }], flagged('improving')), [
    'Оставляет ваши 2 камня на C3 под захват.',
  ]);
  // The opponent's answer is the first reason (Key moments shows the first).
  const ans = { type: 'answer', move: P('E5'), what: { type: 'atari', double: true, stones: [P('D5'), P('F5')], trapped: null } };
  assert.deepEqual(mistakeLines([{ type: 'cut', groups: 2 }, ans, { type: 'firstLine' }], flagged('improving')),
    [
    'ИИ достаточно ответить на E5 двойным атари.',
    'Ходы по первой линии в начале партии обычно слишком малы: они почти не дают территории.',
  ]);
});

test('describe: an area the move only works towards "builds up" (from inside or out); no area line for a flagged move', () => {
  const f = [{ type: 'purpose', regions: [{ region: 6, kind: 'builds', points: 2 }], value: 11 }];
  assert.deepEqual(describe(f, ctx('improving')), [
    'Ход намечает территорию в левом нижнем углу (≈ +2 очка).',
  ]);
  assert.deepEqual(describe(f, ctx('beginner')), [
    'Ход намечает территорию в левом нижнем углу.',
  ]);
  assert.deepEqual(describe(f, ctx('strong')), [
    'Ход намечает территорию в левом нижнем углу (≈ +2 очка). В целом ход стоит около 11 очков.',
  ], 'points only for strong players');
  assert.deepEqual(describe(f, ctx('improving', { shown: { key: 'mistake', flagged: true } })), [
    'Сам ход намечает территорию в левом нижнем углу (≈ +2 очка), но это меньше, чем дал бы ход тренера.',
  ], 'no praise under a Mistake');
});

test("describe: a threat that needn't be answered says so in one sentence", () => {
  const f = [{ type: 'threat', move: P('E7'), what: { type: 'cut' } }, { type: 'initiative', sente: false, reply: P('C4') }];
  assert.deepEqual(describe(f, ctx('improving')), [
    'Угрожает разрезать на E7, но ИИ пока можно не отвечать.',
  ]);
  assert.deepEqual(describe(f, ctx('strong')), [
    'Угрожает разрезать на E7, но это готэ.',
  ]);
  assert.deepEqual(describe(f, { level: 'improving', mover: WHITE, you: BLACK }), [
    'Угрожает разрезать на E7, но вам пока можно не отвечать.',
  ]);
});

test('verdict: a best move says when no other move was close', () => {
  const best = gap => ({ grade: 'best', bestMove: P('D4'), gap });
  const lv = level => levelGrade({ grade: 'best' }, level);
  assert.equal(verdict(best(5.2), 'improving', lv('improving')), 'Именно этот ход выбрал бы тренер. Близких вариантов не было: следующий по силе хуже примерно на 5 очков.');
  assert.equal(verdict(best(5.2), 'beginner', lv('beginner')), 'Именно этот ход выбрал бы тренер, и других хороших вариантов здесь не было.');
  assert.equal(verdict(best(3.2), 'strong', lv('strong')), 'Именно этот ход выбрал бы тренер; следующий вариант хуже на 3.2 очка.');
  assert.equal(verdict(best(1), 'improving', lv('improving')), 'Именно этот ход выбрал бы тренер.', 'close alternatives: nothing to add');
  // A next best 3 points behind still shows as Good to beginners and improving players
  // (an inaccuracy does), so "no other move was close" would contradict it.
  assert.equal(verdict(best(3.2), 'improving', lv('improving')), 'Именно этот ход выбрал бы тренер.');
  assert.equal(verdict(best(3.2), 'beginner', lv('beginner')), 'Именно этот ход выбрал бы тренер.');
});

test('missedLine: the point the opponent took right after', () => {
  assert.equal(missedLine(P('B4'), { mover: BLACK, you: BLACK }), 'Вы пропустили B4, и ИИ сразу занял этот пункт.');
  assert.equal(missedLine(P('B4'), { mover: BLACK, you: 0 }), 'Чёрные пропустили B4, и белые сразу заняли этот пункт.');
});

// ------------------------------------------------ mistakes say what goes wrong

const flaggedCtx = (level, extra = {}) => ctx(level, { shown: { key: 'mistake', flagged: true }, ...extra });
const answer = (move, what) => ({ type: 'answer', move: P(move), what });

test('describe: under a mistake, the opponent\'s answer comes first', () => {
  const f = [answer('E5', { type: 'atari', double: true, stones: [P('D5'), P('F5')], trapped: null })];
  assert.deepEqual(describe(f, flaggedCtx('improving')), [
    'ИИ достаточно ответить на E5 двойным атари.',
  ]);
  assert.deepEqual(describe(f, flaggedCtx('beginner')), [
    'ИИ достаточно ответить на E5 двойным атари — под угрозой окажутся сразу две группы.',
  ]);
  assert.deepEqual(describe(f, ctx('improving')), [], 'a good move needs no refutation');
  assert.deepEqual(describe([answer('C1', { type: 'capture', stones: [P('A1'), P('B1')], ko: false })], flaggedCtx('strong')),
    [
    'ИИ достаточно ответить на C1, чтобы захватить ваши 2 камня на A1.',
  ]);
  assert.deepEqual(describe([answer('E7', { type: 'cut' })], flaggedCtx('improving')), [
    'ИИ достаточно ответить на E7, чтобы разрезать ваши камни.',
  ]);
  assert.deepEqual(describe([answer('E4', { type: 'rescue', stones: [P('E5')], libs: 3 })], flaggedCtx('improving')), [
    'ИИ достаточно ответить на E4, чтобы спокойно спасти свой камень.',
  ]);
  assert.deepEqual(describe([answer('H4', null)], flaggedCtx('improving')), [], 'an answer that does nothing on the board says nothing');
});

test('describe: an answer that ataris stones the move loses anyway says both in one line', () => {
  const f = [answer('D1', { type: 'atari', double: false, stones: [P('D2')], trapped: null }), { type: 'losesStones', stones: [P('D2')] }];
  assert.deepEqual(describe(f, flaggedCtx('improving')), [
    'ИИ достаточно ответить на D1, чтобы поставить ваш камень на D2 в атари. Спасти его уже не получится.',
  ]);
});

test('describe: under a mistake, what the move aimed at is left out, what it did stays', () => {
  // The commenter's D5: "Cuts… Threatens to put the AI's stone at C5 in atari" read as praise of a Big mistake.
  const f = [{ type: 'cut', groups: 2 }, { type: 'threat', move: P('B5'), what: { type: 'atari', stones: [P('C5')] } }, { type: 'initiative', sente: true, reply: P('B5') },
    answer('E5', { type: 'atari', double: true, stones: [P('D5'), P('F5')], trapped: null })];
  assert.deepEqual(describe(f, flaggedCtx('beginner')), [
    'ИИ достаточно ответить на E5 двойным атари — под угрозой окажутся сразу две группы.',
  ]);
  const took = [{ type: 'capture', stones: [P('F6')], ko: false }, { type: 'shape', shape: 'extend' }];
  assert.deepEqual(describe(took, flaggedCtx('improving')), [
    'Захватывает 1 камень.',
  ]);
});

test('verdict: a better move here, or a bigger one in another area', () => {
  const g = (move, best) => ({ grade: 'mistake', ptLoss: 4.1, wrLoss: 0.08, move: P(move), bestMove: P(best) });
  const shown = level => levelGrade({ grade: 'mistake' }, level);
  assert.equal(verdict(g('D8', 'C4'), 'improving', shown('improving')), 'Лучше было <b>C4</b>. Этот ход теряет около <b>4.1 очка</b>. Самый важный ход был в другой части доски — на левой стороне.');
  assert.equal(verdict(g('D8', 'C4'), 'beginner', shown('beginner')), 'Тренер сыграл бы <b>C4</b>. Самый важный ход был в другой части доски — на левой стороне.');
  assert.equal(verdict(g('H6', 'G4'), 'improving', shown('improving')), 'Лучше было <b>G4</b>. Это более сильный ход в том же месте. Этот ход теряет около <b>4.1 очка</b>.');
  assert.equal(verdict(g('E5', 'E2'), 'improving', shown('improving')), 'Лучше было <b>E2</b>. Этот ход теряет около <b>4.1 очка</b>.', 'in between: neither');
  assert.equal(verdict({ ...g('D8', 'C4'), move: undefined }, 'improving', shown('improving')), 'Лучше было <b>C4</b>. Этот ход теряет около <b>4.1 очка</b>.', 'an older grade without the move');
});

test('ignoreNote: silent in a live fight (the commenter\'s C6 and E2)', () => {
  const G1 = 'F5 D7 F7 D4 C3 F4 G4 D3 C4 G5 G6 H5 F3 E4 H4 H6 H7 F6 E6 C5 D5';
  // After White's C6, Black's D5 has two liberties; the coach's D2 is far, but the fight is here.
  assert.equal(ignoreNote(afterAI(G1 + ' C6').board, P('C6'), read('D2'), 'beginner'), null);
  // After White's E2, Black's D2 has two liberties (and the coach's E5 captures nearby).
  assert.equal(ignoreNote(afterAI(G1 + ' C6 D2 E2').board, P('E2'), read('E5'), 'beginner'), null);
});

test('atariWarnings: stones that can\'t escape don\'t come with "play elsewhere" advice', () => {
  // Black's B2 is in atari in a ladder after White's C2 (A1 B1 open below).
  const g = afterAI('B2 C2 J9 B3 J8 A2');
  const warn = atariWarnings(g.board, p => g.check(p), { whose: c => c === BLACK ? 'Your' : 'AI\'s', who: c => c === BLACK ? 'You' : 'AI' });
  assert.match(warn.map(w => w.text).join(' '), /не может убежать: ход на B1 лишь ведёт к захвату/);
  for (const w of warn) assert.doesNotMatch(w.text, /в другом месте/);
});

test('describe: a forcing move says the opponent must answer, and names the follow-up instead of crediting the area', () => {
  // The commenter's F3: an atari on F4, answered at E4; Black's follow-up is G3. "Guards the corner" credited F3 itself.
  const facts = [
    { type: 'atari', double: false, stones: [P('F4')], trapped: null },
    { type: 'threat', move: P('E4'), what: { type: 'capture', stones: [P('F4')] }, forcing: { reply: P('E4'), then: P('G3') } },
    { type: 'purpose', regions: [{ region: 8, kind: 'protects', points: 3 }], value: 6 },
  ];
  assert.deepEqual(describe(facts, ctx('beginner')), [
    'Ставит камень ИИ на F4 в атари: у него осталась одна свобода.',
    'Форсирующий ход (сэнтэ): ИИ придётся ответить на E4. После этого можно сыграть G3.',
  ]);
  assert.deepEqual(describe(facts, ctx('improving')), [
    'Угрожает захватить камень ИИ на F4 — это форсирующий ход (сэнтэ). ИИ придётся ответить на E4. После этого можно сыграть G3.',
  ]);
  assert.deepEqual(describe(facts, ctx('strong')), [
    'Угрожает захватить камень ИИ на F4 — это форсирующий ход (сэнтэ). ИИ придётся ответить на E4. После этого можно сыграть G3.',
  ]);
  const away = facts.map(f => f.type === 'threat' ? { ...f, forcing: { reply: P('E4'), then: P('C7') } } : f);
  assert.match(describe(away, ctx('improving'))[0], /После этого можно играть в другом месте\.$/);
});
