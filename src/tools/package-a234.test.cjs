// Пакет A 2.3.4 (QC 24 Dec): склонения знаменателя (01:54),
// округление достижений до порога (02:49), объявление границы
// масштаба при удержании (03:24), подсказки горячих клавиш без
// петли и без занятого примера (04:09). Исполнение настоящих
// форматтеров из обоих деревьев, не копии формул.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { validateAccelerator } = require('../hotkeys.js');

const exe = path.join(__dirname, '..');
const web = path.join(__dirname, '..', '..', '..', 'blitz-stats-web');
const read = (p) => fs.readFileSync(p, 'utf8');

test('П23DN234 знаменатель склоняется: 1, 2, 11, 21 поименно', () => {
  const src = read(path.join(exe, 'renderer', 'section-p6-ui.js'));
  const m = src.match(/function plural\(ctx, n, one, few, many\) \{[\s\S]*?\n {2}\}/);
  assert.ok(m, 'plural найден в section-p6-ui');
  const plural = vm.runInNewContext(m[0] + '; plural');
  const form = (n) => plural(null, n, 'известному бою', 'известным боям', 'известным боям');
  assert.equal(form(1), 'известному бою');
  assert.equal(form(2), 'известным боям');
  assert.equal(form(11), 'известным боям');
  assert.equal(form(21), 'известному бою');
  // Подпись знаменателя только при положительном знаменателе, все три места.
  for (const guard of ['d.knownBattles > 0', 'cal.winrateKnownBattles > 0']) {
    assert.ok(src.includes(guard), 'сторож положительного знаменателя: ' + guard);
  }
  assert.ok(
    !src.includes("'по ' + fmtCap(ctx, cal.winrateKnownBattles, 1000000) + ' известным"),
    'жёсткой формы «известным боям» без склонения нет',
  );
});

function achievementFormatters(htmlPath) {
  const src = read(htmlPath);
  const line = src.split('\n').find((l) => l.includes('function pctVsTarget230'));
  assert.ok(line, 'pctVsTarget230 в ' + htmlPath);
  const ctx = {
    pct: (v) => v.toFixed(2).replace('.', ',') + '%',
    fmt: (v) => String(Math.round(v)),
    fmtDec230: (v, d) => v.toFixed(d).replace('.', ','),
  };
  vm.createContext(ctx);
  vm.runInContext(line, ctx);
  return { ctx, src };
}

test('П23AC234 достижения не округляются до порога (exe и web)', (t) => {
  for (const [name, p] of [
    ['exe', path.join(exe, 'renderer', 'index.html')],
    ['web', path.join(web, 'index.html')],
  ]) {
    if (!fs.existsSync(p)) {
      t.skip('второе дерево не найдено рядом (blitz-stats-web) — сверка только локально');
      continue;
    }
    const { ctx, src } = achievementFormatters(p);
    assert.notEqual(
      ctx.pctVsTarget230(79.996, 80),
      '80,00%',
      name + ' Снайпер 79,996 не печатает 80,00%',
    );
    assert.notEqual(
      ctx.pctVsTarget230(44.996, 45),
      '45,00%',
      name + ' Несокрушимый 44,996 не печатает 45,00%',
    );
    assert.notEqual(
      ctx.numVsTarget230(1999.6, 2000),
      '2000',
      name + ' Огневая сессия 1999,6 не печатает 2000',
    );
    assert.ok(
      src.includes('fmtDec230(c.destructionRatio, c.destructionRatio < 1.8 ? 3 : 2'),
      name + ' Гроза танков: 1,796 отличается от 1,80 лишним знаком',
    );
    assert.equal((1.796).toFixed(3).replace('.', ','), '1,796');
  }
});

test('П23ZB234 граница масштаба названа в объявлении обоих масштабов', () => {
  const src = read(path.join(exe, 'renderer', 'index.html'));
  assert.ok(
    src.includes(
      "'Масштаб интерфейса ' + Math.round(__uiZoom * 100) + '% — ' + (__uiZoom >= 2 ? 'максимум' : 'минимум')",
    ),
    'интерфейс: граница названа по значению, не по перелёту — удержание и точное попадание колесом тоже',
  );
  assert.ok(
    src.includes("next <= 0.9 || next >= 2 ? (next >= 2 ? ' — максимум' : ' — минимум')"),
    'виджет: граница названа по значению',
  );
});

test('П23HK234 подсказки отказа: без петли, без одного занятого примера', () => {
  const cases = [
    'CommandOrControl+Shift+T', // Shift уже нажат
    'CommandOrControl+Alt+T', // Alt уже нажат (AltGr-ряд)
    'CommandOrControl+T',
    'Command+Shift+T',
  ];
  for (const acc of cases) {
    const r = validateAccelerator(acc, 'win32');
    assert.equal(r.ok, false, acc + ' запрещена');
    assert.ok(!r.message.includes('Добавьте Shift'), acc + ': не советует уже нажатый Shift');
    assert.ok(
      !r.message.includes('например Ctrl+Shift+'),
      acc + ': нет одного примера-дефолта соседнего поля',
    );
    for (const combo of ['Ctrl+Shift+B', 'Ctrl+Shift+V', 'Ctrl+Shift+Q']) {
      assert.ok(r.message.includes(combo), acc + ': называет весь набор, включая ' + combo);
    }
  }
  // Системные сочетания остаются запрещены.
  for (const acc of [
    'CommandOrControl+C',
    'CommandOrControl+Shift+Escape',
    'CommandOrControl+Shift+Delete',
  ]) {
    assert.equal(validateAccelerator(acc, 'win32').ok, false, acc + ' запрещена');
  }
});
