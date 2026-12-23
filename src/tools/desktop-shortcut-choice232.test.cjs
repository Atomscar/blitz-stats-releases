'use strict';
/* Снятая галочка ярлыка рабочего стола (P3 контроля качества
 * 23 Dec 2026 03:05 CET): при ручной переустановке покупатель
 * снимал галочку, но прежний ярлык только текущего пользователя
 * оставался — секция удаляла копию для всех пользователей, а
 * личную удаляла лишь при включённой галочке, когда создана
 * замена. Следующее тихое обновление видело личную копию как
 * прежний ярлык и возвращало копию для всех пользователей:
 * отказ не только не применён, но и обращался вспять, вопреки
 * подписи страницы. Ремонт: личная копия удаляется при
 * включённой галочке (замена создана, дубля нет) или при прежнем
 * ярлыке в снимке (явный отказ применён к обеим копиям);
 * ярлык, появившийся после снимка при прежнем отсутствии,
 * не трогаем. Детектор извлекает условия всех трёх действий
 * секции поименно и считает итог выбора таблицей, а не
 * закрепляет текст условия. Полный проход класса: галочка в
 * установщике одна, в переносной сборке галочек и ярлыков
 * рабочего стола нет, деинсталлятор сносит обе копии.
 * Живой Windows — остаток buyer-audit. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const ROOT = path.join(__dirname, '..', '..');

// Условие LogicLib непосредственно перед действием: строки
// ${If}/${OrIf}/${AndIf} с пропусками комментариев между ними.
function guardBefore(lines, actionIdx, label) {
  const terms = [];
  for (let i = actionIdx - 1; i >= 0 && terms.length < 4; i -= 1) {
    const line = lines[i].trim();
    if (line.startsWith(';') || line === '' || line === 'ClearErrors') continue;
    const m = line.match(/^\$\{(If|OrIf|AndIf)\}\s+(.+)$/);
    if (!m) break;
    terms.unshift({ kind: m[1], expr: m[2].trim() });
    if (m[1] === 'If') break;
  }
  assert.ok(terms.length && terms[0].kind === 'If', label + ': условие действия не найдено');
  return terms;
}

function evalGuard(terms, vars, label) {
  let result = null;
  for (const { kind, expr } of terms) {
    const m = expr.match(/^\$(\w+)\s*(==|!=)\s*(\d+)$/);
    assert.ok(m, label + ': непонятное условие «' + expr + '»');
    const value = vars[m[1]];
    assert.notEqual(value, undefined, label + ': переменная $' + m[1] + ' вне таблицы');
    const term = m[2] === '==' ? value === Number(m[3]) : value !== Number(m[3]);
    if (result === null) result = term;
    else if (kind === 'OrIf') result = result || term;
    else result = result && term;
  }
  return result;
}

function findAction(lines, from, needle, label) {
  for (let i = from; i < lines.length; i += 1) {
    if (lines[i].includes(needle)) return i;
  }
  assert.fail(label + ': действие не найдено: ' + needle);
  return -1;
}

// Итог секции для одного выбора покупателя: снимок прежнего
// ярлыка, галочка и наличие обеих копий до секции.
function outcome(installer, label, vars, before) {
  const lines = installer.split(/\r?\n/);
  const anchor = lines.findIndex((l) => l.includes('П26EF-UJ06: all-users ярлык'));
  assert.ok(anchor > 0, label + ': секция ярлыков не найдена');
  const allDelete = findAction(lines, anchor, 'Delete "$DESKTOP\\' + '$' + '{APPNAME}.lnk"', label);
  const create = findAction(
    lines,
    allDelete,
    'CreateShortcut "$DESKTOP\\' + '$' + '{APPNAME}.lnk"',
    label,
  );
  const perAnchor = findAction(lines, create, 'SetShellVarContext current', label);
  const perDelete = findAction(
    lines,
    perAnchor,
    'Delete "$DESKTOP\\' + '$' + '{APPNAME}.lnk"',
    label,
  );
  let all = before.all;
  let per = before.per;
  if (evalGuard(guardBefore(lines, allDelete, label), vars, label)) all = 0;
  if (evalGuard(guardBefore(lines, create, label), vars, label)) all = 1;
  if (evalGuard(guardBefore(lines, perDelete, label), vars, label)) per = 0;
  return { all, per };
}

function checkTree(root, label) {
  const installer = fs.readFileSync(path.join(root, 'installer.nsi'), 'utf8');
  const portable = fs.readFileSync(path.join(root, 'portable.nsi'), 'utf8');
  // Полный проход класса: явный выбор в установщике один.
  assert.equal(
    (installer.match(/NSD_CreateCheckbox/g) || []).length,
    1,
    label + ': галочек установщика не одна — новый явный выбор не сверен с обеими копиями',
  );
  assert.equal(
    (portable.match(/NSD_CreateCheckbox/g) || []).length,
    0,
    label + ': в переносной сборке появилась галочка без сверки с копиями ярлыка',
  );
  const cases = [
    // Снятая галочка, прежний ярлык только текущего пользователя:
    // ярлыка нет ни на одном рабочем столе.
    [
      {
        DesktopShortcut: 0,
        PrevDesktopShortcutAll: 0,
        PrevDesktopShortcutUser: 1,
        ForeignDesktopAll: 0,
      },
      { all: 0, per: 1 },
      { all: 0, per: 0 },
      'снятая галочка оставила личную копию ярлыка',
    ],
    // Снятая галочка, прежние обе копии: обе уходят.
    [
      {
        DesktopShortcut: 0,
        PrevDesktopShortcutAll: 1,
        PrevDesktopShortcutUser: 1,
        ForeignDesktopAll: 0,
      },
      { all: 1, per: 1 },
      { all: 0, per: 0 },
      'снятая галочка оставила копию ярлыка',
    ],
    // Включённая галочка, прежняя личная копия: одна копия для
    // всех пользователей, дубля нет.
    [
      {
        DesktopShortcut: 1,
        PrevDesktopShortcutAll: 0,
        PrevDesktopShortcutUser: 1,
        ForeignDesktopAll: 0,
      },
      { all: 0, per: 1 },
      { all: 1, per: 0 },
      'включённая галочка не дала одну копию для всех пользователей',
    ],
    // Свежая установка, галочка включена: копия создана.
    [
      {
        DesktopShortcut: 1,
        PrevDesktopShortcutAll: 0,
        PrevDesktopShortcutUser: 0,
        ForeignDesktopAll: 0,
      },
      { all: 0, per: 0 },
      { all: 1, per: 0 },
      'свежая установка не создала ярлык',
    ],
    // Прежнего ярлыка не было, личная копия появилась после
    // снимка: чужой ярлык не трогаем.
    [
      {
        DesktopShortcut: 0,
        PrevDesktopShortcutAll: 0,
        PrevDesktopShortcutUser: 0,
        ForeignDesktopAll: 0,
      },
      { all: 0, per: 1 },
      { all: 0, per: 1 },
      'ярлык после снимка при прежнем отсутствии снесён без выбора покупателя',
    ],
    // Тихое обновление без прежнего ярлыка: ярлык не возвращается.
    [
      {
        DesktopShortcut: 0,
        PrevDesktopShortcutAll: 0,
        PrevDesktopShortcutUser: 0,
        ForeignDesktopAll: 0,
      },
      { all: 0, per: 0 },
      { all: 0, per: 0 },
      'тихое обновление вернуло ярлык при прежнем отсутствии',
    ],
  ];
  for (const [vars, before, want, why] of cases) {
    assert.deepEqual(outcome(installer, label, vars, before), want, label + ': ' + why);
  }
}

test('ярлык рабочего стола: выбор покупателя применён к обеим копиям, оба дерева', () => {
  checkTree(ROOT, 'дерево');
  const desktop = path.join(ROOT, '..', '..', 'blitz-stats-exe-v2');
  if (fs.existsSync(path.join(desktop, 'installer.nsi'))) checkTree(desktop, 'desktop');
});

test('seeded: прежнее условие личной копии и безусловное удаление краснеют поименно', () => {
  const text = fs.readFileSync(path.join(ROOT, 'installer.nsi'), 'utf8');
  const seeded = text.replace(
    /\$\{If\} \$PrevDesktopShortcutUser == 1\s*\n(\s*Delete "\$DESKTOP)/,
    '$' + '{If} $DesktopShortcut == 1\n$1',
  );
  assert.notEqual(seeded, text, 'seeded-мутация прежнего условия не применилась');
  assert.throws(
    () => checkTreeText(seeded),
    /снятая галочка оставила личную копию/,
    'seeded прежнее условие не покраснело поименно',
  );
  const added = text.replace(
    'nsDialogs::Create 1018',
    '$' + '{NSD_CreateCheckbox} 0 60u 100% 14u "Ещё выбор"\n  nsDialogs::Create 1018',
  );
  assert.notEqual(added, text, 'seeded-мутация новой галочки не применилась');
  assert.throws(
    () => checkTreeText(added),
    /галочек установщика не одна/,
    'seeded новая галочка не покраснела поименно',
  );
});

// Та же проверка по тексту установщика для seeded-проб.
function checkTreeText(installer) {
  const tmp = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'bs-shortcut-'));
  try {
    fs.writeFileSync(path.join(tmp, 'installer.nsi'), installer);
    fs.copyFileSync(path.join(ROOT, 'portable.nsi'), path.join(tmp, 'portable.nsi'));
    checkTree(tmp, 'seeded');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}
