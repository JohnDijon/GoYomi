// What the coach says about a move, for the player's level, in Russian: turns
// grades (coach.js) and move facts (explain.js) into sentences. Levels:
// 'beginner' (stones and liberties, no numbers), 'improving' (points, threats,
// purpose) and 'strong' (everything, with numbers).
//
// The mover is mostly left out of the sentences ("Захватывает 2 камня"); where
// a side must be named, dative and past-tense forms ("белым придётся", "ИИ
// сыграл бы") avoid conjugating for "вы" / "ИИ" / "чёрные".
import { BLACK, WHITE, PASS, D4, N, pt, ptName, ptX, ptY } from './board.js';
import { GRADES, threats } from './coach.js';
import { ladderCapture } from './ladder.js';
import { boardFacts, shapeFacts, looseGroups, regionOf, dist } from './explain.js';

export const COACH_FOR = [
  { key: 'auto', label: 'Match AI strength' },
  { key: 'beginner', label: 'Beginners' },
  { key: 'improving', label: 'Improving players' },
  { key: 'strong', label: 'Strong players' },
];

// 'auto' follows the AI level (index into LEVELS): Pebble to Sprout are for
// beginners, Reed and Stream for improving players, River and up for strong ones.
export function resolveLevel(coachFor, aiLevel) {
  if (coachFor !== 'auto') return coachFor;
  return aiLevel <= 2 ? 'beginner' : aiLevel <= 4 ? 'improving' : 'strong';
}

// The grade each level shows for each underlying grade.
const SHOWN = {
  beginner: { best: 'good', good: 'good', inaccuracy: 'good', mistake: 'mistake', blunder: 'blunder' },
  improving: { best: 'best', good: 'good', inaccuracy: 'good', mistake: 'mistake', blunder: 'blunder' },
  strong: { best: 'best', good: 'good', inaccuracy: 'inaccuracy', mistake: 'mistake', blunder: 'blunder' },
};
const BEGINNER_LABELS = { good: 'Хороший ход', mistake: 'Ошибка', blunder: 'Грубая ошибка' };

export const gradeLabel = (key, level) => level === 'beginner' ? BEGINNER_LABELS[key] : GRADES[key].label;

// The grade as a level shows it. Flagged moves are the ones marked on the
// board, the graph and in the review.
export function levelGrade(g, level, facts = []) {
  let key = SHOWN[level][g.grade];
  // Beginners learn most from lost stones, even when few points are lost.
  if (level === 'beginner' && key === 'good' && g.grade !== 'best' && g.ptLoss >= 1 && facts.some(f => f.type === 'losesStones')) key = 'mistake';
  return { key, label: gradeLabel(key, level), color: GRADES[key].color, ink: GRADES[key].ink, flagged: key !== 'best' && key !== 'good' };
}

// ------------------------------------------------------------------ Russian helpers

// 1 камень, 2 камня, 5 камней.
export const plural = (n, one, few, many) => {
  const a = Math.abs(Math.round(n)) % 100, b = a % 10;
  return a > 10 && a < 20 ? many : b === 1 ? one : b >= 2 && b <= 4 ? few : many;
};
const nStones = n => `${n} ${plural(n, 'камень', 'камня', 'камней')}`;
const nPoints = n => `${n} ${plural(n, 'очко', 'очка', 'очков')}`;
// After "около" (genitive): около 1 очка, около 2 очков.
const nPointsGen = n => `${n} ${plural(n, 'очка', 'очков', 'очков')}`;
const cap = s => s[0].toUpperCase() + s.slice(1);
const P = p => ptName(p);
// A group's mean ownership (-1 dead … +1 safe) as a rough chance it lives.
const pct = v => `${Math.round(Math.max(0, Math.min(1, (v + 1) / 2)) * 100)}%`;

// Words for the sides. ctx.you is the human's colour: the other side is "ИИ"
// (0 in study mode, when both sides are named by colour).
function words(ctx) {
  const isYou = c => !!ctx.you && c === ctx.you, isAI = c => !!ctx.you && c !== ctx.you;
  const colour = (c, black, white) => c === BLACK ? black : white;
  const name = c => isYou(c) ? 'вы' : isAI(c) ? 'ИИ' : colour(c, 'чёрные', 'белые');
  const dat = c => isYou(c) ? 'вам' : isAI(c) ? 'ИИ' : colour(c, 'чёрным', 'белым');
  const gen = c => isYou(c) ? 'вас' : isAI(c) ? 'ИИ' : colour(c, 'чёрных', 'белых');
  const instr = c => isYou(c) ? 'вами' : isAI(c) ? 'ИИ' : colour(c, 'чёрными', 'белыми');
  // Past tense: "ИИ сыграл", "вы сыграли", "белые сыграли".
  const past = (c, sing, pl) => isAI(c) ? sing : pl;
  // "ваш камень на D4", "3 белых камня на C3", "2 камня ИИ на G7" (nominative = accusative).
  const stones = (c, list) => {
    const n = list.length, at = P(list[0]);
    if (isYou(c)) return n === 1 ? `ваш камень на ${at}` : `ваши ${nStones(n)} на ${at}`;
    if (isAI(c)) return n === 1 ? `камень ИИ на ${at}` : `${nStones(n)} ИИ на ${at}`;
    const adj = colour(c, ['чёрный', 'чёрных'], ['белый', 'белых']);
    return n === 1 ? `${adj[0]} камень на ${at}` : `${n} ${adj[1]} ${plural(n, 'камень', 'камня', 'камней')} на ${at}`;
  };
  const stonesAll = c => isYou(c) ? 'ваши камни' : `камни ${gen(c)}`;
  const group = c => isYou(c) ? 'вашу группу' : `группу ${gen(c)}`;
  const groupNom = c => isYou(c) ? 'ваша группа' : `группа ${gen(c)}`;
  return { name, dat, gen, instr, past, stones, stonesAll, group, groupNom };
}

// The nine regions (explain.js regionOf): nominative, prepositional ("where"), accusative.
const REGIONS = [
  ['левый верхний угол', 'в левом верхнем углу', 'левый верхний угол'],
  ['верхняя сторона', 'на верхней стороне', 'верхнюю сторону'],
  ['правый верхний угол', 'в правом верхнем углу', 'правый верхний угол'],
  ['левая сторона', 'на левой стороне', 'левую сторону'],
  ['центр', 'в центре', 'центр'],
  ['правая сторона', 'на правой стороне', 'правую сторону'],
  ['левый нижний угол', 'в левом нижнем углу', 'левый нижний угол'],
  ['нижняя сторона', 'на нижней стороне', 'нижнюю сторону'],
  ['правый нижний угол', 'в правом нижнем углу', 'правый нижний угол'],
];

// A point's area of the board: its name, and "where" (в левом верхнем углу).
export const regionName = p => REGIONS[regionOf(p)][0];
export const regionIn = p => REGIONS[regionOf(p)][1];

// Where a group lies seen from the move: "слева", "сверху справа", or '' when around it.
function sideOf(move, stones) {
  const cx = stones.reduce((s, p) => s + ptX(p), 0) / stones.length, cy = stones.reduce((s, p) => s + ptY(p), 0) / stones.length;
  const dx = cx - ptX(move), dy = cy - ptY(move), out = [];
  if (dy <= -1.5) out.push('сверху'); else if (dy >= 1.5) out.push('снизу');
  if (dx <= -1.5) out.push('слева'); else if (dx >= 1.5) out.push('справа');
  return out.join(' ');
}

// ------------------------------------------------------------------ shapes

const CORNER_NAMES = { '3-3': 'сан-сан (3-3)', '4-4': 'хоси (4-4)', '3-4': 'комоку (3-4)', '3-5': 'мокухадзуси (3-5)', '4-5': 'таками (4-5)' };

// The named shape (explain.js shapeFacts), in a few words: for the coach's move.
const FORM_SHORT = {
  corner: f => `ход в ${CORNER_NAMES[f.point]}`,
  hane: () => 'хане', block: () => 'блок', attach: () => 'прилипание (цукэ)',
  tiger: () => 'висячее соединение', bamboo: () => 'бамбуковое соединение', extend: () => 'вытягивание',
  kosumi: () => 'косуми', jump: () => 'прыжок на одну линию', keima: () => 'ход конём (кэйма)',
  bigJump: () => 'прыжок через две линии', bigKeima: () => 'большой ход конём', shoulder: () => 'удар в плечо',
  cap: () => 'шапка (боси)', approach: () => 'подход к углу (какари)', extension: () => 'раскрытие вдоль стороны',
};

// The named shapes: a title, what the shape is good at (plus) and what it's
// weak at (minus, or null). Read as "Title: plus, но minus."
const FORMS = {
  corner: {
    title: f => ({ '3-3': 'Сан-сан (3-3)', '4-4': 'Хоси (4-4)', '3-4': 'Комоку (3-4)', '3-5': 'Мокухадзуси (3-5)', '4-5': 'Таками (4-5)' })[f.point],
    plus: f => ({
      '3-3': 'ход сразу и надёжно забирает угол себе',
      '4-4': 'быстрый ход в угол, который смотрит сразу на обе стороны и в центр',
      '3-4': 'угол держится прочно, а ход готовит развитие вдоль стороны',
      '3-5': 'ход смотрит вдоль стороны и наружу, его трудно прижать снаружи',
      '4-5': 'высокий ход, нацеленный на влияние',
    })[f.point],
    minus: f => ({
      '3-3': 'ход низкий и почти не даёт влияния на остальную доску',
      '4-4': 'угол пока не закрыт — соперник ещё может вторгнуться в 3-3',
      '3-4': 'ход чуть медленнее хоси и меньше смотрит в центр',
      '3-5': 'угол закрыт не до конца',
      '4-5': 'угол под ним остаётся открытым',
    })[f.point],
  },
  hane: { title: f => `Хане вокруг камня соперника на ${P(f.at)}`, plus: () => 'камень загибается вокруг «головы» чужого камня, отнимает у него свободы и не даёт ему расти в эту сторону', minus: () => 'у хане остаются точки разреза, которые соперник может использовать' },
  block: { title: f => `Блок у ${P(f.at)}`, plus: () => 'камень встаёт на пути камней соперника и отгораживает свою территорию', minus: () => 'это ответный ход: если прорыва не было, он может оказаться медленным' },
  attach: { title: f => `Прилипание (цукэ) к камню соперника на ${P(f.at)}`, plus: () => 'прямой контакт заставляет соперника сразу определиться с формой', minus: () => 'контакт помогает и сопернику: отвечая, он укрепляет свои камни' },
  tiger: { title: () => 'Висячее соединение («пасть тигра»)', plus: f => `точка разреза ${P(f.at)} закрыта гибко — камень соперника там сразу попадёт в атари`, minus: f => `пункт ${P(f.at)} остаётся пустым, и соперник может использовать его для угроз` },
  bamboo: { title: () => 'Бамбуковое соединение', plus: () => 'разрезать нельзя — если соперник займёт один проход, камни соединятся через другой', minus: () => 'форма тяжеловатая и медленная' },
  extend: { title: f => `Вытягивание от камня на ${P(f.at)}`, plus: () => 'самый прочный ход — у группы прибавляются свободы, слабых мест не появляется', minus: () => 'ход медленный: группа растёт всего на один камень' },
  kosumi: { title: f => `Косуми (диагональный ход) от камня на ${P(f.at)}`, plus: () => 'такую связь не разрезать — на любую попытку есть ответ в соседний пункт', minus: () => 'ход неторопливый и мало продвигается' },
  jump: { title: f => `Прыжок на одну линию (иккэн-тоби) от камня на ${P(f.at)}`, plus: () => 'быстрое развитие, а разрезать такую связь соперник почти не может; хорошая форма, чтобы выйти в центр', minus: () => 'у соперника есть повод «подглядывать» (нодзоки) в пункт между камнями' },
  keima: { title: f => `Ход конём (кэйма) от камня на ${P(f.at)}`, plus: () => 'быстрее, чем косуми, и хорошо огораживает территорию', minus: () => 'связь тоньше — соперник может вклиниться и попробовать её разрезать' },
  bigJump: { title: f => `Прыжок через две линии (ни-кэн тоби) от камня на ${P(f.at)}`, plus: () => 'очень быстрый ход', minus: () => 'связь тонкая — соперник может вклиниться между камнями' },
  bigKeima: { title: f => `Большой ход конём (огэйма) от камня на ${P(f.at)}`, plus: () => 'широкий и лёгкий ход', minus: () => 'связь между камнями слабая' },
  shoulder: { title: f => `Удар в плечо (катацуки) по камню соперника на ${P(f.at)}`, plus: () => 'прижимает его к краю и строит стену и влияние к центру', minus: () => 'взамен соперник получает территорию у края' },
  cap: { title: f => `Шапка (боси) над камнем соперника на ${P(f.at)}`, plus: () => 'перекрывает ему выход в центр, и камням соперника становится тесно', minus: () => 'сам камень шапки пока лёгкий и может стать мишенью' },
  approach: { title: f => `Подход к углу (какари) к камню соперника на ${P(f.at)}`, plus: () => 'не даёт спокойно закрыть угол и начинает борьбу за прилегающую сторону', minus: () => 'подходящий камень пока один, и ему ещё нужно устроиться' },
  extension: { title: f => `Раскрытие вдоль стороны (хираки) на ${f.gap} ${plural(f.gap, 'пункт', 'пункта', 'пунктов')} от камня на ${P(f.at)}`, plus: () => 'даёт группе базу на стороне, где ей легче жить, и намечает территорию', minus: f => f.gap >= 4 ? 'раскрытие широкое — соперник может вторгнуться в промежуток' : null },
};
// A named shape in a few words, or null (the problem hints use it).
export const formShort = f => (f && FORM_SHORT[f.name] ? FORM_SHORT[f.name](f) : null);
const formPlus = f => FORMS[f.name] && FORMS[f.name].plus(f);
const formMinus = f => FORMS[f.name] && FORMS[f.name].minus(f);
// What the check of the shape's weak point (explain.js weaknessFacts, kind
// 'form') says: minus, when the weakness is real here (the opponent's move
// there is one of their best), or hold, when it isn't (with what it would cost).
const ATTACK = { jump: 'вклинившись туда', bigJump: 'вклинившись туда', keima: 'вклинившись туда', bigKeima: 'вклинившись туда', hane: 'разрезав там', extension: 'вторгнувшись туда' };
function weakText(f, w, numbers) {
  const base = formMinus(f);
  if (!w) return { minus: base, hold: null };
  const q = P(w.point);
  if (w.status === 'real') {
    const line = numbers && w.pv && w.pv.length ? ` (вероятное продолжение: ${[w.point, ...w.pv.slice(0, 3)].map(p => p === PASS ? 'пас' : P(p)).join(' → ')})` : '';
    return { minus: `${base || 'у формы есть слабое место'} — и это реальная угроза: соперник может сыграть ${q}, по расчёту тренера это один из его лучших ходов${line}`, hold: null };
  }
  if (w.status === 'costly') {
    const cost = numbers ? ` потерял бы около ${nPointsGen(Math.max(2, Math.round(w.loss)))}` : ' только проиграл бы';
    return { minus: null, hold: `Слабое место ${q} здесь держится: ${ATTACK[f.name] || 'сыграв туда'}, соперник${cost}.` };
  }
  return { minus: null, hold: `Слабое место ${q} сейчас не опасно: у соперника там нет хорошего хода.` };
}

// The whole line: "Title: plus, но minus." (w: the checked weak point, if any).
function formLine(f, w = null, numbers = true) {
  if (!FORMS[f.name]) return null;
  const { minus, hold } = weakText(f, w, numbers);
  return `${FORMS[f.name].title(f)}: ${formPlus(f)}${minus ? `, но ${minus}` : ''}.${hold ? ` ${hold}` : ''}`;
}

// The coach's move in a few words, from the stones alone: what it does
// tactically ("— он захватывает 2 камня"), else its shape ("— это кэйма").
// '' when there's nothing to name.
function bestIdea(before, best) {
  const idea = bestFacts(before, best);
  return !idea ? '' : idea.verb ? ` — он ${idea.text}` : ` — это ${idea.text}`;
}
function bestFacts(before, best) {
  if (!before || best == null || best === PASS || !before.isLegal(best)) return null;
  const after = before.clone();
  after.play(best);
  const facts = [...boardFacts(before, after, best), ...shapeFacts(before, after, best)];
  const f = t => facts.find(x => x.type === t);
  const capture = f('capture'), atari = f('atari'), rescue = f('rescue'), form = f('form');
  const verb = text => ({ text, verb: true });
  if (capture) return verb(capture.ko ? 'забирает ко' : `захватывает ${capture.stones.length === 1 ? 'камень соперника' : nStones(capture.stones.length)}`);
  if (atari) return atari.double ? { text: 'двойное атари' } : verb(`ставит ${atari.stones.length === 1 ? 'камень соперника' : nStones(atari.stones.length)} в атари`);
  if (rescue) return verb(`спасает ${rescue.stones.length === 1 ? 'камень' : nStones(rescue.stones.length)} из атари`);
  if (f('connect')) return verb('соединяет группы');
  if (f('separates')) return verb('разрезает камни соперника');
  return form ? { text: FORM_SHORT[form.name](form) } : null;
}

// ------------------------------------------------------------------ the verdict

// How many points behind the best a move can be and still show as Good at each
// level (SHOWN): beginners and improving players see an inaccuracy as Good.
const CLOSE = { beginner: 4, improving: 4, strong: 1.5 };

// Where the coach's move was compared with the played one: 'here' (close by,
// a better way to play the same spot), 'elsewhere' (in another area of the
// board: the bigger move was somewhere else) or null (in between, or unknown).
export function whereBetter(move, best) {
  if (move == null || move === PASS || best === PASS) return null;
  const d = Math.max(Math.abs(ptX(move) - ptX(best)), Math.abs(ptY(move) - ptY(best)));
  return d <= 2 ? 'here' : d >= 4 && regionOf(move) !== regionOf(best) ? 'elsewhere' : null;
}

// The sentence after the grade: how the move compares with the coach's choice,
// and what the coach's move would have done. before: the position before the
// move, to describe the coach's move (optional).
// short: the panel's plus/minus report (mistakeReport) follows, and says the
// loss and the area itself.
export function verdict(g, level, shown, before = null, short = false) {
  const B = level === 'beginner', S = level === 'strong';
  if (g.grade === 'best') {
    if (!(g.gap >= CLOSE[level])) return 'Именно этот ход выбрал бы тренер.';
    if (B) return 'Именно этот ход выбрал бы тренер, и других хороших вариантов здесь не было.';
    if (S) return `Именно этот ход выбрал бы тренер; следующий вариант хуже на ${g.gap.toFixed(1)} очка.`;
    return `Именно этот ход выбрал бы тренер. Близких вариантов не было: следующий по силе хуже примерно на ${nPoints(Math.round(g.gap))}.`;
  }
  const passed = g.bestMove === PASS;
  const idea = passed ? '' : bestIdea(before, g.bestMove);
  const best = passed ? '<b>пас</b>' : `<b>${P(g.bestMove)}</b>`;
  if (!shown.flagged) {
    return g.ptLoss < 0.5 && g.wrLoss < 0.02
      ? `Ход не хуже выбора тренера, ${best}${idea}.`
      : `Хороший ход. Тренер немного предпочёл бы ${best}${idea}.`;
  }
  // A better way to play here, or a bigger move somewhere else: they're different lessons.
  const where = whereBetter(g.move, g.bestMove);
  const place = where === 'here' ? ' Это более сильный ход в том же месте.' : '';
  const area = where === 'elsewhere' ? ` Самый важный ход был в другой части доски — ${regionIn(g.bestMove)}.` : '';
  if (short && !passed) return `${B ? 'Тренер сыграл бы' : 'Лучше было'} ${best}${idea}.${place}`;
  if (B) return passed ? 'Тренер бы спасовал.' : `Тренер сыграл бы ${best}${idea}.${place}${area}`;
  if (g.ptLoss < 0.5) {
    return S ? `По очкам почти как ${best}${idea}, но шансы на победу ниже на ${Math.round(g.wrLoss * 100)}%.`
      : `По очкам почти как ${best}${idea}, но рискованнее.`;
  }
  const loss = ` Этот ход теряет около <b>${g.ptLoss.toFixed(1)} очка</b>${S && g.wrLoss >= 0.01 ? ` (шансы на победу −${Math.round(g.wrLoss * 100)}%)` : ''}.`;
  return `Лучше было ${best}${idea}.${place}${loss}${area}`;
}

// After the AI's move (board: the position after it, the player to move): when
// the coach's best reply is somewhere else, the move needn't be answered. Names
// the area of the biggest move, not the point (Hint gives that). Silent when
// the reply is near the AI's stone or on a liberty of a chain touching it, when
// the AI's move left the player's stones in atari, when the coach would pass,
// or in a live fight: a group of the player's within two lines of the AI's
// stone has two liberties or fewer.
export function ignoreNote(board, aiMove, an) {
  const top = an && an.moves && an.moves[0];
  if (!top || top.move === PASS || aiMove === PASS) return null;
  const player = board.toPlay, candidates = [top.move, ...(top.twins || [])];
  const near = q => Math.max(Math.abs(ptX(q) - ptX(aiMove)), Math.abs(ptY(q) - ptY(aiMove))) <= 2;
  if (candidates.some(near)) return null;
  for (let y = Math.max(0, ptY(aiMove) - 2); y <= Math.min(N - 1, ptY(aiMove) + 2); y++) {
    for (let x = Math.max(0, ptX(aiMove) - 2); x <= Math.min(N - 1, ptX(aiMove) + 2); x++) {
      const p = pt(x, y);
      if (board.color[p] === player && board.chainLibs(p).length <= 2) return null;
    }
  }
  for (const p of [aiMove, ...D4.map(d => aiMove + d)]) {
    const c = board.color[p];
    if (c !== BLACK && c !== WHITE) continue;
    const libs = board.chainLibs(p);
    if (c === player && libs.length === 1) return null;
    if (candidates.some(q => libs.includes(q))) return null;
  }
  return `Отвечать на этот ход напрямую не обязательно. Самый большой ход сейчас — ${regionIn(top.move)}.`;
}

// Find it yourself: the explanation lines minus any that would give the answer
// away, i.e. that name one of `points`.
export function hideAnswer(lines, points) {
  const names = points.map(p => new RegExp(`\\b${ptName(p)}\\b`));
  return lines.filter(t => !names.some(re => re.test(t)));
}

// Why a hinted move is worth playing: its tactical point, else its shape.
const HINT_FACTS = new Set(['capture', 'rescue', 'atari', 'connect', 'separates', 'form']);
export function hintReason(board, move, ctx) {
  if (move === PASS) return null;
  const after = board.clone();
  after.play(move);
  const facts = [...boardFacts(board, after, move), ...shapeFacts(board, after, move)].filter(f => HINT_FACTS.has(f.type));
  const line = facts.length ? describe(facts, { level: ctx.level, you: ctx.you, mover: board.toPlay, intent: true })[0] : null;
  return line ? `${ptName(move)}: ${line}` : null;
}

// What the move does to the areas around it (explain.js purposeFacts), one
// clause per kind: "укрепляет свою территорию на верхней стороне (≈ +4 очка)
// и в правом верхнем углу".
function regionClause(regions, numbers) {
  const kind = regions[0].kind, places = regions.map(r => {
    const [, where, acc] = REGIONS[r.region];
    const pts = numbers && r.points >= 1.5 ? ` (≈ +${nPoints(Math.round(r.points))})` : '';
    return (kind === 'claims' ? acc : where) + pts;
  }).join(' и ');
  if (kind === 'protects') return `укрепляет свою территорию ${places}`;
  if (kind === 'reduces') return `уменьшает территорию соперника ${places}`;
  if (kind === 'claims') return `закрепляет за собой ${places}`;
  return `намечает территорию ${places}`;
}

const SHAPES = {
  contact: ['Ход вплотную к камню соперника (контактная игра).'],
  block: [],
  extend: ['Прочно вытягивается от своих камней.'],
  diagonal: ['Диагональный ход — гибкая форма, которую трудно разрезать.'],
  opening: ['Дебютный ход, размечающий большую территорию.'],
  lowOpening: ['Такой низкий дебютный ход забирает мало пространства.'],
  open: [],
};

const overlaps = (a, b) => !!a && !!b && a.some(p => b.includes(p));

// A forcing move (explain.js threatFacts' `forcing`): the threat, that the
// opponent has to answer it, where, and what the mover plays next on the
// expected line.
function forcingLine(f, what, atariSaid, ctx, w) {
  const opp = 3 - ctx.mover, R = P(f.forcing.reply), T = f.forcing.then;
  const local = T != null && T !== PASS && dist(T, f.forcing.reply) <= 3;
  const elsewhere = T != null && !local;
  const then = local ? ` После этого можно сыграть ${P(T)}.` : elsewhere ? ' После этого можно играть в другом месте.' : '';
  const must = `${cap(w.dat(opp))} придётся ответить на ${R}.`;
  return atariSaid ? `Форсирующий ход (сэнтэ): ${must}${then}` : `Угрожает ${what} — это форсирующий ход (сэнтэ). ${must}${then}`;
}

// Facts about what a move aims at or how it looks: left out under a mistake.
const UPSIDES = new Set(['cut', 'threat', 'initiative', 'atari', 'connect', 'shape', 'otherwise']);

// Under a mistake: the opponent's expected answer (explain.js answerFacts) and
// what it does. `takes`: the stones it attacks are lost anyway.
function answerLine(f, ctx, w, takes) {
  const opp = 3 - ctx.mover, B = ctx.level === 'beginner', at = P(f.move), t = f.what;
  const they = `${cap(w.dat(opp))} достаточно ответить на ${at}`;
  if (!t) return null;
  if (t.type === 'capture') return t.ko ? `${they}, чтобы забрать ко.` : `${they}, чтобы захватить ${w.stones(ctx.mover, t.stones)}.`;
  if (t.type === 'atari' && t.double) return `${they} двойным атари${B ? ' — под угрозой окажутся сразу две группы' : ''}.`;
  if (t.type === 'atari') {
    const n = t.stones.length;
    const fate = takes ? ` Спасти ${n === 1 ? 'его' : 'их'} уже не получится.` : t.trapped === 'ladder' ? ' Убежать не выйдет: это лесенка (сичо).' : t.trapped ? ' Убежать не выйдет.' : '';
    return `${they}, чтобы поставить ${w.stones(ctx.mover, t.stones)} в атари.${fate}`;
  }
  if (t.type === 'cut') return `${they}, чтобы разрезать ${w.stonesAll(ctx.mover)}.`;
  if (t.type === 'rescue') return `${they}, чтобы спокойно спасти ${t.stones.length === 1 ? 'свой камень' : 'свои камни'}.`;
  return null;
}

// The coach's explanation of a graded move: one sentence per fact, worded for
// ctx.level. ctx.shown is the grade as shown (levelGrade), once known.
export function describe(facts, ctx) {
  const { level, mover } = ctx, opp = 3 - mover, w = words(ctx);
  const B = level === 'beginner', S = level === 'strong', numbers = !B;
  const find = t => facts.find(f => f.type === t);
  const threat = find('threat'), init = find('initiative'), purpose = find('purpose');
  const dead = find('deadTarget'), capture = find('capture'), atari = find('atari');
  const sente = !!(init && init.sente);
  // Lines that criticise the move wait for a grade that agrees (ctx.shown).
  const flagged = !!(ctx.shown && ctx.shown.flagged);
  const tactical = !!(capture || atari || threat || find('rescue'));
  const answer = flagged ? find('answer') : null, lost = find('losesStones');
  const answerTakes = !!(answer && answer.what && answer.what.stones && overlaps(answer.what.stones, lost && lost.stones));
  const out = [];
  if (answer) {
    const line = answerLine(answer, ctx, w, answerTakes);
    if (line) out.push(line);
  }
  for (const f of facts) {
    if (flagged && UPSIDES.has(f.type) && !(f.type === 'atari' && f.double)) continue;
    switch (f.type) {
      case 'pass': out.push('Пас.'); break;
      case 'capture': {
        const n = f.stones.length;
        const already = flagged && overlaps(f.stones, dead && dead.stones) ? (n === 1 ? ', который и так был мёртв' : ', которые и так были мертвы') : '';
        out.push(f.ko ? 'Забирает ко.' : `Захватывает ${nStones(n)}${already}.`);
        break;
      }
      case 'rescue': {
        if (find('hopelessRescue')) break;
        const n = f.stones.length, thing = n === 1 ? 'камень' : nStones(n), them = n === 1 ? 'него' : 'них';
        if (f.libs >= 3 || (f.libs === 2 && !f.ladder)) out.push(`Спасает ${thing} из атари.${B ? ` Теперь у ${them} ${f.libs} ${plural(f.libs, 'свобода', 'свободы', 'свобод')}.` : ''}`);
        else if (f.libs === 2) out.push(`Убегает из атари, но с двумя свободами ${n === 1 ? 'камень' : 'камни'} ещё можно поймать лесенкой (сичо).`);
        else out.push(`Пытается спасти ${thing}, но ${n === 1 ? 'он всё ещё' : 'они всё ещё'} в атари.`);
        break;
      }
      case 'hopelessRescue':
        if (flagged) out.push(`Пытается спасти ${nStones(f.stones.length)}, но тренер считает, что ${f.stones.length === 1 ? 'его' : 'их'} всё равно захватят.`);
        break;
      case 'atari': {
        if (overlaps(f.stones, dead && dead.stones)) break;
        if (f.double) { out.push('Двойное атари! Угроза сразу двум группам — спасти обе соперник не сможет.'); break; }
        if (!B && threat && overlaps(threat.what.stones, f.stones)) break;
        const n = f.stones.length;
        const esc = f.trapped === 'ladder' ? ' Убежать не выйдет: это лесенка (сичо).' : f.trapped ? ' Убежать не выйдет — это сеть (гэта).' : '';
        out.push(B ? `Ставит ${w.stones(opp, f.stones)} в атари: у ${n === 1 ? 'него' : 'них'} осталась одна свобода.${esc}`
          : `Атари: угрожает следующим ходом захватить ${nStones(n)}.${esc}`);
        break;
      }
      case 'deadTarget': {
        if (overlaps(f.stones, capture && capture.stones)) break;
        if (!ctx.shown || !ctx.shown.flagged) break;
        const n = f.stones.length, it = n === 1 ? 'его' : 'их';
        out.push(B ? `${cap(w.stones(opp, f.stones))} и так уже ${n === 1 ? 'пойман' : 'пойманы'}, захват может подождать. Поищите ход побольше.`
          : `${cap(w.stones(opp, f.stones))} и так уже ${n === 1 ? 'мёртв' : 'мертвы'}: атаковать ${it} почти ничего не даёт.`);
        break;
      }
      case 'connect': out.push(`Соединяет ${f.groups} ${plural(f.groups, 'группу', 'группы', 'групп')} в одну — теперь их нельзя атаковать по отдельности.`); break;
      case 'alreadyConnected': {
        if (!ctx.shown || tactical) break;
        const bamboo = f.via === 'bamboo';
        if (!ctx.shown.flagged) out.push(bamboo ? 'Наглухо закрывает бамбуковое соединение.' : 'Наглухо закрывает диагональную связь.');
        else if (B) {
          const how = bamboo ? ': между ними было два прохода, и на ход соперника в один всегда можно ответить в другой' : ' по диагонали';
          out.push(`Камни и так были надёжно связаны${how}. Заполнять промежуток — значит строить неуклюжую форму «пустой треугольник».`);
        } else out.push(`Камни уже были связаны ${bamboo ? 'бамбуковым соединением' : 'по диагонали'}, поэтому соединение здесь даёт пустой треугольник.`);
        break;
      }
      case 'emptyTriangle':
        if (!flagged || tactical || find('alreadyConnected')) break;
        out.push(B ? 'Получается пустой треугольник: три камня буквой «Г». Это медленная форма с малым числом свобод.'
          : 'Получается пустой треугольник — неэффективная форма: камни мешают друг другу и дают мало свобод.');
        break;
      case 'cut': out.push(B ? `Разрезает ${w.stonesAll(opp)} на отдельные группы — каждой из них теперь труднее выжить.` : `Разрезает ${w.stonesAll(opp)}: соперник получает две слабые группы вместо одной.`); break;
      case 'stoneLost': {
        if (!ctx.shown) break;
        const group = f.stones > 1;
        if (!ctx.shown.flagged) out.push(`Жертвует ${group ? 'этой группой' : 'этим камнем'}: ${group ? 'её' : 'его'} захватят, но это помогает в другом месте.`);
        else out.push(`${group ? 'Эту группу' : 'Этот камень'}, скорее всего, захватят.`);
        break;
      }
      case 'losesStones':
        if (!ctx.shown || answerTakes) break;
        if (!flagged) out.push(`Отдаёт ${w.stones(mover, f.stones)} — это жертва ради выгоды в другом месте.`);
        else out.push(B ? `Теперь соперник может захватить ${w.stones(mover, f.stones)}.` : `Оставляет ${w.stones(mover, f.stones)} под захват.`);
        break;
      case 'selfAtari': {
        if (ctx.intent) break;
        out.push(f.stones > 1 ? 'Осторожно: у этой группы теперь только одна свобода — её могут захватить.' : 'Осторожно: у этого камня теперь только одна свобода — его могут захватить.');
        break;
      }
      case 'fewLibs': if (!ctx.intent) out.push('Осторожно: у группы всего две свободы — следите, чтобы её не поставили в атари.'); break;
      case 'ownEye': if (!ctx.intent) out.push(B ? 'Заполняет собственный глаз. Группе для жизни нужны два глаза, поэтому такой ход может её убить.'
        : 'Заполняет собственный глаз — обычно пустая трата хода, а иногда и гибель группы.'); break;
      case 'separates': if (ctx.intent) out.push(`Целится разрезать ${w.stonesAll(opp)}.`); break;
      case 'shape': {
        if (find('form')) break; // the named shape says more
        const badShape = find('emptyTriangle') && flagged;
        const said = SHAPES[f.shape];
        if (said.length && !threat && !purpose && !find('cut') && !(ctx.intent && find('separates')) && !badShape) out.push(said[0]);
        break;
      }
      case 'form': {
        // A plain extension that joins groups is said by the connect line.
        if (f.name === 'extend' && (find('connect') || find('alreadyConnected'))) break;
        if (flagged) {
          // Under a mistake: what the move is, without what it's good at.
          out.push(`По форме это ${FORM_SHORT[f.name](f)}${f.at != null && f.name !== 'corner' ? ` (у ${P(f.at)})` : ''}, но здесь и сейчас такой ход не главный.`);
          break;
        }
        const line = formLine(f, facts.find(x => x.type === 'weakness' && x.kind === 'form'), numbers);
        if (line) out.push(line);
        break;
      }
      case 'strengthens': {
        if (ctx.intent) break;
        const where = sideOf(f.from, f.stones);
        const was = f.before < 0 ? 'без этого хода ей грозила бы серьёзная опасность' : f.before < 0.4 ? 'без этого хода она была бы слабой' : 'без этого хода у неё могли бы появиться проблемы';
        const now = f.after >= 0.8 ? 'теперь она в безопасности' : f.after >= 0.4 ? 'теперь она достаточно устойчива' : f.after >= 0 ? 'теперь ей легче, хотя она ещё слабая' : 'но и теперь она в опасности';
        const num = numbers ? ` (шансы группы: ${pct(f.before)} → ${pct(f.after)})` : '';
        out.push(`Укрепляет ${w.group(mover)}${where ? ` ${where}` : ''} у ${P(f.at)}: ${was}; ${now}${num}.`);
        break;
      }
      case 'weakens': {
        if (ctx.intent) break;
        if (capture && overlaps(f.stones, capture.stones)) break;
        const where = sideOf(f.from, f.stones);
        const now = f.after <= -0.6 ? 'теперь она, скорее всего, погибнет' : f.after <= -0.1 ? 'теперь она под серьёзной угрозой' : f.after <= 0.4 ? 'она заметно ослабла, и ей придётся защищаться' : 'её положение стало менее уверенным';
        const num = numbers ? ` (шансы группы: ${pct(f.before)} → ${pct(f.after)})` : '';
        out.push(`Давит на ${w.group(opp)}${where ? ` ${where}` : ''} у ${P(f.at)}: ${now}${num}.`);
        break;
      }
      case 'weakness':
        if (f.kind === 'cut' && f.status === 'real' && !ctx.intent) {
          out.push(`Оставляет точку разреза ${P(f.point)}: соперник может разрезать там, и по расчёту тренера это один из его лучших ходов.`);
        }
        break;
      case 'heavy':
        if (ctx.intent) break;
        out.push(B ? `Группа становится тяжёлой: в ней уже ${nStones(f.stones)}, а надёжной жизни у неё нет. Чем больше камней, тем дороже её потерять.`
          : `Тяжёлая группа: в ней уже ${nStones(f.stones)}, а шансы выжить около ${pct(f.chance)}. Добавлять к ней камни — значит увеличивать возможную потерю; часто лучше играть легко или отдать часть камней.`);
        break;
      case 'overconcentrated':
        if (ctx.intent) break;
        out.push('Переконцентрация: вокруг всё и так уже своё, а камни стоят слишком плотно, поэтому ход почти ничего не добавляет.');
        break;
      case 'nearStrength':
        if (ctx.intent) break;
        out.push(`Ход слишком близко к сильной группе соперника у ${P(f.at)}: рядом с чужой силой камню трудно выжить («не играй рядом с силой»).`);
        break;
      case 'firstLine': if (flagged) out.push('Ходы по первой линии в начале партии обычно слишком малы: они почти не дают территории.'); break;
      case 'threat': {
        const t = f.what;
        const what = t.type === 'capture' ? `захватить ${w.stones(opp, t.stones)}`
          : t.type === 'atari' ? `поставить ${w.stones(opp, t.stones)} в атари` : `разрезать на ${P(f.move)}`;
        if (f.forcing) { out.push(forcingLine(f, what, B && !!(atari && overlaps(t.stones, atari.stones)), ctx, w)); break; }
        const gote = !!init && !init.sente;
        const but = S ? 'это готэ' : `${w.dat(opp)} пока можно не отвечать`;
        if (!B) out.push(gote ? `Угрожает ${what}, но ${but}.` : `${S && sente ? 'Сэнтэ: у' : 'У'}грожает ${what}.`);
        else if (atari && overlaps(t.stones, atari.stones)) {
          if (sente) out.push(`${cap(w.dat(opp))} придётся ${atari.stones.length === 1 ? 'его' : 'их'} спасать.`);
        } else out.push(`Угрожает ${what}${sente ? `, поэтому ${w.dat(opp)} придётся ответить` : ''}.`);
        break;
      }
      case 'initiative':
        if (f.sente && !(purpose && !flagged) && !(threat && threat.forcing) && !B) {
          out.push(`${cap(w.dat(opp))} придётся ответить, и инициатива (сэнтэ) остаётся за ${w.instr(mover)}.`);
        }
        break;
      case 'purpose': {
        if (threat && threat.forcing) break;
        const kinds = [...new Set(f.regions.map(r => r.kind))];
        const what = kinds.map(k => regionClause(f.regions.filter(r => r.kind === k), numbers)).join(', а также ');
        if (flagged) { out.push(`Сам ход ${what}, но это меньше, чем дал бы ход тренера.`); break; }
        const answered = sente && init.reply !== PASS;
        const size = S && f.value >= 2 ? ` В целом ход стоит около ${nPointsGen(Math.round(f.value))}.` : '';
        out.push(answered
          ? `После ответа соперника на ${P(init.reply)} ход ${what}, и право следующего хода (сэнтэ) остаётся за ${w.instr(mover)}.${size}`
          : `Ход ${what}.${size}`);
        break;
      }
      case 'otherwise':
        out.push(`Это ключевой пункт для обеих сторон: иначе сюда ${w.past(opp, 'сыграл бы', 'сыграли бы')} ${w.name(opp)}.`);
        break;
    }
  }
  return out;
}

// Why the coach's move (best) is bigger than the played one (move), from the
// read of the position before them (an: its ownership, +1 Black, and its moves'
// lines): what the coach's move is, the weak groups around it, how much is
// still undecided in its area, whether the played move's area was already
// settled, and how play is expected to go on. For the panel under a flagged move.
export function bestMoveLines(before, move, best, an, ctx) {
  if (!before || !an || !an.ownership || best == null || best === PASS) return [];
  const w = words(ctx), c = before.toPlay, o = 3 - c, B = ctx.level === 'beginner', out = [];
  const own = (p, col) => an.ownership[ptY(p) * N + ptX(p)] * (col === BLACK ? 1 : -1);
  const cheb = (a, b) => Math.max(Math.abs(ptX(a) - ptX(b)), Math.abs(ptY(a) - ptY(b)));
  const mean = xs => xs.reduce((s, v) => s + v, 0) / xs.length;

  // What the coach's move is: its tactics, else its shape in full.
  const idea = bestFacts(before, best);
  if (idea && idea.verb) out.push(`${P(best)} ${idea.text}.`);
  else {
    const after = before.clone();
    if (before.isLegal(best)) {
      after.play(best);
      const form = shapeFacts(before, after, best)[0];
      const line = form && formLine(form);
      if (line) out.push(`${P(best)} — ${line[0].toLowerCase()}${line.slice(1)}`);
    }
  }
  // The weakest group of each side next to the coach's move.
  const weakest = col => {
    let top = null;
    for (const g of looseGroups(before, col)) {
      if (!g.some(p => cheb(p, best) <= 3)) continue;
      const v = mean(g.map(p => own(p, col)));
      if (v < 0.5 && (!top || v < top.v)) top = { v, at: g.reduce((m, p) => cheb(p, best) < cheb(m, best) ? p : m, g[0]) };
    }
    return top;
  };
  const num = v => B ? '' : ` (шансы ~${pct(v)})`;
  const mine = weakest(c), theirs = weakest(o);
  if (mine) out.push(`Рядом ${w.groupNom(c)} у ${P(mine.at)}, и она слабая${num(mine.v)}: ход тренера её укрепляет, а иначе соперник начнёт на неё атаку.`);
  if (theirs) out.push(`Рядом слабая ${w.groupNom(o)} у ${P(theirs.at)}${num(theirs.v)}: ход тренера давит на неё и мешает ей устроиться.`);
  // Undecided points around the coach's move: who plays there first gets most of them.
  const open = POINTS_NEAR(before, best, 3).filter(p => before.color[p] === 0 && Math.abs(own(p, BLACK)) < 0.5).length;
  if (open >= 4) out.push(`Вокруг ${P(best)} ещё около ${open} ${plural(open, 'неподелённого пункта', 'неподелённых пунктов', 'неподелённых пунктов')} — кто сыграет здесь первым, заберёт большую их часть.`);
  // The played move's area, when it was already settled.
  if (move != null && move !== PASS && cheb(move, best) >= 4) {
    const there = POINTS_NEAR(before, move, 2).filter(p => before.color[p] === 0 && p !== move);
    if (there.length >= 4 && there.filter(p => Math.abs(own(p, BLACK)) > 0.6).length >= there.length * 0.7) {
      out.push(`А вокруг ${P(move)} почти всё уже поделено, поэтому ход там приносит мало.`);
    }
  }
  // How play is expected to go on after the coach's move.
  const entry = an.moves && an.moves.find(m => m.move === best);
  if (!B && entry && entry.pv && entry.pv.length) {
    const line = [best, ...entry.pv.slice(0, 5)].map(p => p === PASS ? 'пас' : P(p));
    out.push(`Ожидаемое продолжение: ${line.join(' → ')}.`);
  }
  return out;
}
const POINTS_NEAR = (b, p, r) => {
  const out = [];
  for (let y = Math.max(0, ptY(p) - r); y <= Math.min(N - 1, ptY(p) + r); y++) {
    for (let x = Math.max(0, ptX(p) - r); x <= Math.min(N - 1, ptX(p) + r); x++) out.push(pt(x, y));
  }
  return out;
};

// A flagged move taken apart: its strengths (plus), its weaknesses (minus) and
// why the weaknesses win (why): what the move is worth against what the
// coach's move is worth, its main fault, and what makes the coach's move
// bigger (bestMoveLines). before: the position before the move; an: its read.
const PLUS_FACTS = new Set(['capture', 'rescue', 'atari', 'connect', 'cut', 'threat', 'initiative', 'purpose', 'strengthens', 'weakens', 'otherwise']);
const lcFirst = s => /^.[А-ЯЁA-Z]/.test(s) ? s : s[0].toLowerCase() + s.slice(1);
export function mistakeReport(facts, ctx, { before, move, g, an }) {
  const B = ctx.level === 'beginner', best = g.bestMove;
  const find = t => facts.find(f => f.type === t);
  const form = find('form');

  const weak = form && facts.find(f => f.type === 'weakness' && f.kind === 'form');
  const wt = form ? weakText(form, weak, !B) : { minus: null, hold: null };
  const plus = [];
  if (form && FORMS[form.name]) plus.push(`${FORMS[form.name].title(form)}: ${formPlus(form)}.`);
  if (wt.hold) plus.push(wt.hold);
  plus.push(...describe(facts.filter(f => PLUS_FACTS.has(f.type)), { ...ctx, shown: { ...ctx.shown, flagged: false } }));

  const faults = mistakeLines(facts, ctx);
  const minus = [...faults];
  if (wt.minus) minus.push(`${cap(wt.minus)}.`);
  if (whereBetter(move, best) === 'elsewhere') minus.push(`Ход сыгран не там, где сейчас главное: важнее всего ${regionIn(best)}.`);
  if (!minus.length) minus.push('Явных дефектов у хода нет — он просто слишком мал для этого момента.');

  const why = [];
  const value = find('value');
  if (B) why.push(`Ход ${P(best)} даёт больше, чем этот.`);
  else if (value) {
    const v = value.value, bv = Math.round(v + g.ptLoss);
    why.push(v >= 1
      ? `Сам ход приносит около ${nPointsGen(Math.round(v))}, а ${P(best)} — около ${nPointsGen(bv)}. Разница — ${g.ptLoss.toFixed(1)} очка, и плюсы хода её не покрывают.`
      : `Сам ход почти ничего не приносит (меньше очка), а ${P(best)} — около ${nPointsGen(bv)}.`);
  } else why.push(`По подсчёту тренера этот ход на ${g.ptLoss.toFixed(1)} очка хуже, чем ${P(best)}.`);
  if (faults.length) why.push(`Главная проблема: ${lcFirst(faults[0].replace(/^Осторожно: /, ""))}`);
  why.push(...bestMoveLines(before, move, best, an, ctx));
  return { plus, minus, why };
}

// Of describe's lines for a flagged move, the ones that say what went wrong.
const FAULTS = new Set(['answer', 'losesStones', 'selfAtari', 'ownEye', 'fewLibs', 'hopelessRescue', 'deadTarget', 'firstLine', 'emptyTriangle', 'weakness', 'heavy', 'overconcentrated', 'nearStrength']);
export function mistakeLines(facts, ctx) {
  const plain = new Set(describe(facts.filter(f => !FAULTS.has(f.type)), ctx));
  return describe(facts, ctx).filter(t => !plain.has(t));
}

// Under a flagged move whose better point the opponent played straight after.
export function missedLine(point, ctx) {
  const w = words(ctx), opp = 3 - ctx.mover;
  return `${cap(w.name(ctx.mover))} ${w.past(ctx.mover, 'пропустил', 'пропустили')} ${P(point)}, и ${w.name(opp)} сразу ${w.past(opp, 'занял', 'заняли')} этот пункт.`;
}

// A short note on an ungraded (AI) move: only what the player must react to.
export function describeNote(facts, ctx) {
  const opp = 3 - ctx.mover, w = words(ctx), out = [];
  for (const f of facts) {
    if (f.type === 'capture') out.push(f.ko ? 'Забирает ко.' : `Захватывает ${w.stones(opp, f.stones)}.`);
    else if (f.type === 'atari') out.push(f.double ? 'Двойное атари: под угрозой сразу две группы!' : `${cap(w.stones(opp, f.stones))} теперь в атари.`);
    else if (f.type === 'cut') out.push(`Разрезает ${w.stonesAll(opp)}.`);
  }
  return out;
}

const KO = new Set(['ko', 'superko']);

// Warnings about chains in atari, checked against the rules: a capture or an
// escape that ko forbids right now is explained instead of recommended.
// names.who(c): 'You', 'AI' or a colour name (app.js).
export function atariWarnings(board, check, names) {
  const me = board.toPlay, out = [];
  const you = names.who(BLACK) === 'You' ? BLACK : names.who(WHITE) === 'You' ? WHITE : 0;
  const w = words({ you }), isAI = c => !!you && c !== you;
  for (const t of threats(board)) {
    if (t.libs.length !== 1) continue;
    const n = t.stones.length, lib = P(t.libs[0]), S = cap(w.stones(t.color, t.stones));
    const r = check(t.libs[0]), ko = !r.ok && KO.has(r.reason);
    if (t.color === me && isAI(me)) {
      if (ko) out.push({ kind: 'warn', text: `${S} в атари, и сейчас ИИ не может убежать на ${lib} из-за ко.` });
      else if (ladderCapture(board, t.stones[0])) out.push({ kind: 'warn', text: `${S} в атари и не может убежать: ход на ${lib} всё равно ведёт к захвату.` });
      else out.push({ kind: 'warn', text: `${S} в атари: ИИ может убежать на ${lib} или захватить соседний камень.` });
    } else if (t.color === me) {
      if (ko) out.push({ kind: 'warn', text: `${S} в атари, но сейчас нельзя убежать на ${lib} из-за ко.` });
      else if (ladderCapture(board, t.stones[0])) out.push({ kind: 'warn', text: `${S} в атари и не может убежать: ход на ${lib} лишь ведёт к захвату (лесенка или тупик) и теряет ещё больше камней.` });
      else out.push({ kind: 'warn', text: `${S} в атари. Убегайте на ${lib} или захватите соседний камень, чтобы ${n > 1 ? 'их' : 'его'} спасти.` });
    } else if (ko) {
      out.push({ kind: 'chance', text: `${S} в атари, но захватить на ${lib} сразу нельзя из-за ко. Сначала сыграйте сильный ход в другом месте (угрозу ко); если соперник на неё не ответит, можно будет забрать.` });
    } else {
      out.push({ kind: 'chance', text: `${S} в атари: можно захватить на ${lib}.` });
    }
  }
  return out;
}
