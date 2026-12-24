// streak-card234.test.cjs — пакет AH перебора 2.3.4 (QC 23 Dec 12:24):
// карточка серии не печатает «Поражения, 0 подряд» и жёсткое окно.
// Ничьи называются ничьими, поражения — только доказанные, неизвестная
// серия — «неизвестна», окно — фактическое число боёв, невозможные
// значения — «—». Исполняется настоящий модуль и настоящий рендер
// карточки из index.html (exe и сайт — один файл теста в обоих деревьях).
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const IS_EXE = fs.existsSync(path.join(ROOT, 'renderer', 'index.html'));
const INDEX = IS_EXE ? path.join(ROOT, 'renderer', 'index.html') : path.join(ROOT, 'index.html');
const mod = require(
  IS_EXE
    ? path.join(ROOT, 'renderer', 'game-features-core2.js')
    : path.join(ROOT, 'game-features-core2.js'),
);

const base = Date.now() - 200 * 3600e3;
const H = (arr) =>
  arr.map((e, i) => ({
    at: new Date(base + i * 3600e3).toISOString(),
    damage: 1000 + i,
    ...e,
  }));
const win = { battles: 1, wins: 1 };
const loss = { battles: 1, wins: 0, losses: 1 };
const draw = { battles: 1, wins: 0, draws: 1 };
const unk = { battles: 1, wins: 0 };

function renderCard(st) {
  const html = fs.readFileSync(INDEX, 'utf8');
  const lines = html.split('\n');
  const pluralLine = lines.find((l) => l.startsWith('function plural('));
  const start = lines.findIndex((l) => l.includes('const stLenAH'));
  const end = lines.findIndex((l) => l.includes('const tilt = (st && st.available'));
  assert.ok(pluralLine && start >= 0 && end > start, 'блок карточки серии найден');
  const src = [pluralLine, ...lines.slice(start, end + 1), 'return tilt;'].join('\n');
  const render = new Function('st', 'esc', 'pct', 'fmt', src);
  return render(
    st,
    (x) => String(x == null ? '' : x),
    (x) => x + '%',
    (x) => String(x),
  ).replace(/<[^>]+>/g, ' ');
}

test('AH234 модуль: 0 поражений, ничьи, победы, поражения, неизвестно', () => {
  const wins = mod.computeStreaks(H([win, win, win]), 1500);
  assert.deepEqual(wins.current, { win: true, kind: 'win', length: 3 });
  assert.equal(wins.longestLoss, 0, 'поражений не было — ноль, не выдумка');
  assert.equal(wins.longestNotWin, 0);

  const draws = mod.computeStreaks(H([draw, draw, draw]), 1500);
  assert.equal(draws.current.kind, 'draw', 'ничьи — ничьи, не поражения');
  assert.equal(draws.current.length, 3);
  assert.equal(draws.longestLoss, 0, 'ничьи не поражения и в рекорде');
  assert.equal(draws.longestNotWin, 3);
  assert.match(draws.tilt.reasons[0], /^Серия ничьих: 3 подряд/);

  const losses = mod.computeStreaks(H([loss, loss, loss, loss]), 1500);
  assert.equal(losses.current.kind, 'loss');
  assert.equal(losses.longestLoss, 4);
  assert.match(losses.tilt.reasons[0], /^Серия поражений: 4 подряд/);

  const unknown = mod.computeStreaks(H([unk, unk, unk]), 1500);
  assert.equal(unknown.current.kind, 'notWin', 'wins=0 без счётчиков — не поражение');
  assert.equal(unknown.longestLoss, 0);
  assert.match(unknown.tilt.reasons[0], /^Серия без побед: 3 подряд/);

  const mixedTail = mod.computeStreaks(H([win, win, { battles: 4, wins: 2 }]), 1500);
  assert.deepEqual(mixedTail.current, { win: null, kind: 'unknown', length: 0 });

  const drawThenLoss = mod.computeStreaks(H([draw, loss, loss]), 1500);
  assert.equal(drawThenLoss.current.kind, 'notWin', 'смешанная серия — без побед');
  assert.equal(drawThenLoss.longestLoss, 2, 'хвост поражений считается честно');

  const empty = mod.computeStreaks([], 1500);
  assert.equal(empty.available, false);
  assert.equal(empty.current, null);
  assert.equal(empty.last10, null);
});

test('AH234 модуль: окно серии — фактическое, граница агрегата не врёт', () => {
  const three = mod.computeStreaks(H([win, loss, win]), 1500);
  assert.equal(three.last10.battles, 3);
  assert.equal(three.last10.label, 'последние 3 боя,');

  const one = mod.computeStreaks(H([draw]), 1500);
  assert.equal(one.last10.label, 'последний 1 бой,');

  // Граница окна: агрегат на границе не режется, боёв больше 10 —
  // подпись называет факт, а не жёсткие десять.
  const crossing = mod.computeStreaks(
    H([
      { battles: 6, wins: 6 },
      { battles: 6, wins: 6 },
    ]),
    1500,
  );
  assert.equal(crossing.last10.battles, 12);
  assert.equal(crossing.last10.label, 'последние 12 боёв,');
  assert.equal(crossing.current.length, 12);
});

test('AH234 карточка: честные подписи и «—» на невозможном', () => {
  const winsCard = renderCard(mod.computeStreaks(H([win, win, win]), 1500));
  assert.match(winsCard, /Победы: 3 раза подряд/);
  assert.match(winsCard, /Последние 3 боя: винрейт 100%/);
  assert.doesNotMatch(winsCard, /Поражения/);

  const drawsCard = renderCard(mod.computeStreaks(H([draw, draw]), 1500));
  assert.match(drawsCard, /Ничьи: 2 раза подряд/);
  assert.doesNotMatch(drawsCard, /Поражения/);

  const lossCard = renderCard(mod.computeStreaks(H([loss, loss]), 1500));
  assert.match(lossCard, /Поражения: 2 раза подряд/);

  const unknownCard = renderCard(mod.computeStreaks(H([win, win, { battles: 4, wins: 2 }]), 1500));
  assert.match(unknownCard, /Текущая серия\s+неизвестна/);
  assert.doesNotMatch(unknownCard, /0 (раз|раза) подряд/);
  assert.match(unknownCard, /Последние 6 боёв/);

  for (const length of [0, -2, 2.5, Infinity, '3', null]) {
    const card = renderCard({
      available: true,
      current: { kind: 'win', length },
      last10: null,
      tilt: {},
    });
    assert.match(card, /неизвестна/, 'длина ' + String(length));
    assert.doesNotMatch(card, /Победы:/, 'длина ' + String(length));
  }

  // Окно не верит строке label: подпись — от battles, цифры вне
  // возможного — «—», а не «последние 10» при трёх боях и 150%.
  const lyingWindow = renderCard({
    available: true,
    current: { kind: 'loss', length: 2 },
    last10: { battles: 3, wins: 9, label: 'последние 10 боёв,', winrate: 150, avgDamage: -5 },
    tilt: {},
  });
  assert.match(lyingWindow, /Последние 3 боя: винрейт — · ср\. урон —/);
  assert.doesNotMatch(lyingWindow, /10 боёв|150%|-5/);

  const emptyWindow = renderCard({
    available: true,
    current: { kind: 'draw', length: 1 },
    last10: { battles: 0, label: '', winrate: null, avgDamage: null },
    tilt: {},
  });
  assert.match(emptyWindow, /Ничьи: 1 раз подряд/);
  assert.match(emptyWindow, /Последние бои: винрейт — · ср\. урон —/);
});

test('AH234 exe: streaksHtml и сессионная серия A12 не врут про ничьи', (t) => {
  if (!IS_EXE) return t.skip('streaksHtml и A12 есть только в exe-дереве');
  const html = fs.readFileSync(INDEX, 'utf8');
  const pluralLine = html.split('\n').find((l) => l.startsWith('function plural('));
  const start = html.indexOf('function streaksHtml(){');
  const end = html.indexOf('\nconst escHtml', start);
  assert.ok(start >= 0 && end > start, 'streaksHtml найдена');
  const streaksHtml = (hist) =>
    new Function('S', pluralLine + '\n' + html.slice(start, end) + '\nreturn streaksHtml();')({
      battleHistory: hist,
    }).replace(/<[^>]+>/g, ' ');

  assert.match(streaksHtml([win, win, win]), /✓ 3 победы подряд/);
  assert.match(
    streaksHtml([win, win, win]),
    /Худшая серия без побед:\s+—/,
    'ноль без побед — «—», не серия из нуля',
  );
  assert.match(streaksHtml([draw, draw, draw]), /3 ничьи подряд/);
  assert.match(streaksHtml([draw, draw, draw]), /Лучшая серия побед:\s+—/);
  assert.match(streaksHtml([loss, loss]), /✗ 2 поражения подряд/);
  assert.match(streaksHtml([unk, unk]), /2 боя без побед подряд/);
  // Противоречивые счётчики — не победа и не поражение.
  assert.match(
    streaksHtml([
      { battles: 1, wins: 1, losses: 1 },
      { battles: 1, wins: 1, losses: 1 },
    ]),
    /2 боя без побед подряд/,
  );
  assert.match(
    streaksHtml([
      { battles: 1, wins: 0, losses: 1, draws: 1 },
      { battles: 1, wins: 0, losses: 1, draws: 1 },
    ]),
    /2 боя без побед подряд/,
  );

  const A12 = require(path.join(ROOT, 'section-a12-core.js'));
  assert.equal(A12.streaksTilt([draw, draw, draw]).kind, 'D');
  assert.equal(A12.streaksTilt([draw, draw, draw]).bestLoss, 0);
  assert.equal(A12.streaksTilt([loss, loss, loss]).kind, 'L');
  assert.match(A12.streaksTilt([loss, loss, loss]).tiltText, /^Серия поражений: 3/);
  assert.equal(A12.streaksTilt([unk, unk, unk]).kind, 'N');
  assert.match(A12.streaksTilt([unk, unk, unk]).tiltText, /^Серия без побед: 3/);
  assert.equal(A12.streaksTilt([{ win: false }, { win: false }]).kind, 'L');

  const ui = require(path.join(ROOT, 'renderer', 'section-a12-ui.js')).SectionA12Ui;
  const session = (streaks) =>
    ui
      .sessionHtml(
        {},
        {
          summary: { battles: 3, wins: 0, winrate: 0, avgDamage: 1000 },
          streaks,
          records: {},
        },
      )
      .replace(/<[^>]+>/g, ' ');
  assert.match(session({ kind: 'D', n: 3, bestWin: 0 }), /Серия: ничьих 3 подряд/);
  assert.match(session({ kind: 'N', n: 3, bestWin: 0 }), /Серия: без побед 3 боя подряд/);
  assert.match(session({ kind: 'L', n: 3, bestWin: 0 }), /Серия: поражений 3 подряд/);
});
