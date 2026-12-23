// Детектор QC 22 Dec 2026 22:53 CET, 23 Dec 2026 01:04 и 01:51 CET:
// документ обещал красный детектор на непомеченную близкую пару, но
// названия строк не читал. Теперь детектор читает названия обоих
// разделов из docs/registry-338-titles-232.md, механически находит
// близкие пары и требует поименной классификации каждой в документе
// пересечений: одна работа либо разные работы с причиной. Итог работ
// пересчитывается объединением строк одной работы, а не заявляется.
// Запуск: node --test tools/registry-overlaps232.test.cjs
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const DOC = path.join(__dirname, '..', 'docs', 'registry-338-overlaps-232.md');
const TITLES = path.join(__dirname, '..', 'docs', 'registry-338-titles-232.md');
const AGENTS = path.join(__dirname, '..', '..', 'AGENTS.md');
const readDoc = () => fs.readFileSync(DOC, 'utf8');
const readTitles = () => fs.readFileSync(TITLES, 'utf8');

function checkLink(agents) {
  assert.ok(
    agents.includes('docs/registry-338-overlaps-232.md'),
    'ссылка на документ пересечений из AGENTS.md потеряна',
  );
  assert.ok(
    agents.includes('tools/registry-overlaps232.test.cjs'),
    'ссылка на детектор пересечений из AGENTS.md потеряна',
  );
}

const STOP = new Set(
  'и в на по с к из для до от при без или а не что как это все всех свой своя свои собственный собственная'.split(
    ' ',
  ),
);

function tokens(title) {
  const words = title
    .toLowerCase()
    .replaceAll('ё', 'е')
    .match(/[a-zа-я0-9]+/g);
  return new Set((words || []).filter((w) => w.length > 2 && !STOP.has(w)));
}

function parseTitles(text) {
  const systemic = [];
  const list = [];
  for (const line of text.split('\n')) {
    const cells = line.split('|').map((c) => c.trim());
    if (cells[0] === 'SYS') {
      systemic.push({ section: cells[1], title: cells[2], status: cells[3] });
    } else if (cells[0] === 'REQ') {
      list.push({ item: Number(cells[1]), title: cells[2], status: cells[3] });
    }
  }
  assert.equal(systemic.length, 152, 'системных названий не 152 поименно');
  assert.equal(list.length, 186, 'названий списка не 186 поименно');
  assert.deepEqual(
    list.map((r) => r.item),
    Array.from({ length: 186 }, (_, i) => i + 1),
    'номера списка не 1-186 каждый ровно один раз',
  );
  return { systemic, list };
}

// Близкая пара поименно: не менее двух общих значимых слов и общие
// слова составляют не менее 50% меньшего названия.
function closePairs(systemic, list) {
  const pairs = [];
  for (const sys of systemic) {
    const a = tokens(sys.title);
    for (const req of list) {
      const b = tokens(req.title);
      const common = [...a].filter((w) => b.has(w));
      const score = common.length / Math.max(1, Math.min(a.size, b.size));
      if (common.length >= 2 && score >= 0.5) {
        pairs.push({ sys: sys.title, item: req.item });
      }
    }
  }
  return pairs;
}

function parseClassifications(doc) {
  const rows = [];
  for (const line of doc.split('\n')) {
    const cells = line
      .trim()
      .replace(/^\||\|$/g, '')
      .split('|')
      .map((c) => c.trim());
    if (cells.length === 4 && /^п\. \d+$/.test(cells[1])) {
      rows.push({
        sys: cells[0],
        item: Number(cells[1].slice(3)),
        kind: cells[2],
        reason: cells[3],
      });
    }
  }
  return rows;
}

const key = (p) => `${p.sys} <> п. ${p.item}`;

function workCounts(systemic, list, same) {
  const parent = new Map();
  const find = (x) => {
    if (!parent.has(x)) parent.set(x, x);
    if (parent.get(x) !== x) parent.set(x, find(parent.get(x)));
    return parent.get(x);
  };
  const union = (a, b) => parent.set(find(a), find(b));
  for (const r of systemic) find(`SYS:${r.title}`);
  for (const r of list) find(`REQ:${r.item}`);
  for (const p of same) union(`SYS:${p.sys}`, `REQ:${p.item}`);
  union('REQ:36', 'REQ:48');
  const groups = new Map();
  const add = (id, status) => {
    const root = find(id);
    if (!groups.has(root)) groups.set(root, []);
    groups.get(root).push(status);
  };
  for (const r of systemic) add(`SYS:${r.title}`, r.status);
  for (const r of list) add(`REQ:${r.item}`, r.status);
  const counts = { полностью: 0, частично: 0, неприменимо: 0 };
  for (const statuses of groups.values()) {
    // Работа не полнее самой слабой своей строки; частично сильнее
    // неприменимо: часть работы применима и не доделана.
    const status = statuses.includes('частично')
      ? 'частично'
      : statuses.includes('полностью')
        ? 'полностью'
        : 'неприменимо';
    counts[status] += 1;
  }
  return counts;
}

function checkDoc(doc, titlesText) {
  const { systemic, list } = parseTitles(titlesText);
  const close = closePairs(systemic, list);
  const classified = parseClassifications(doc);
  const closeKeys = new Set(close.map(key));
  const classifiedKeys = new Set(classified.map(key));
  for (const p of close) {
    assert.ok(classifiedKeys.has(key(p)), `непомеченная близкая пара между разделами: ${key(p)}`);
  }
  for (const p of classified) {
    assert.ok(closeKeys.has(key(p)), `классификация без близкой пары в названиях: ${key(p)}`);
    assert.ok(
      p.kind === 'одна работа' || p.kind === 'разные работы',
      `пара не классифицирована поименно: ${key(p)}`,
    );
    assert.ok(p.reason.length >= 20, `причина не поименная для пары: ${key(p)}`);
  }
  assert.equal(
    classified.length,
    classifiedKeys.size,
    'классификация пары продублирована поименно',
  );
  const same = classified.filter((p) => p.kind === 'одна работа');
  const counts = workCounts(systemic, list, same);
  const total = counts.полностью + counts.частично + counts.неприменимо;
  assert.ok(
    doc.includes('| Строки реестра | 52 | 239 | 0 | 47 | 338 |'),
    'строк реестра не 338 поименно',
  );
  assert.ok(
    doc.includes(
      `| Работы, не более | ${counts.полностью} | ${counts.частично} | 0 | ${counts.неприменимо} | ${total} |`,
    ),
    `работ не более ${total} поименно по пересчёту объединений: ` +
      `${counts.полностью}/${counts.частично}/${counts.неприменимо}`,
  );
  assert.ok(
    !doc.includes('Дельта/rollout/kill-switch в коде есть; авто-откат и докачку доказать'),
    'шаблонное доказательство системных строк вернулось',
  );
  return { close, classified, counts, total };
}

test('пересечения реестра 338: названия прочитаны, пары классифицированы', () => {
  const result = checkDoc(readDoc(), readTitles());
  assert.ok(result.close.length > 3, 'детектор не сканирует названия разделов');
  checkLink(fs.readFileSync(AGENTS, 'utf8'));
});

test('seeded: новая непомеченная пара и двойной счёт краснеют поименно', () => {
  const doc = readDoc();
  const titles = readTitles();
  // Новая близкая пара в названиях без классификации — красный.
  assert.throws(
    () =>
      checkDoc(
        doc,
        titles.replace(/^REQ\|24\|.*$/m, 'REQ|24|Сравнение двух игроков по всем разрезам|частично'),
      ),
    /непомеченная близкая пара между разделами: Сравнение двух игроков <> п\. 24/,
  );
  // Снятая классификация существующей пары — красный поименно.
  assert.throws(
    () =>
      checkDoc(doc.replace('| Сравнение двух игроков | п. 26 |', '| Сравнение | п. 26 |'), titles),
    /непомеченная близкая пара между разделами: Сравнение двух игроков <> п\. 26/,
  );
  // Снятая классификация пары на доле 50% (ниже прежнего порога
  // 60%) — красный поименно: семантическая пара классифицируется.
  assert.throws(
    () =>
      checkDoc(
        doc.replace(
          '| Визуальная регрессия, золотые скриншоты | п. 59 |',
          '| Визуальная регрессия | п. 59 |',
        ),
        titles,
      ),
    /непомеченная близкая пара между разделами: Визуальная регрессия, золотые скриншоты <> п\. 59/,
  );
  // Заявленный итог работ выше пересчёта объединений — красный.
  const { total } = checkDoc(doc, titles);
  assert.throws(
    () => checkDoc(doc.replace(`| ${total} |`, '| 338 |'), titles),
    new RegExp(`работ не более ${total}`),
  );
  const agents = fs.readFileSync(AGENTS, 'utf8');
  assert.throws(
    () => checkLink(agents.replace('docs/registry-338-overlaps-232.md', 'docs/___')),
    /ссылка на документ пересечений из AGENTS\.md потеряна/,
  );
  assert.throws(
    () => checkLink(agents.replace('tools/registry-overlaps232.test.cjs', 'tools/___')),
    /ссылка на детектор пересечений из AGENTS\.md потеряна/,
  );
});
