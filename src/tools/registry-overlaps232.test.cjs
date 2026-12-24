// Детектор QC 22 Dec 2026 22:53 CET, 23 Dec 2026 01:04 и 01:51 CET:
// документ обещал красный детектор на непомеченную близкую пару, но
// названия строк не читал. Теперь детектор читает названия обоих
// разделов из docs/registry-338-titles-232.md, механически находит
// близкие пары и требует поименной классификации каждой в документе
// пересечений: одна работа либо разные работы с причиной. Итог работ
// пересчитывается объединением строк одной работы, а не заявляется.
// 23 Dec 2026 06:35 CET: близкие пары внутри одного раздела не
// сканировались, пункты 107 и 179 считались двумя работами.
// Теперь проход внутри разделов тем же критерием, каждая пара
// классифицирована поименно, счёт работ пересчитан объединением.
// 23 Dec 2026 02:44 CET: таблица строк тоже пересчитывается из
// статусов файла названий, а число работ в служебном файле сверяется
// с пересчётом; жёсткая строка чисел и непроверяемое число в
// служебном файле давали зелёный детектор при ложном учёте.
// 23 Dec 2026 07:17 CET: числа служебного файла сверялись подстрокой
// без границ — 3380, 3060 и устаревшее число рядом проходили;
// теперь целый токен, противоречащее число и заголовок названий
// с обоими проходами краснеют поименно.
// 23 Dec 2026 08:14 CET: числа реестра в заголовках и прозе обоих
// документов и в служебном файле вне форм «строк N» и «работ не
// более N» не сверялись, формат строк названий был нестрогий —
// лишняя ячейка, пустой раздел и ведущий ноль номера проходили;
// теперь каждое названное число реестра сверяется поименно, а
// строка названий обязана быть ровно из четырёх ячеек с непустыми
// разделом и названием и каноническим номером пункта.
// 23 Dec 2026 11:17 CET: раскрытие обрезанных названий называло
// только запятую, а незакрытые скобки и обрыв без запятой вне его
// оставались; детектор обрезанность не предупреждал. Теперь все
// механические признаки обрыва раскрыты поименно в заголовке файла
// названий и в честной границе документа пересечений, инвентарь
// сверяется поименно, новое обрезанное название краснеет поименно,
// а слепота критерия близости к отрезанным хвостам названа прямо.
// 24 Dec 2026 05:29 CET (пакет P): полоса 40–49% под порогом
// близости — 39 пар, классифицирована была одна (п. 36 и 48),
// остальные 38 детектор не требовал и честная граница размер полосы
// не называла. Теперь полоса тем же проходом между и внутри
// разделов: каждая пара полосы классифицирована поименно, размер
// полосы раскрыт в честной границе и сверяется пересчётом, новая
// пара на 43% без классификации краснеет поименно.
// 24 Dec 2026 06:14 CET (пакет W): последняя строка честной
// границы противоречила ремонту полосы — утверждала, что из 39 пар
// классифицирована одна, а остальные 38 детектор не требует, хотя
// абзацем выше все 39 классифицированы поименно. Детектор проверял
// наличие новой фразы, а не отсутствие устаревшей. Теперь устаревшее
// предложение удалено из обоих деревьев, а детектор проверяет
// отсутствие поименных устаревших фраз честной границы в документе
// пересечений и в заголовке файла названий; возвращённая фраза
// краснеет поименно, включая вариант с другим числом.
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

// Каждое названное число реестра целым токеном с границами, а не
// подстрокой (QC 07:17 и 08:14 CET): заголовки «Реестр N», проза
// «параметры N», «список N», «итого N строк», «реестра N» служебного
// файла и число в имени файла registry-N- обязаны равняться
// пересчёту поименно; противоречащее число рядом краснеет, даже
// если верное число в том же файле тоже есть.
const NUM = '([0-9]+(?:[.,][0-9]+)?[A-Za-zА-Яа-яЁё]*)';
function checkNamedNumbers(text, source, forms) {
  for (const [label, pattern, expected, required] of forms) {
    const found = [...text.matchAll(new RegExp(pattern, 'g'))].map((m) => m[1]);
    assert.ok(
      (!required || found.length > 0) && found.every((n) => n === String(expected)),
      `число «${label}» в ${source} не ${expected} поименно по пересчёту: найдено ${found.join(', ') || 'ничего'}`,
    );
  }
}

function checkLink(agents, rowTotal, workTotal) {
  if (rowTotal !== undefined) {
    checkNamedNumbers(agents, 'AGENTS.md', [
      ['реестра N', `реестра ${NUM}`, rowTotal, true],
      ['registry-N-', `registry-${NUM}-`, rowTotal, true],
      ['строк N', `строк ${NUM}`, rowTotal, true],
      ['работ не более N', `работ не более ${NUM}`, workTotal, true],
    ]);
  }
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

// П23MO234 (QC 23:59): русская форма слова приводится к основе грубым
// срезом окончаний, короткие значимые токены не теряются молча.
function stem234(w) {
  if (!/^[а-я]+$/.test(w) || w.length < 5) return w;
  const endings = [
    'иями',
    'ями',
    'ами',
    'ого',
    'его',
    'ому',
    'ему',
    'ыми',
    'ими',
    'ов',
    'ев',
    'ам',
    'ям',
    'ах',
    'ях',
    'ом',
    'ем',
    'ой',
    'ей',
    'аю',
    'яю',
    'ую',
    'юю',
    'ая',
    'яя',
    'ое',
    'ее',
    'ые',
    'ие',
    'ый',
    'ий',
    'а',
    'я',
    'у',
    'ю',
    'е',
    'и',
    'о',
    'ы',
    'й',
    'ь',
  ];
  for (const e of endings) {
    if (w.endsWith(e) && w.length - e.length >= 3) return w.slice(0, -e.length);
  }
  return w;
}
function tokens(title) {
  const words = title
    .toLowerCase()
    .replaceAll('ё', 'е')
    .match(/[a-zа-я0-9]+/g);
  return new Set(
    (words || [])
      .filter((w) => (w.length > 2 || w === 'xi' || w === 'пк') && !STOP.has(w))
      .map(stem234),
  );
}

function parseTitles(text) {
  const systemic = [];
  const list = [];
  for (const line of text.split('\n')) {
    if (!line.startsWith('SYS|') && !line.startsWith('REQ|')) continue;
    // Формат строки строгий поименно (QC 08:14 CET): ровно четыре
    // ячейки, непустые раздел и название, номер пункта канонической
    // записью без ведущего нуля; лишняя ячейка не отбрасывается молча.
    const cells = line.split('|').map((c) => c.trim());
    assert.equal(cells.length, 4, `строка названий не из четырёх ячеек поименно: ${line}`);
    assert.ok(cells[2].length > 0, `пустое название строки поименно: ${line}`);
    assert.ok(cells[3].length > 0, `пустой статус строки поименно: ${line}`);
    if (cells[0] === 'SYS') {
      assert.ok(cells[1].length > 0, `пустой раздел системной строки поименно: ${line}`);
      systemic.push({ section: cells[1], title: cells[2], status: cells[3] });
    } else {
      assert.ok(
        /^(0|[1-9][0-9]*)$/.test(cells[1]),
        `номер пункта не канонической записью поименно: ${line}`,
      );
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

// Обрезанные названия поименно (QC 11:17 CET): названия сохранены
// дословно, хвосты не додумываются. Инвентарь механических признаков
// обрыва раскрыт в заголовке файла названий и сверяется здесь
// поименно: новое обрезанное название вне раскрытия и раскрытое
// название без признака краснеют поименно. Косая черта в конце пути
// вида «/tanks/» признаком обрыва не считается.
const TRUNCATED_TITLES = {
  'запятая или точка с запятой': [
    2, 37, 39, 40, 44, 45, 47, 55, 58, 62, 69, 70, 71, 83, 88, 91, 94, 99, 110, 114, 118, 122, 123,
    124, 126, 137, 138, 139, 144, 159, 161, 167, 168, 169, 171, 180, 181, 183, 184, 186,
  ],
  'незакрытая круглая скобка': [44, 45, 52, 63, 65, 69, 73, 75, 110, 112, 114, 158],
  'незакрытая квадратная скобка': [149, 151, 155, 156],
  'знак продолжения или косая черта': [48, 63, 75, 89, 129, 130, 151, 155, 157, 176],
  // Обрыв на служебном слове (П23TN234, QC 03:59 CET 24 Dec 2026):
  // союз, предлог или частица в конце — тоже механический признак;
  // QC назвал 20, полный проход нашёл ещё 108 («как»), 145 («не»)
  // и 165 («если») — итого 23, обрезанных названий 80, не 77.
  'служебное слово в конце': [
    42, 46, 54, 66, 74, 80, 90, 97, 100, 104, 105, 108, 125, 140, 141, 142, 145, 146, 147, 152, 165,
    170, 185,
  ],
};

function truncationSigns(title) {
  const signs = [];
  const count = (char) => title.split(char).length - 1;
  if (title.endsWith(',') || title.endsWith(';')) signs.push('запятая или точка с запятой');
  if (count('(') > count(')')) signs.push('незакрытая круглая скобка');
  if (count('[') > count(']')) signs.push('незакрытая квадратная скобка');
  const lastWord = title.split(/\s+/).at(-1) || '';
  if (
    title.endsWith('+') ||
    title.endsWith('→') ||
    title.endsWith('—') ||
    (title.endsWith('/') && !lastWord.startsWith('/'))
  ) {
    signs.push('знак продолжения или косая черта');
  }
  const FUNCTION_WORDS234 = new Set([
    'и',
    'или',
    'а',
    'но',
    'что',
    'как',
    'чтобы',
    'если',
    'либо',
    'да',
    'на',
    'в',
    'во',
    'для',
    'до',
    'по',
    'через',
    'с',
    'со',
    'за',
    'к',
    'ко',
    'от',
    'из',
    'у',
    'о',
    'об',
    'при',
    'без',
    'под',
    'над',
    'между',
    'после',
    'перед',
    'про',
    'не',
    'ни',
    'же',
    'бы',
    'ли',
  ]);
  if (FUNCTION_WORDS234.has(lastWord.toLowerCase())) signs.push('служебное слово в конце');
  return signs;
}

const normalizeSpace = (text) => text.replace(/\s+/g, ' ');
const namedItems = (items) =>
  items.length > 1 ? `${items.slice(0, -1).join(', ')} и ${items.at(-1)}` : `${items[0]}`;

function checkTruncatedTitles(systemic, list, titlesHeader, doc) {
  const actual = {};
  for (const sign of Object.keys(TRUNCATED_TITLES)) actual[sign] = [];
  const rows = [
    ...systemic.map((r) => ({ id: `SYS:${r.title}`, title: r.title })),
    ...list.map((r) => ({ id: `REQ:${r.item}`, item: r.item, title: r.title })),
  ];
  for (const row of rows) {
    for (const sign of truncationSigns(row.title)) actual[sign].push(row.id);
  }
  for (const [sign, items] of Object.entries(TRUNCATED_TITLES)) {
    const expected = items.map((item) => `REQ:${item}`);
    const extra = actual[sign].filter((id) => !expected.includes(id));
    const missing = expected.filter((id) => !actual[sign].includes(id));
    assert.ok(
      extra.length === 0 && missing.length === 0,
      `обрезанное название вне раскрытия поименно (${sign}): ` +
        `вне раскрытия ${extra.join(', ') || 'нет'}; ` +
        `раскрыто без признака ${missing.join(', ') || 'нет'}`,
    );
  }
  const truncatedItems = new Set(Object.values(TRUNCATED_TITLES).flat());
  const round = TRUNCATED_TITLES['незакрытая круглая скобка'];
  const roundNoComma = round.filter((item) => {
    const title = list.find((r) => r.item === item).title;
    return !title.endsWith(',') && !title.endsWith(';');
  });
  const header = normalizeSpace(titlesHeader);
  const disclosure = [
    `${truncatedItems.size} названий пунктов`,
    `${TRUNCATED_TITLES['запятая или точка с запятой'].length} оканчиваются запятой или точкой с запятой`,
    `${round.length} имеют незакрытую круглую скобку (пункты ${namedItems(round)})`,
    `${roundNoComma.length} обрываются без запятой посреди фразы (пункты ${namedItems(roundNoComma)})`,
    `${TRUNCATED_TITLES['незакрытая квадратная скобка'].length} имеют незакрытую квадратную скобку ` +
      `(пункты ${namedItems(TRUNCATED_TITLES['незакрытая квадратная скобка'])})`,
    `${TRUNCATED_TITLES['служебное слово в конце'].length} обрываются на служебном слове ` +
      `(пункты ${namedItems(TRUNCATED_TITLES['служебное слово в конце'])})`,
    'Слова из отрезанных хвостов в критерий близости не попадают',
    'пара, близкая только по хвосту, детектором не будет поймана',
  ];
  for (const phrase of disclosure) {
    assert.ok(
      header.includes(phrase),
      `раскрытие обрезанных названий в заголовке файла названий неполно поименно: нет «${phrase}»`,
    );
  }
  const boundary = normalizeSpace(doc);
  const boundaryPhrases = [
    `${truncatedItems.size} названий пунктов с механическими признаками обрыва`,
    `${TRUNCATED_TITLES['запятая или точка с запятой'].length} с запятой или точкой с запятой в конце`,
    `${round.length} с незакрытой круглой скобкой, из них ${roundNoComma.length} без запятой посреди фразы`,
    `${TRUNCATED_TITLES['служебное слово в конце'].length} обрываются на служебном слове в конце`,
    'слова из отрезанных хвостов в критерий близости не попадают',
    'пара, близкая только по хвосту, детектором не будет поймана',
  ];
  for (const phrase of boundaryPhrases) {
    assert.ok(
      boundary.includes(phrase),
      `честная граница документа пересечений не называет обрезанные названия поименно: нет «${phrase}»`,
    );
  }
}

// Близкая пара поименно: не менее двух общих значимых слов и общие
// слова составляют не менее 50% меньшего названия. Полоса под
// порогом (пакет P, QC 05:29 CET): те же не менее двух общих слов
// и доля от 40% до 50% меньшего названия, не включая 50%.
function closePairs(systemic, list, minScore = 0.5, maxScore = Infinity) {
  const pairs = [];
  for (const sys of systemic) {
    const a = tokens(sys.title);
    for (const req of list) {
      const b = tokens(req.title);
      const common = [...a].filter((w) => b.has(w));
      const score = common.length / Math.max(1, Math.min(a.size, b.size));
      if (common.length >= 2 && score >= minScore && score < maxScore) {
        pairs.push({ sys: sys.title, item: req.item });
      }
    }
  }
  return pairs;
}

// Близкие пары внутри одного раздела тем же критерием поименно:
// системные строки между собой и пункты списка между собой.
function intraClosePairs(systemic, list, minScore = 0.5, maxScore = Infinity) {
  const pairs = [];
  const scan = (rows, idOf) => {
    for (let i = 0; i < rows.length; i += 1) {
      const a = tokens(rows[i].title);
      for (let j = i + 1; j < rows.length; j += 1) {
        const b = tokens(rows[j].title);
        const common = [...a].filter((w) => b.has(w));
        const score = common.length / Math.max(1, Math.min(a.size, b.size));
        if (common.length >= 2 && score >= minScore && score < maxScore) {
          pairs.push({ left: idOf(rows[i]), right: idOf(rows[j]) });
        }
      }
    }
  };
  scan(systemic, (r) => `SYS:${r.title}`);
  scan(list, (r) => `REQ:${r.item}`);
  return pairs;
}

// Внутренний дубль вне механического критерия поименно: доля общих
// слов пунктов 36 и 48 ниже порога, но работа одна; классификация
// в документе обязательна, без неё объединение не применяется.
const INTRA_DECLARED = new Set(['REQ:36 <> REQ:48']);

function parseIntraClassifications(doc) {
  const rows = [];
  for (const line of doc.split('\n')) {
    const cells = line
      .trim()
      .replace(/^\||\|$/g, '')
      .split('|')
      .map((c) => c.trim());
    if (
      cells.length === 4 &&
      /^(SYS:|REQ:\d+$)/.test(cells[0]) &&
      /^(SYS:|REQ:\d+$)/.test(cells[1])
    ) {
      rows.push({ left: cells[0], right: cells[1], kind: cells[2], reason: cells[3] });
    }
  }
  return rows;
}

const intraKey = (p) => `${p.left} <> ${p.right}`;

// П23BD234 (QC 05:29): полоса 40–49% под порогом близости раскрыта
// в честной границе числом пар, детектор сверяет размер полосы
// поименно; новая пара полосы без обновления границы краснеет.
function bandPairs(systemic, list) {
  const rows = [
    ...systemic.map((r) => ({ id: `SYS:${r.title}`, title: r.title })),
    ...list.map((r) => ({ id: `REQ:${r.item}`, title: r.title })),
  ];
  let n = 0;
  for (let i = 0; i < rows.length; i += 1) {
    const a = tokens(rows[i].title);
    for (let j = i + 1; j < rows.length; j += 1) {
      const b = tokens(rows[j].title);
      const common = [...a].filter((w) => b.has(w));
      const score = common.length / Math.max(1, Math.min(a.size, b.size));
      if (common.length >= 2 && score >= 0.4 && score < 0.5) n += 1;
    }
  }
  return n;
}

// П23FM234 остаток 23:14: форма таблиц классификаций строгая —
// лишняя ячейка или неканоническая запись пункта краснеет поименно,
// а не пропускается молча мимо разбора.
function checkClassificationForm(doc) {
  for (const line of doc.split('\n')) {
    const t = line.trim();
    if (!t.startsWith('|')) continue;
    const cells = t
      .replace(/^\||\|$/g, '')
      .split('|')
      .map((c) => c.trim());
    const inter = cells.length >= 2 && /^п\.\s*\d+$/.test(cells[1]);
    const intra =
      cells.length >= 2 && /^(SYS:|REQ:)/.test(cells[0]) && /^(SYS:|REQ:)/.test(cells[1]);
    if (!inter && !intra) continue;
    assert.equal(
      cells.length,
      4,
      'форма таблицы классификаций: строка не из четырёх ячеек поименно: ' + t.slice(0, 80),
    );
    if (inter) {
      assert.ok(
        /^п\. \d+$/.test(cells[1]),
        'форма таблицы классификаций: неканоническая запись пункта поименно: ' + cells[1],
      );
    }
  }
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

function workCounts(systemic, list, same, intraSame) {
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
  for (const p of intraSame) union(p.left, p.right);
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

// П23RG234 остаток (QC 20:14): заявления о статусах в причинах
// классификаций сверяются со статусами файла названий поименно,
// включая статус работы по правилу «не полнее самой слабой строки».
// П23TC234 (QC 21:44): транзитивная согласованность — пара «разные
// работы» не лежит внутри объединения «одна работа» через третью строку.
function checkTransitive(classified, intraClassified) {
  const parent = new Map();
  const find = (x) => {
    if (!parent.has(x)) parent.set(x, x);
    if (parent.get(x) !== x) parent.set(x, find(parent.get(x)));
    return parent.get(x);
  };
  const union = (a, b) => parent.set(find(a), find(b));
  for (const p of classified) if (p.kind === 'одна работа') union(`SYS:${p.sys}`, `REQ:${p.item}`);
  for (const p of intraClassified) if (p.kind === 'одна работа') union(p.left, p.right);
  for (const p of classified) {
    if (p.kind !== 'разные работы') continue;
    assert.ok(
      find(`SYS:${p.sys}`) !== find(`REQ:${p.item}`),
      `транзитивное противоречие поименно: ${key(p)} «разные работы» внутри объединения «одна работа»`,
    );
  }
  for (const p of intraClassified) {
    if (p.kind !== 'разные работы') continue;
    assert.ok(
      find(p.left) !== find(p.right),
      `транзитивное противоречие поименно: ${intraKey(p)} «разные работы» внутри объединения «одна работа»`,
    );
  }
}

function checkStatusClaims(classified, intraClassified, systemic, list) {
  const sysStatus = new Map(systemic.map((r) => [r.title, r.status]));
  const reqStatus = new Map(list.map((r) => [r.item, r.status]));
  const weakest = (a, b) =>
    a === 'частично' || b === 'частично'
      ? 'частично'
      : a === 'полностью' || b === 'полностью'
        ? 'полностью'
        : 'неприменимо';
  const both = /обе строки (полностью|частично|неприменимо)/;
  const pair =
    /системная строка (полностью|частично|неприменимо)(?: до стабильности)?, пункт (полностью|частично|неприменимо)(?: — работа (полностью|частично|неприменимо))?/;
  let claims = 0;
  for (const p of classified) {
    const sys = sysStatus.get(p.sys);
    const req = reqStatus.get(p.item);
    const b = p.reason.match(both);
    if (b) {
      claims += 1;
      assert.ok(
        sys === b[1] && req === b[1],
        `ложное заявление о статусах поименно: ${key(p)} «обе строки ${b[1]}», по файлу названий системная ${sys}, пункт ${req}`,
      );
    }
    const m = p.reason.match(pair);
    if (m) {
      claims += 1;
      assert.ok(
        sys === m[1] && req === m[2] && (!m[3] || weakest(sys, req) === m[3]),
        `ложное заявление о статусах поименно: ${key(p)} «системная строка ${m[1]}, пункт ${m[2]}${m[3] ? ', работа ' + m[3] : ''}», по файлу названий системная ${sys}, пункт ${req}, работа ${weakest(sys, req)}`,
      );
    }
  }
  const statusOf = (id) =>
    id.startsWith('SYS:') ? sysStatus.get(id.slice(4)) : reqStatus.get(Number(id.slice(4)));
  for (const p of intraClassified) {
    const b = p.reason.match(both);
    if (b) {
      claims += 1;
      assert.ok(
        statusOf(p.left) === b[1] && statusOf(p.right) === b[1],
        `ложное заявление о статусах поименно: ${intraKey(p)} «обе строки ${b[1]}», по файлу названий ${statusOf(p.left)} и ${statusOf(p.right)}`,
      );
    }
  }
  return claims;
}

// Пакет W (QC 06:14 CET 24 Dec 2026): отсутствие устаревшей
// противоречащей прозы честной границы поименно, по образцу
// проверки отсутствия шаблонных причин. Число в фразе не зашито:
// вариант с другим числом остатка краснеет так же.
const STALE_BOUNDARY_PHRASES234 = [
  /остальные \d+ детектор классифицировать не требует/,
  /из них классифицирована поименно одна/,
  /классифицирована поименно только одна/,
  /детектор классифицировать не требует/,
];
function checkStaleBoundaryProse(text, source) {
  const normalized = normalizeSpace(text);
  for (const pattern of STALE_BOUNDARY_PHRASES234) {
    const found = normalized.match(pattern);
    assert.ok(
      !found,
      `устаревшая противоречащая проза честной границы вернулась поименно в ${source}: «${found?.[0]}» (пакет W)`,
    );
  }
}

function checkDoc(doc, titlesText) {
  const { systemic, list } = parseTitles(titlesText);
  const titlesHeader = titlesText.split(/^(?:SYS|REQ)\|/m)[0];
  checkStaleBoundaryProse(doc, 'документе пересечений');
  checkStaleBoundaryProse(titlesHeader, 'заголовке файла названий');
  checkTruncatedTitles(systemic, list, titlesHeader, doc);
  const close = closePairs(systemic, list);
  const band = closePairs(systemic, list, 0.4, 0.5);
  checkClassificationForm(doc); // П23FM234 остаток 23:14
  const classified = parseClassifications(doc);
  const closeKeys = new Set(close.map(key));
  const bandKeys = new Set(band.map(key));
  const classifiedKeys = new Set(classified.map(key));
  for (const p of close) {
    assert.ok(classifiedKeys.has(key(p)), `непомеченная близкая пара между разделами: ${key(p)}`);
  }
  for (const p of band) {
    assert.ok(
      classifiedKeys.has(key(p)),
      `непомеченная пара полосы 40–49% между разделами: ${key(p)}`,
    );
  }
  for (const p of classified) {
    assert.ok(
      closeKeys.has(key(p)) || bandKeys.has(key(p)),
      `классификация без близкой пары в названиях: ${key(p)}`,
    );
    assert.ok(
      p.kind === 'одна работа' || p.kind === 'разные работы',
      `пара не классифицирована поименно: ${key(p)}`,
    );
    assert.ok(p.reason.length >= 20, `причина не поименная для пары: ${key(p)}`);
    assert.ok(
      !p.reason.includes('Пара видима после приведения') &&
        !p.reason.includes('классификация поименно —'),
      `шаблонная причина пары без поименного различия: ${key(p)} (П23PR234)`,
    );
  }
  assert.equal(
    classified.length,
    classifiedKeys.size,
    'классификация пары продублирована поименно',
  );
  const intraClose = intraClosePairs(systemic, list);
  const intraBand = intraClosePairs(systemic, list, 0.4, 0.5);
  const intraClassified = parseIntraClassifications(doc);
  const intraCloseKeys = new Set(intraClose.map(intraKey));
  const intraBandKeys = new Set(intraBand.map(intraKey));
  const intraClassifiedKeys = new Set(intraClassified.map(intraKey));
  for (const p of intraClose) {
    assert.ok(
      intraClassifiedKeys.has(intraKey(p)),
      `непомеченная близкая пара внутри раздела: ${intraKey(p)}`,
    );
  }
  for (const p of intraBand) {
    assert.ok(
      intraClassifiedKeys.has(intraKey(p)),
      `непомеченная пара полосы 40–49% внутри раздела: ${intraKey(p)}`,
    );
  }
  for (const declared of INTRA_DECLARED) {
    assert.ok(
      intraClassifiedKeys.has(declared),
      `внутренний дубль вне критерия не классифицирован поименно: ${declared}`,
    );
  }
  for (const p of intraClassified) {
    assert.ok(
      intraCloseKeys.has(intraKey(p)) ||
        intraBandKeys.has(intraKey(p)) ||
        INTRA_DECLARED.has(intraKey(p)),
      `классификация внутри раздела без близкой пары в названиях: ${intraKey(p)}`,
    );
    assert.ok(
      p.kind === 'одна работа' || p.kind === 'разные работы',
      `пара внутри раздела не классифицирована поименно: ${intraKey(p)}`,
    );
    assert.ok(
      p.reason.length >= 20,
      `причина не поименная для пары внутри раздела: ${intraKey(p)}`,
    );
    assert.ok(
      !p.reason.includes('Пара видима после приведения') &&
        !p.reason.includes('классификация поименно:'),
      `шаблонная причина пары внутри раздела: ${intraKey(p)} (П23PR234)`,
    );
  }
  assert.equal(
    intraClassified.length,
    intraClassifiedKeys.size,
    'классификация пары внутри раздела продублирована поименно',
  );
  checkStatusClaims(classified, intraClassified, systemic, list);
  checkTransitive(classified, intraClassified); // П23TC234
  const same = classified.filter((p) => p.kind === 'одна работа');
  const intraSame = intraClassified.filter((p) => p.kind === 'одна работа');
  const counts = workCounts(systemic, list, same, intraSame);
  const total = counts.полностью + counts.частично + counts.неприменимо;
  // Таблица строк пересчитывается из статусов файла названий поименно,
  // а не сверяется с жёсткой строкой чисел (QC 23 Dec 2026 02:44 CET).
  const rowCounts = { полностью: 0, частично: 0, неприменимо: 0 };
  for (const r of [...systemic, ...list]) {
    assert.ok(
      Object.hasOwn(rowCounts, r.status),
      `статус строки вне учёта поименно: ${r.title} — ${r.status}`,
    );
    rowCounts[r.status] += 1;
  }
  const rowTotal = rowCounts.полностью + rowCounts.частично + rowCounts.неприменимо;
  // Итоговые строки ровно по одной и целиком: устаревшая вторая
  // строка рядом с верной — противоречащее число, красный (QC 07:17).
  const rowLines = doc.split('\n').filter((l) => l.startsWith('| Строки реестра |'));
  assert.deepEqual(
    rowLines,
    [
      `| Строки реестра | ${rowCounts.полностью} | ${rowCounts.частично} | 0 | ${rowCounts.неприменимо} | ${rowTotal} |`,
    ],
    `таблица строк реестра ложна поименно по пересчёту статусов: ` +
      `${rowCounts.полностью}/${rowCounts.частично}/${rowCounts.неприменимо} из ${rowTotal}; найдено: ${rowLines.join(' // ') || 'ничего'}`,
  );
  const workLines = doc.split('\n').filter((l) => l.startsWith('| Работы, не более |'));
  assert.deepEqual(
    workLines,
    [
      `| Работы, не более | ${counts.полностью} | ${counts.частично} | 0 | ${counts.неприменимо} | ${total} |`,
    ],
    `работ не более ${total} поименно по пересчёту объединений: ` +
      `${counts.полностью}/${counts.частично}/${counts.неприменимо}; найдено: ${workLines.join(' // ') || 'ничего'}`,
  );
  // Заголовок файла названий называет оба прохода поименно (QC 07:17).
  assert.ok(
    titlesHeader.includes('между разделами') && titlesHeader.includes('внутри разделов'),
    'заголовок файла названий не называет оба прохода: между разделами и внутри разделов',
  );
  // Числа реестра в заголовках и прозе обоих документов поименно
  // (QC 08:14 CET): заголовок файла названий проверяется только в
  // шапке, чтобы названия строк числами прозы не считались.
  checkNamedNumbers(titlesHeader, 'заголовке файла названий', [
    ['Реестр N', `Реестр ${NUM}`, rowTotal, true],
    ['параметры N', `параметры ${NUM}`, systemic.length, true],
    ['список N', `список ${NUM}`, list.length, true],
    ['registry-N-', `registry-${NUM}-`, rowTotal, true],
  ]);
  checkNamedNumbers(doc, 'документе пересечений', [
    ['Реестр N', `Реестр ${NUM}`, rowTotal, true],
    ['параметры N', `параметры ${NUM}`, systemic.length, true],
    ['список N', `список ${NUM}`, list.length, true],
    ['итого N строк', `итого ${NUM} строк`, rowTotal, true],
    ['registry-N-', `registry-${NUM}-`, rowTotal, true],
  ]);
  // Полоса 40–49% раскрыта в честной границе числом пар по
  // пересчёту поименно (пакет P): новая пара полосы без
  // классификации краснеет выше, а устаревшее раскрытое число —
  // здесь, даже если классификация новой пары добавлена.
  const bandTotal = band.length + intraBand.length;
  assert.equal(
    bandTotal,
    bandPairs(systemic, list),
    'размер полосы 40–49% двумя пересчётами разошёлся поименно (П23BD234)',
  );
  assert.ok(
    normalizeSpace(doc).includes(
      `${bandTotal} пар в полосе 40–49% под порогом близости, и все они классифицированы поименно`,
    ),
    `честная граница не раскрывает полосу 40–49% поименно: пар по пересчёту ${bandTotal} ` +
      `(между разделами ${band.length}, внутри разделов ${intraBand.length})`,
  );
  assert.ok(
    !doc.includes('Дельта/rollout/kill-switch в коде есть; авто-откат и докачку доказать'),
    'шаблонное доказательство системных строк вернулось',
  );
  return {
    close,
    band,
    classified,
    intraClose,
    intraBand,
    intraClassified,
    counts,
    total,
    rowCounts,
    rowTotal,
  };
}

test('пересечения реестра 338: названия прочитаны, пары классифицированы', () => {
  const result = checkDoc(readDoc(), readTitles());
  assert.ok(result.close.length > 3, 'детектор не сканирует названия разделов');
  assert.ok(result.intraClose.length > 3, 'детектор не сканирует пары внутри разделов');
  assert.ok(
    result.band.length + result.intraBand.length > 3,
    'детектор не сканирует полосу 40–49% под порогом близости',
  );
  checkLink(fs.readFileSync(AGENTS, 'utf8'), result.rowTotal, result.total);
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
  // Шаблонная причина пары — красный поименно (П23PR234, QC 04:49).
  assert.throws(
    () =>
      checkDoc(
        doc.replace(
          'Одна работа: пункты 32 и 143',
          'Пара видима после приведения форм слова к основе: классификация поименно: одна работа. Одна работа: пункты 32 и 143',
        ),
        titles,
      ),
    /шаблонная причина пары внутри раздела/,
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
  // Смена статуса внутри объединённой работы делает таблицу строк
  // ложной при тех же работах — красный поименно (QC 02:44 CET).
  assert.throws(
    () =>
      checkDoc(
        doc,
        titles.replace('|Сравнение двух игроков|частично', '|Сравнение двух игроков|полностью'),
      ),
    /таблица строк реестра ложна поименно по пересчёту статусов: 53\/238\/47 из 338|ложное заявление о статусах поименно/,
  );
  // Снятая классификация внутрираздельной пары 107/179 — красный.
  assert.throws(
    () => checkDoc(doc.replace('| REQ:107 | REQ:179 |', '| REQ:107 | REQ:178 |'), titles),
    /непомеченная близкая пара внутри раздела: REQ:107 <> REQ:179/,
  );
  // Новая внутрираздельная пара в названиях без классификации.
  assert.throws(
    () =>
      checkDoc(
        doc,
        titles.replace(/^REQ\|24\|.*$/m, 'REQ|24|Слияние источников по полям и записям|частично'),
      ),
    /непомеченная близкая пара внутри раздела: REQ:24 <> REQ:107/,
  );
  // Пара 107/179 как разные работы возвращает двойной счёт — красный
  // поименно на итоге работ выше пересчёта объединений.
  assert.throws(
    () =>
      checkDoc(
        doc.replace('| REQ:107 | REQ:179 | одна работа |', '| REQ:107 | REQ:179 | разные работы |'),
        titles,
      ),
    new RegExp(`работ не более ${total + 1}`),
  );
  // Снятая классификация внутреннего дубля 36/48 — красный поименно:
  // пара лежит в полосе 40–49% (пакет P), поэтому краснеет как пара
  // полосы; объявленный дубль стережёт её и вне полосы.
  assert.throws(
    () => checkDoc(doc.replace('| REQ:36 | REQ:48 |', '| REQ:36 | REQ:47 |'), titles),
    /непомеченная пара полосы 40–49% внутри раздела: REQ:36 <> REQ:48/,
  );
  // Полоса 40–49% (пакет P, QC 05:29 CET): снятая классификация
  // пары полосы между разделами — красный поименно.
  assert.throws(
    () =>
      checkDoc(
        doc.replace(
          '| Прогноз Platt/Brier честная калибровка | п. 46 |',
          '| Прогноз Platt/Brier | п. 46 |',
        ),
        titles,
      ),
    /непомеченная пара полосы 40–49% между разделами: Прогноз Platt\/Brier честная калибровка <> п\. 46/,
  );
  // Снятая классификация пары полосы внутри раздела — красный поименно.
  assert.throws(
    () => checkDoc(doc.replace('| REQ:18 | REQ:126 |', '| REQ:18 | REQ:125 |'), titles),
    /непомеченная пара полосы 40–49% внутри раздела: REQ:18 <> REQ:126/,
  );
  // Новая пара на 43% в названиях без классификации — красный поименно.
  assert.throws(
    () =>
      checkDoc(
        doc,
        titles.replace(
          /^REQ\|24\|.*$/m,
          'REQ|24|Синхронизация сессии с ПК: журнал переноса профиля на устройства|частично',
        ),
      ),
    /непомеченная пара полосы 40–49% внутри раздела: REQ:24 <> REQ:27/,
  );
  // Устаревшее раскрытое число полосы в честной границе — красный.
  const { band, intraBand } = checkDoc(doc, titles);
  const bandTotal = band.length + intraBand.length;
  assert.throws(
    () =>
      checkDoc(doc.replace(`${bandTotal} пар в полосе`, `${bandTotal - 1} пар в полосе`), titles),
    new RegExp(
      `честная граница не раскрывает полосу 40–49% поименно: пар по пересчёту ${bandTotal}`,
    ),
  );
  // Пакет W (QC 06:14 CET): возвращённая устаревшая фраза честной
  // границы краснеет поименно, включая вариант с другим числом и
  // заголовок файла названий; нынешний документ выше зелёный целиком.
  assert.throws(
    () =>
      checkDoc(
        `${doc}\nв полосе 40–49% под порогом близости — 39 пар, из них классифицирована поименно одна, остальные 38 детектор классифицировать не требует.\n`,
        titles,
      ),
    /устаревшая противоречащая проза честной границы вернулась поименно в документе пересечений: «остальные 38 детектор классифицировать не требует»/,
  );
  assert.throws(
    () => checkDoc(`${doc}\nостальные 37 детектор классифицировать не требует.\n`, titles),
    /устаревшая противоречащая проза честной границы вернулась поименно в документе пересечений: «остальные 37 детектор классифицировать не требует»/,
  );
  assert.throws(
    () => checkDoc(`${doc}\nиз них классифицирована поименно одна.\n`, titles),
    /устаревшая противоречащая проза честной границы вернулась поименно в документе пересечений: «из них классифицирована поименно одна»/,
  );
  assert.throws(
    () =>
      checkDoc(
        doc,
        titles.replace(
          '# Реестр 338',
          '# Реестр 338\nостальные 38 детектор классифицировать не требует',
        ),
      ),
    /устаревшая противоречащая проза честной границы вернулась поименно в заголовке файла названий: «остальные 38 детектор классифицировать не требует»/,
  );
  // П23RG234 проба (QC 20:14): ложное заявление о статусах краснеет.
  assert.throws(
    () => checkDoc(doc.replace('обе строки частично', 'обе строки полностью'), titles),
    /ложное заявление о статусах поименно/,
  );
  // П23TC234 проба (QC 21:44): перевёрнутая пара 59/93 внутри
  // объединения через системную строку — красная поименно.
  assert.throws(
    () =>
      checkDoc(
        doc.replace('| REQ:59 | REQ:93 | одна работа |', '| REQ:59 | REQ:93 | разные работы |'),
        titles,
      ),
    /транзитивное противоречие поименно: REQ:59 <> REQ:93/,
  );
  const agents = fs.readFileSync(AGENTS, 'utf8');
  // Чужое число работ в служебном файле — красный поименно.
  assert.throws(
    () => checkLink(agents.replace(`работ не более ${total}`, 'работ не более 999'), 338, total),
    new RegExp(`число «работ не более N» в AGENTS\\.md не ${total} поименно`),
  );
  assert.throws(
    () => checkLink(agents.replace('строк 338', 'строк 999'), 338, total),
    /число «строк N» в AGENTS\.md не 338 поименно/,
  );
  // Префикс ложного числа не проходит целым токеном (QC 07:17 CET).
  assert.throws(
    () => checkLink(agents.replace('строк 338', 'строк 3380'), 338, total),
    /число «строк N» в AGENTS\.md не 338 поименно.*3380/,
  );
  assert.throws(
    () =>
      checkLink(agents.replace(`работ не более ${total}`, `работ не более ${total}0`), 338, total),
    new RegExp(`число «работ не более N» в AGENTS\\.md не ${total} поименно.*${total}0`),
  );
  // Устаревшее противоречащее число рядом с верным — красный поименно.
  assert.throws(
    () => checkLink(`${agents}\nстрок 999, работ не более 999\n`, 338, total),
    /число «строк N» в AGENTS\.md не 338 поименно.*999/,
  );
  assert.throws(
    () => checkLink(`${agents}\nработ не более 999\n`, 338, total),
    new RegExp(`число «работ не более N» в AGENTS\\.md не ${total} поименно.*999`),
  );
  // Устаревшая вторая итоговая строка в документе — красный поименно.
  assert.throws(
    () => checkDoc(`${doc}\n| Строки реестра | 1 | 1 | 0 | 1 | 999 |\n`, titles),
    /таблица строк реестра ложна поименно/,
  );
  assert.throws(
    () => checkDoc(`${doc}\n| Работы, не более | 1 | 1 | 0 | 1 | 999 |\n`, titles),
    new RegExp(`работ не более ${total} поименно`),
  );
  // Заголовок названий без прохода внутри разделов — красный поименно.
  assert.throws(
    () => checkDoc(doc, titles.replace('внутри разделов', 'внутри')),
    /заголовок файла названий не называет оба прохода/,
  );
  // Числа реестра в заголовках и прозе обоих документов и в
  // служебном файле вне прежних форм — красный поименно (QC 08:14).
  assert.throws(
    () => checkDoc(doc, titles.replace('# Реестр 338', '# Реестр 999')),
    /число «Реестр N» в заголовке файла названий не 338 поименно.*999/,
  );
  assert.throws(
    () => checkDoc(doc, titles.replace('параметры 152', 'параметры 999')),
    /число «параметры N» в заголовке файла названий не 152 поименно.*999/,
  );
  assert.throws(
    () => checkDoc(doc, titles.replace('список 186', 'список 999')),
    /число «список N» в заголовке файла названий не 186 поименно.*999/,
  );
  assert.throws(
    () => checkDoc(doc.replace('# Реестр 338', '# Реестр 999'), titles),
    /число «Реестр N» в документе пересечений не 338 поименно.*999/,
  );
  assert.throws(
    () => checkDoc(doc.replace('параметры 152', 'параметры 999'), titles),
    /число «параметры N» в документе пересечений не 152 поименно.*999/,
  );
  assert.throws(
    () => checkDoc(doc.replace('список 186', 'список 999'), titles),
    /число «список N» в документе пересечений не 186 поименно.*999/,
  );
  assert.throws(
    () => checkDoc(doc.replace('итого 338 строк', 'итого 999 строк'), titles),
    /число «итого N строк» в документе пересечений не 338 поименно.*999/,
  );
  assert.throws(
    () => checkDoc(doc.replace('registry-338-titles', 'registry-999-titles'), titles),
    /число «registry-N-» в документе пересечений не 338 поименно.*999/,
  );
  assert.throws(
    () => checkLink(agents.replace('реестра 338', 'реестра 999'), 338, total),
    /число «реестра N» в AGENTS\.md не 338 поименно.*999/,
  );
  assert.throws(
    () => checkLink(agents.replace('registry-338-overlaps', 'registry-999-overlaps'), 338, total),
    /число «registry-N-» в AGENTS\.md не 338 поименно.*999/,
  );
  // Формат строк названий строгий поименно (QC 08:14 CET): лишняя
  // пятая ячейка, пустой раздел и ведущий ноль номера краснеют.
  assert.throws(
    () =>
      checkDoc(
        doc,
        titles.replace(
          'SYS|Ядро и данные|Официальная статистика аккаунта WG API|частично',
          'SYS|Ядро и данные|Официальная статистика аккаунта WG API|частично|лишняя',
        ),
      ),
    /строка названий не из четырёх ячеек поименно: SYS\|/,
  );
  assert.throws(
    () => checkDoc(doc, titles.replace(/^REQ\|1\|(.*)$/m, 'REQ|1|$1|лишняя')),
    /строка названий не из четырёх ячеек поименно: REQ\|1\|/,
  );
  assert.throws(
    () =>
      checkDoc(
        doc,
        titles.replace(
          'SYS|Ядро и данные|Официальная статистика аккаунта WG API|частично',
          'SYS||Официальная статистика аккаунта WG API|частично',
        ),
      ),
    /пустой раздел системной строки поименно: SYS\|\|/,
  );
  assert.throws(
    () => checkDoc(doc, titles.replace(/^REQ\|1\|/m, 'REQ|01|')),
    /номер пункта не канонической записью поименно: REQ\|01\|/,
  );
  // Новое обрезанное название вне раскрытия — красный поименно:
  // незакрытая скобка без запятой и обрыв на запятой (QC 11:17 CET).
  assert.throws(
    () =>
      checkDoc(
        doc,
        titles.replace(/^REQ\|24\|.*$/m, 'REQ|24|Новая работа (обрыв без запятой|частично'),
      ),
    /обрезанное название вне раскрытия поименно \(незакрытая круглая скобка\): вне раскрытия REQ:24/,
  );
  assert.throws(
    () =>
      checkDoc(doc, titles.replace(/^REQ\|24\|.*$/m, 'REQ|24|Новая работа, обрезанная,|частично')),
    /обрезанное название вне раскрытия поименно \(запятая или точка с запятой\): вне раскрытия REQ:24/,
  );
  // Новое название, обрезанное на союзе, — красный поименно (П23TN234).
  assert.throws(
    () => checkDoc(doc, titles.replace(/^REQ\|24\|.*$/m, 'REQ|24|Новая работа и|частично')),
    /обрезанное название вне раскрытия поименно \(служебное слово в конце\): вне раскрытия REQ:24/,
  );
  // Раскрытое название без признака обрыва — инвентарь устарел, красный.
  assert.throws(
    () => checkDoc(doc, titles.replace('(ru/en + языки|', '(ru/en + языки)|')),
    /обрезанное название вне раскрытия поименно \(незакрытая круглая скобка\): вне раскрытия нет; раскрыто без признака REQ:52/,
  );
  // Снятое раскрытие в заголовке и в честной границе — красный поименно.
  assert.throws(
    () => checkDoc(doc, titles.replace('12 имеют незакрытую круглую скобку', '12 имеют скобку')),
    /раскрытие обрезанных названий в заголовке файла названий неполно поименно/,
  );
  assert.throws(
    () =>
      checkDoc(
        doc.replace('80 названий пунктов с механическими признаками обрыва', '80 названий пунктов'),
        titles,
      ),
    /честная граница документа пересечений не называет обрезанные названия поименно/,
  );
  assert.throws(
    () => checkLink(agents.replace('docs/registry-338-overlaps-232.md', 'docs/___')),
    /ссылка на документ пересечений из AGENTS\.md потеряна/,
  );
  assert.throws(
    () => checkLink(agents.replace('tools/registry-overlaps232.test.cjs', 'tools/___')),
    /ссылка на детектор пересечений из AGENTS\.md потеряна/,
  );
});

// П23BP234 (QC 14:14): у каждой строки «неприменимо» поименная
// причина с видом; отложенное не смешивается с запрещённым.
function checkNaReasons(titlesText) {
  const naRows = [];
  const reasons = new Map();
  const reasonTexts = new Map();
  for (const line of titlesText.split('\n')) {
    const cells = line.split('|').map((c) => c.trim());
    if (
      (cells[0] === 'SYS' || cells[0] === 'REQ') &&
      cells.length === 4 &&
      cells[3] === 'неприменимо'
    ) {
      naRows.push(cells[0] === 'SYS' ? `SYS|${cells[1]}|${cells[2]}` : `REQ|${cells[1]}`);
    } else if (cells[0] === 'NA') {
      // П23FM234: точное число ячеек по форме, лишняя краснеет.
      assert.equal(
        cells.length,
        cells[1] === 'SYS' ? 5 : 4,
        `строка NA с лишней ячейкой поименно: ${line}`,
      );
      const key = cells[1] === 'SYS' ? `SYS|${cells[2]}|${cells[3]}` : `REQ|${cells[2]}`;
      const reason = cells[1] === 'SYS' ? cells[4] : cells[3];
      assert.ok(
        reason &&
          /^(запрещено|отложено владельцем|условно при расходах|заменено другим решением):/.test(
            reason,
          ),
        `причина «неприменимо» без вида поименно: ${line}`,
      );
      assert.ok(!reasons.has(key), `причина «неприменимо» продублирована поименно: ${key}`);
      // П23NA234 (QC 17:14): поименное содержание и у причин; честное
      // исключение — общее основание гибрида владельца поименно.
      checkNamedContent(reason, key, reasonTexts, 'причина «неприменимо»', NA_HYBRID_REASON);
      reasons.set(key, reason);
    }
  }
  for (const key of naRows) {
    assert.ok(reasons.has(key), `строка «неприменимо» без поименной причины: ${key}`);
  }
  for (const key of reasons.keys()) {
    assert.ok(naRows.includes(key), `причина без строки «неприменимо» поименно: ${key}`);
  }
  return naRows.length;
}

test('причины «неприменимо» поименно у всех строк реестра', () => {
  assert.equal(checkNaReasons(readTitles()), 47);
  // Seeded: удалённая причина и причина без вида краснеют поименно.
  const titles = readTitles();
  const seeded = titles
    .split('\n')
    .filter((l) => !l.startsWith('NA|REQ|173|'))
    .join('\n');
  assert.throws(() => checkNaReasons(seeded), /REQ\|173/);
  assert.throws(
    () => checkNaReasons(titles.replace('NA|REQ|173|запрещено:', 'NA|REQ|173|просто так:')),
    /без вида/,
  );
  const naLine = titles.split('\n').find((l) => l.startsWith('NA|REQ|173|'));
  // П23FM234 пробы (QC 19:29): лишняя ячейка формы NA краснеет.
  assert.throws(
    () => checkNaReasons(titles.replace(naLine, naLine + '|лишняя')),
    /строка NA с лишней ячейкой/,
  );
  assert.throws(
    () => checkNaReasons(titles.replace(naLine, 'NA|REQ|173|запрещено:')),
    /без поименного содержания/,
  );
  assert.throws(
    () => checkNaReasons(titles.replace(naLine, 'NA|REQ|173|запрещено: нет')),
    /без поименного содержания/,
  );
  const otherNa = titles
    .split('\n')
    .find(
      (l) => l.startsWith('NA|') && !l.startsWith('NA|REQ|173|') && !l.includes('гибрид 17 Dec'),
    );
  assert.throws(
    () =>
      checkNaReasons(
        titles
          .replace(naLine, 'NA|REQ|173|запрещено: один названный запрет реестра')
          .replace(
            otherNa,
            otherNa.split('|').slice(0, -1).join('|') + '|запрещено: один названный запрет реестра',
          ),
      ),
    /одинаковым текстом/,
  );
});

// П23RG234 поименное содержание доказательства/остатка: вид без
// названного теста/экрана/проверки и одинаковый текст у разных
// строк вне честного шаблона фазы 31 — ложная зелень, сторож краснит.
const PHASE31_FULL =
  'фаза-31: статус пересчёта фазы 31 от 17 Dec 2026, поименного доказательства против выпущенного состояния нет, пересчёт обязателен, готовность не заявляется';
const PHASE31_PART =
  'фаза-31: остаток строки поименно не пересчитан против выпущенного состояния, главный блокер фазы 31 в дерево не перенесён, пересчёт остатка обязателен, готовность по строке не заявляется';
const NA_HYBRID_REASON =
  'отложено владельцем: гибрид 17 Dec 2026 — поименно в следующую версию, не отмена и не «не нужно»';
function checkNamedContent(text, key, seen, label, exemptText, kind) {
  // П23RG234: исключение фазы 31 — только два точных шаблона поименно.
  // П23FM234 (QC 18:44): шаблон только своего вида строки.
  if (kind === 'FULL' && text === PHASE31_PART)
    assert.fail(`шаблон остатка в доказательстве «полностью»: ${key}`);
  if (kind === 'PART' && text === PHASE31_FULL)
    assert.fail(`шаблон доказательства в остатке «частично»: ${key}`);
  if (!text || text === PHASE31_FULL || text === PHASE31_PART || text === exemptText) return;
  const body = text.slice(text.indexOf(':') + 1).trim();
  assert.ok(
    body.length >= 12 && !/^(зелёный|зеленый|ok|пройдено|готово|работает|нет|потом)$/i.test(body),
    `${label} без поименного содержания: ${key} «${text}»`,
  );
  assert.ok(
    !seen.has(text) || seen.get(text) === key,
    `${label} одинаковым текстом у разных строк: ${seen.get(text)} и ${key}`,
  );
  seen.set(text, key);
}

function checkFullProof(titlesText) {
  const fullRows = [];
  const proofs = new Map();
  const proofTexts = new Map();
  for (const line of titlesText.split('\n')) {
    const cells = line.split('|').map((c) => c.trim());
    if (
      (cells[0] === 'SYS' || cells[0] === 'REQ') &&
      cells.length === 4 &&
      cells[3] === 'полностью'
    ) {
      fullRows.push(cells[0] === 'SYS' ? `SYS|${cells[1]}|${cells[2]}` : `REQ|${cells[1]}`);
    } else if (cells[0] === 'FULL') {
      // П23FM234: точное число ячеек по форме, лишняя краснеет.
      assert.equal(
        cells.length,
        cells[1] === 'SYS' ? 5 : 4,
        `строка FULL с лишней ячейкой поименно: ${line}`,
      );
      const key = cells[1] === 'SYS' ? `SYS|${cells[2]}|${cells[3]}` : `REQ|${cells[2]}`;
      const proof = cells[1] === 'SYS' ? cells[4] : cells[3];
      assert.ok(
        proof && /^(тест|экран упакованной программы|внешняя проверка|фаза-31):/.test(proof),
        `доказательство «полностью» без вида поименно: ${line}`,
      );
      assert.ok(!proofs.has(key), `доказательство «полностью» продублировано поименно: ${key}`);
      checkNamedContent(proof, key, proofTexts, 'доказательство «полностью»', null, 'FULL');
      proofs.set(key, proof);
    }
  }
  for (const key of fullRows) {
    assert.ok(proofs.has(key), `строка «полностью» без поименного доказательства: ${key}`);
  }
  for (const key of proofs.keys()) {
    assert.ok(fullRows.includes(key), `доказательство без строки «полностью» поименно: ${key}`);
  }
  return fullRows.length;
}

test('каждая строка «полностью» имеет поименное доказательство с видом (QC 14:59)', () => {
  assert.equal(checkFullProof(readTitles()), 52);
  const titles = readTitles();
  const seeded = titles
    .split('\n')
    .filter((l) => !l.startsWith('FULL|REQ|1|'))
    .join('\n');
  assert.throws(() => checkFullProof(seeded), /REQ\|1/);
  assert.throws(
    () => checkFullProof(titles.replace('FULL|REQ|1|фаза-31:', 'FULL|REQ|1|просто так:')),
    /без вида/,
  );
  const fullLine = titles.split('\n').find((l) => l.startsWith('FULL|REQ|1|'));
  // П23FM234 пробы (QC 19:29): лишняя ячейка FULL и шаблон остатка
  // в доказательстве краснеют поименно.
  assert.throws(
    () => checkFullProof(titles.replace(fullLine, fullLine + '|лишняя')),
    /строка FULL с лишней ячейкой/,
  );
  assert.throws(
    () => checkFullProof(titles.replace(fullLine, 'FULL|REQ|1|' + PHASE31_PART)),
    /шаблон остатка в доказательстве/,
  );
  assert.throws(
    () => checkFullProof(titles.replace(fullLine, 'FULL|REQ|1|тест:')),
    /без поименного содержания/,
  );
  assert.throws(
    () => checkFullProof(titles.replace(fullLine, 'FULL|REQ|1|тест: зелёный')),
    /без поименного содержания/,
  );
  assert.throws(
    () => checkFullProof(titles.replace(fullLine, 'FULL|REQ|1|фаза-31:')),
    /без поименного содержания/,
  );
  assert.throws(
    () => checkFullProof(titles.replace(fullLine, 'FULL|REQ|1|фаза-31: нет')),
    /без поименного содержания/,
  );
  const dupProof = titles.replace(fullLine, 'FULL|REQ|1|тест: один названный тест реестра').replace(
    titles.split('\n').find((l) => l.startsWith('FULL|') && !l.startsWith('FULL|REQ|1|')),
    (l) => l.split('|').slice(0, -1).join('|') + '|тест: один названный тест реестра',
  );
  assert.throws(() => checkFullProof(dupProof), /одинаковым текстом/);
});

function checkPartRemainder(titlesText) {
  const partRows = [];
  const rests = new Map();
  const restTexts = new Map();
  const kinds =
    /^(проверка на Windows и аудит покупателя|нет данных с честным прочерком|прочее|обновление 2\.0 и уровень XI|остаток классов|сайт и деплой|проводка в упакованной программе|фаза-31):/;
  for (const line of titlesText.split('\n')) {
    const cells = line.split('|').map((c) => c.trim());
    if (
      (cells[0] === 'SYS' || cells[0] === 'REQ') &&
      cells.length === 4 &&
      cells[3] === 'частично'
    ) {
      partRows.push(cells[0] === 'SYS' ? `SYS|${cells[1]}|${cells[2]}` : `REQ|${cells[1]}`);
    } else if (cells[0] === 'PART') {
      // П23FM234: точное число ячеек по форме, лишняя краснеет.
      assert.equal(
        cells.length,
        cells[1] === 'SYS' ? 5 : 4,
        `строка PART с лишней ячейкой поименно: ${line}`,
      );
      const key = cells[1] === 'SYS' ? `SYS|${cells[2]}|${cells[3]}` : `REQ|${cells[2]}`;
      const rest = cells[1] === 'SYS' ? cells[4] : cells[3];
      assert.ok(rest && kinds.test(rest), `остаток «частично» без вида поименно: ${line}`);
      assert.ok(!rests.has(key), `остаток «частично» продублирован поименно: ${key}`);
      checkNamedContent(rest, key, restTexts, 'остаток «частично»', null, 'PART');
      rests.set(key, rest);
    }
  }
  for (const key of partRows) {
    assert.ok(rests.has(key), `строка «частично» без поименного остатка: ${key}`);
  }
  for (const key of rests.keys()) {
    assert.ok(partRows.includes(key), `остаток без строки «частично» поименно: ${key}`);
  }
  return partRows.length;
}

test('каждая строка «частично» имеет поименный остаток с видом (QC 15:44)', () => {
  assert.equal(checkPartRemainder(readTitles()), 239);
  const titles = readTitles();
  const firstPart = titles.split('\n').find((l) => l.startsWith('PART|REQ|'));
  const seeded = titles
    .split('\n')
    .filter((l) => l !== firstPart)
    .join('\n');
  assert.throws(() => checkPartRemainder(seeded), /без поименного остатка/);
  assert.throws(
    () =>
      checkPartRemainder(titles.replace(firstPart, firstPart.replace('|фаза-31:', '|просто так:'))),
    /без вида/,
  );
  assert.throws(
    () => checkPartRemainder(titles + '\nPART|REQ|9999|фаза-31: остаток без строки'),
    /остаток без строки/,
  );
  // П23FM234 пробы (QC 19:29): лишняя ячейка PART и шаблон
  // доказательства в остатке краснеют поименно.
  assert.throws(
    () => checkPartRemainder(titles.replace(firstPart, firstPart + '|лишняя')),
    /строка PART с лишней ячейкой/,
  );
  assert.throws(
    () =>
      checkPartRemainder(
        titles.replace(firstPart, firstPart.split('|').slice(0, 3).join('|') + '|' + PHASE31_FULL),
      ),
    /шаблон доказательства в остатке/,
  );
});

// Пакет AK (контроль качества 07:44 CET, 24 Dec 2026): покрытие
// доказательствами формально полное, но все строки «полностью» и
// «частично» несут шаблон «фаза-31» без поименного теста, экрана
// упакованной программы или внешней проверки против выпущенного
// состояния; зелёный детектор доказывал наличие строки, а не
// готовность, и остаток пересчёта не был назван машинно. Теперь
// недоказанные строки перечислены поименно строками UNPROVEN в
// файле названий и сверяются пересчётом: строка без доказательства
// вне списка, строка списка с настоящим доказательством, дубль и
// сирота краснеют поименно. Настоящее доказательство вида «тест»
// обязано называть существующий файл теста дерева, вида «экран
// упакованной программы» и «внешняя проверка» — дату проверки:
// выдуманная ссылка не закрывает строку. Числа остатка по классам
// в обоих документах сверяются пересчётом, а заявление готовности
// реестра или релиза при непустом списке краснеет поименно.
const READINESS_CLAIMS234 = [
  /реестр полностью готов/i,
  /реестр готов к выпуску/i,
  /готовность реестра составляет/i,
  /готовность реестра \d/i,
  /все строки реестра доказаны/i,
  /все строки доказаны поименно/i,
  /поименный пересчёт завершён/i,
  /пересчёт 186 и 338 завершён/i,
  /недоказанных строк не осталось/i,
  /готовность \d+(?:[.,]\d+)? ?% по реестру/i,
];

// Пакет AT (контроль качества 09:14 CET, 24 Dec 2026): дата
// доказательства проверялась только регулярной формой — 9999-99-99
// и 2999-01-01 закрывали строку зелёным, а строка «частично»
// выходила из недоказанных заменой шаблона фазы-31 на вид блокера
// без пересчёта против выпущенного состояния. Теперь любая дата в
// доказательстве любого вида (тест, экран, внешняя проверка,
// фаза-31, вид блокера) обязана быть календарно существующей и не
// будущей, нестрогая запись даты краснеет поименно, а вид блокера
// считается отдельным счётчиком поименного остатка и статус строки
// «частично» не доказывает: строка остаётся недоказанной.
const BLOCKER_KINDS234 =
  /^(проверка на Windows и аудит покупателя|нет данных с честным прочерком|прочее|обновление 2\.0 и уровень XI|остаток классов|сайт и деплой|проводка в упакованной программе):/;
const MONTHS234 = {
  Jan: 0,
  Feb: 1,
  Mar: 2,
  Apr: 3,
  May: 4,
  Jun: 5,
  Jul: 6,
  Aug: 7,
  Sep: 8,
  Oct: 9,
  Nov: 10,
  Dec: 11,
};
function checkProofDates234(proof, key) {
  const loose = proof.match(/\b\d{1,2}[./]\d{1,2}[./]\d{4}\b/);
  assert.ok(
    !loose,
    `дата доказательства не строгой формы поименно: ${key} «${loose?.[0]}» в «${proof}»`,
  );
  const found = [];
  for (const m of proof.matchAll(/\b(\d{4})-(\d{2})-(\d{2})\b/g)) {
    found.push({ text: m[0], year: +m[1], month: +m[2] - 1, day: +m[3] });
  }
  for (const m of proof.matchAll(
    /\b(\d{1,2}) (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) (\d{4})\b/g,
  )) {
    found.push({ text: m[0], year: +m[3], month: MONTHS234[m[2]], day: +m[1] });
  }
  const now = new Date();
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  for (const d of found) {
    const utc = Date.UTC(d.year, d.month, d.day);
    const back = new Date(utc);
    assert.ok(
      back.getUTCFullYear() === d.year &&
        back.getUTCMonth() === d.month &&
        back.getUTCDate() === d.day,
      `дата доказательства не календарная поименно: ${key} «${d.text}» в «${proof}»`,
    );
    assert.ok(
      utc <= today,
      `дата доказательства будущая поименно: ${key} «${d.text}» в «${proof}»`,
    );
  }
  return found.length;
}

function evidenceGate234(titlesText, docText) {
  const rows = new Map();
  const proofs = new Map();
  const named = new Map();
  for (const line of titlesText.split('\n')) {
    const cells = line.split('|').map((c) => c.trim());
    if ((cells[0] === 'SYS' || cells[0] === 'REQ') && cells.length === 4) {
      const key = cells[0] === 'SYS' ? `SYS|${cells[1]}|${cells[2]}` : `REQ|${cells[1]}`;
      rows.set(key, { kind: cells[0], status: cells[3] });
    } else if (cells[0] === 'FULL' || cells[0] === 'PART') {
      const key = cells[1] === 'SYS' ? `SYS|${cells[2]}|${cells[3]}` : `REQ|${cells[2]}`;
      proofs.set(key, cells[1] === 'SYS' ? cells[4] : cells[3]);
    } else if (cells[0] === 'UNPROVEN') {
      assert.equal(
        cells.length,
        cells[1] === 'SYS' ? 5 : 4,
        `строка UNPROVEN не по форме поименно: ${line}`,
      );
      const key = cells[1] === 'SYS' ? `SYS|${cells[2]}|${cells[3]}` : `REQ|${cells[2]}`;
      const status = cells[1] === 'SYS' ? cells[4] : cells[3];
      assert.ok(!named.has(key), `недоказанная строка продублирована поименно: ${key}`);
      named.set(key, status);
    }
  }
  const unproven = new Map();
  let namedRemainder = 0;
  for (const [key, row] of rows) {
    if (row.status === 'неприменимо') continue;
    const proof = proofs.get(key) || '';
    // Дата любого вида доказательства — календарная и не будущая
    // поименно, включая шаблон фазы-31 и вид блокера (пакет AT).
    const dates = checkProofDates234(proof, key);
    if (row.status === 'частично') {
      // Вид блокера называет причину остатка, а не доказывает
      // статус: строка остаётся недоказанной и считается отдельным
      // счётчиком поименного остатка, а не закрытой (пакет AT).
      if (proof.startsWith('фаза-31:')) {
        unproven.set(key, row);
      } else if (BLOCKER_KINDS234.test(proof)) {
        unproven.set(key, row);
        namedRemainder += 1;
      } else {
        assert.fail(
          `остаток «частично» не шаблоном фазы-31 и не видом блокера поименно: ${key} «${proof}»`,
        );
      }
      continue;
    }
    if (proof.startsWith('фаза-31:')) {
      unproven.set(key, row);
      continue;
    }
    // Настоящее доказательство обязано быть проверяемым поименно:
    // тест — существующий файл дерева, экран и внешняя проверка —
    // с календарной не будущей датой; иначе строка не закрыта, а
    // ссылка выдумана. Неизвестный вид строку не закрывает.
    if (proof.startsWith('тест:')) {
      const cited = proof.match(/tools\/[A-Za-z0-9_.-]+\.test\.cjs/);
      assert.ok(
        cited && fs.existsSync(path.join(__dirname, '..', cited[0])),
        `доказательство «тест» без существующего файла теста поименно: ${key} «${proof}»`,
      );
    } else if (
      proof.startsWith('экран упакованной программы:') ||
      proof.startsWith('внешняя проверка:')
    ) {
      assert.ok(dates > 0, `доказательство без даты проверки поименно: ${key} «${proof}»`);
    } else {
      assert.fail(`доказательство «полностью» неизвестного вида поименно: ${key} «${proof}»`);
    }
  }
  for (const [key, row] of unproven) {
    assert.ok(
      named.has(key),
      `строка без поименного доказательства вне списка UNPROVEN поименно: ${key}`,
    );
    assert.equal(
      named.get(key),
      row.status,
      `статус в списке UNPROVEN расходится со строкой поименно: ${key}`,
    );
  }
  for (const key of named.keys()) {
    assert.ok(
      unproven.has(key),
      `строка UNPROVEN без недоказанной строки поименно (сирота или уже доказана): ${key}`,
    );
  }
  const count = (kind, status) =>
    [...unproven.values()].filter((r) => r.kind === kind && r.status === status).length;
  const counts = {
    total: unproven.size,
    rows: rows.size,
    sysFull: count('SYS', 'полностью'),
    sysPart: count('SYS', 'частично'),
    reqFull: count('REQ', 'полностью'),
    reqPart: count('REQ', 'частично'),
    namedRemainder,
  };
  // Числа остатка по классам в обоих документах — пересчётом, а не
  // прозой: заниженный остаток краснеет поименно.
  const titlesPhrase =
    `Недоказанных строк поименно ${counts.total} из ${counts.rows}: ` +
    `системных полностью ${counts.sysFull}, системных частично ${counts.sysPart}, ` +
    `пунктов полностью ${counts.reqFull}, пунктов частично ${counts.reqPart}, ` +
    `поименный остаток по виду блокера ${counts.namedRemainder}`;
  assert.ok(
    normalizeSpace(titlesText).includes(titlesPhrase),
    `раскрытие остатка в файле названий не сходится с пересчётом поименно: ${titlesPhrase}`,
  );
  const docPhrase =
    `недоказанных строк поименно ${counts.total} из ${counts.rows} — ` +
    `системных полностью ${counts.sysFull}, системных частично ${counts.sysPart}, ` +
    `пунктов полностью ${counts.reqFull}, пунктов частично ${counts.reqPart}, ` +
    `поименный остаток по виду блокера ${counts.namedRemainder}`;
  assert.ok(
    normalizeSpace(docText).includes(docPhrase),
    `раскрытие остатка в документе пересечений не сходится с пересчётом поименно: ${docPhrase}`,
  );
  // Заявление готовности при непустом списке недоказанных строк —
  // красный поименно в обоих документах реестра.
  if (counts.total > 0) {
    for (const [text, source] of [
      [titlesText, 'файле названий'],
      [docText, 'документе пересечений'],
    ]) {
      const normalized = normalizeSpace(text);
      for (const pattern of READINESS_CLAIMS234) {
        const found = normalized.match(pattern);
        assert.ok(
          !found,
          `заявление готовности без поименного доказательства поименно в ${source}: ` +
            `«${found?.[0]}» при ${counts.total} недоказанных строках (пакет AK)`,
        );
      }
    }
  }
  return counts;
}

test('недоказанные строки названы поименно, готовность без доказательства краснеет (пакет AK)', () => {
  const titles = readTitles();
  const doc = readDoc();
  assert.deepEqual(evidenceGate234(titles, doc), {
    total: 291,
    rows: 338,
    sysFull: 21,
    sysPart: 129,
    reqFull: 31,
    reqPart: 110,
    namedRemainder: 0,
  });
  // Снятая строка списка при том же шаблоне доказательства — красный.
  const withoutOne = titles
    .split('\n')
    .filter((l) => !l.startsWith('UNPROVEN|REQ|1|'))
    .join('\n');
  assert.throws(() => evidenceGate234(withoutOne, doc), /вне списка UNPROVEN поименно: REQ\|1/);
  // Сирота списка без недоказанной строки — красный поименно.
  assert.throws(
    () => evidenceGate234(`${titles}UNPROVEN|REQ|9999|частично\n`, doc),
    /сирота или уже доказана\): REQ\|9999/,
  );
  // Дубль строки списка — красный поименно.
  const oneLine = titles.split('\n').find((l) => l.startsWith('UNPROVEN|REQ|1|'));
  assert.throws(
    () => evidenceGate234(`${titles}${oneLine}\n`, doc),
    /продублирована поименно: REQ\|1/,
  );
  // Выдуманный тест не закрывает строку даже со снятой строкой списка.
  const fakeProof = withoutOne.replace(
    'FULL|REQ|1|' + PHASE31_FULL,
    'FULL|REQ|1|тест: tools/registry-nonexistent234.test.cjs зелёный поименно',
  );
  assert.throws(
    () => evidenceGate234(fakeProof, doc),
    /без существующего файла теста поименно: REQ\|1/,
  );
  // Экран без даты проверки не закрывает строку.
  const undatedProof = withoutOne.replace(
    'FULL|REQ|1|' + PHASE31_FULL,
    'FULL|REQ|1|экран упакованной программы: главный экран покупателя поименно',
  );
  assert.throws(() => evidenceGate234(undatedProof, doc), /без даты проверки поименно: REQ\|1/);
  // Заявление готовности при непустом списке — красный поименно.
  assert.throws(
    () => evidenceGate234(titles, `${doc}\nРеестр полностью готов к выпуску.\n`),
    /заявление готовности без поименного доказательства поименно в документе пересечений/,
  );
  assert.throws(
    () => evidenceGate234(`${titles}\nВсе строки реестра доказаны.\n`, doc),
    /заявление готовности без поименного доказательства поименно в файле названий/,
  );
  // Заниженный остаток в раскрытии — красный поименно.
  assert.throws(
    () =>
      evidenceGate234(
        titles.replace('Недоказанных строк поименно 291', 'Недоказанных строк поименно 290'),
        doc,
      ),
    /раскрытие остатка в файле названий не сходится с пересчётом поименно/,
  );
  // Честное закрытие одной строки настоящим тестом дерева со снятой
  // строкой списка и обновлёнными числами остатка — зелёное: список
  // уменьшается ровно на закрытую строку, готовность не заявляется.
  const closedTitles = withoutOne
    .replace(
      'FULL|REQ|1|' + PHASE31_FULL,
      'FULL|REQ|1|тест: tools/registry-overlaps232.test.cjs, проба пакета AK поименно',
    )
    .replace(
      'Недоказанных строк поименно 291 из 338: системных полностью 21, системных частично 129, пунктов полностью 31, пунктов частично 110, поименный остаток по виду блокера 0',
      'Недоказанных строк поименно 290 из 338: системных полностью 21, системных частично 129, пунктов полностью 30, пунктов частично 110, поименный остаток по виду блокера 0',
    );
  const closedDoc = doc.replace(
    'недоказанных строк поименно 291 из 338 —\nсистемных полностью 21, системных частично 129, пунктов полностью\n31, пунктов частично 110, поименный остаток по виду блокера 0',
    'недоказанных строк поименно 290 из 338 —\nсистемных полностью 21, системных частично 129, пунктов полностью\n30, пунктов частично 110, поименный остаток по виду блокера 0',
  );
  assert.equal(evidenceGate234(closedTitles, closedDoc).total, 290);
});

test('дата доказательства календарная и не будущая, вид блокера не доказывает статус (пакет AT)', () => {
  const titles = readTitles();
  const doc = readDoc();
  const full2 = titles.split('\n').find((l) => l.startsWith('FULL|REQ|2|'));
  const part4 = titles.split('\n').find((l) => l.startsWith('PART|REQ|4|'));
  const withFull2 = (proof) => titles.replace(full2, `FULL|REQ|2|${proof}`);
  // Невозможная дата экрана и будущая дата внешней проверки —
  // красные поименно, строку не закрывают (мутации контроля 09:14).
  assert.throws(
    () =>
      evidenceGate234(
        withFull2(
          'экран упакованной программы: главный экран покупателя проверен 9999-99-99 поименно',
        ),
        doc,
      ),
    /дата доказательства не календарная поименно: REQ\|2 «9999-99-99»/,
  );
  assert.throws(
    () =>
      evidenceGate234(
        withFull2('внешняя проверка: внешний проверяльщик отчёта 2999-01-01 поименно'),
        doc,
      ),
    /дата доказательства будущая поименно: REQ\|2 «2999-01-01»/,
  );
  // Английская форма даты — та же календарная проверка поименно.
  assert.throws(
    () =>
      evidenceGate234(
        withFull2(
          'экран упакованной программы: главный экран покупателя проверен 31 Feb 2026 поименно',
        ),
        doc,
      ),
    /дата доказательства не календарная поименно: REQ\|2 «31 Feb 2026»/,
  );
  // Все виды доказательств с датами, не только экран и внешняя:
  // будущая и невозможная дата в доказательстве «тест» краснеют,
  // нестрогая запись даты краснеет поименно.
  assert.throws(
    () =>
      evidenceGate234(
        withFull2('тест: tools/registry-overlaps232.test.cjs зелёный 2999-01-01 поименно'),
        doc,
      ),
    /дата доказательства будущая поименно: REQ\|2/,
  );
  assert.throws(
    () =>
      evidenceGate234(
        withFull2('тест: tools/registry-overlaps232.test.cjs зелёный 2026-02-30 поименно'),
        doc,
      ),
    /дата доказательства не календарная поименно: REQ\|2 «2026-02-30»/,
  );
  assert.throws(
    () =>
      evidenceGate234(
        withFull2('тест: tools/registry-overlaps232.test.cjs зелёный 23.12.2026 поименно'),
        doc,
      ),
    /дата доказательства не строгой формы поименно: REQ\|2 «23\.12\.2026»/,
  );
  // Неизвестный вид доказательства «полностью» строку не закрывает.
  assert.throws(
    () => evidenceGate234(withFull2('прочее: поименный остаток без доказательства статуса'), doc),
    /доказательство «полностью» неизвестного вида поименно: REQ\|2/,
  );
  // Вид блокера «прочее» с поименным остатком: строка «частично»
  // остаётся недоказанной (291), остаток считается отдельным
  // счётчиком поименно, готовность не заявляется.
  const blockerTitles = titles
    .replace(
      part4,
      'PART|REQ|4|прочее: поименный остаток таймлайна боя назван без пересчёта против выпущенного состояния',
    )
    .replace('поименный остаток по виду блокера 0', 'поименный остаток по виду блокера 1');
  const blockerDoc = doc.replace(
    'поименный остаток по виду блокера 0',
    'поименный остаток по виду блокера 1',
  );
  const blockerCounts = evidenceGate234(blockerTitles, blockerDoc);
  assert.equal(blockerCounts.total, 291);
  assert.equal(blockerCounts.namedRemainder, 1);
  // Выход из недоказанных видом блокера со снятой строкой списка и
  // заниженными числами — красный поименно.
  const blockerExit = blockerTitles
    .split('\n')
    .filter((l) => !l.startsWith('UNPROVEN|REQ|4|'))
    .join('\n')
    .replace(
      'Недоказанных строк поименно 291 из 338: системных полностью 21, системных частично 129, пунктов полностью 31, пунктов частично 110, поименный остаток по виду блокера 1',
      'Недоказанных строк поименно 290 из 338: системных полностью 21, системных частично 129, пунктов полностью 31, пунктов частично 109, поименный остаток по виду блокера 1',
    );
  assert.throws(
    () => evidenceGate234(blockerExit, blockerDoc),
    /вне списка UNPROVEN поименно: REQ\|4/,
  );
  // Будущая дата в остатке вида блокера и вид «тест» в остатке
  // «частично» краснеют поименно.
  assert.throws(
    () =>
      evidenceGate234(
        titles.replace(
          part4,
          'PART|REQ|4|прочее: поименный остаток таймлайна боя назван 2999-01-01',
        ),
        doc,
      ),
    /дата доказательства будущая поименно: REQ\|4/,
  );
  assert.throws(
    () =>
      evidenceGate234(
        titles.replace(part4, 'PART|REQ|4|тест: tools/registry-overlaps232.test.cjs поименно'),
        doc,
      ),
    /остаток «частично» не шаблоном фазы-31 и не видом блокера поименно: REQ\|4/,
  );
  // Честное закрытие экраном с прошедшей календарной датой —
  // зелёное: список уменьшается ровно на закрытую строку.
  const closedTitles = titles
    .split('\n')
    .filter((l) => !l.startsWith('UNPROVEN|REQ|2|'))
    .join('\n')
    .replace(
      full2,
      'FULL|REQ|2|экран упакованной программы: главный экран покупателя проверен 2026-12-23 поименно',
    )
    .replace(
      'Недоказанных строк поименно 291 из 338: системных полностью 21, системных частично 129, пунктов полностью 31, пунктов частично 110, поименный остаток по виду блокера 0',
      'Недоказанных строк поименно 290 из 338: системных полностью 21, системных частично 129, пунктов полностью 30, пунктов частично 110, поименный остаток по виду блокера 0',
    );
  const closedDoc = doc.replace(
    'недоказанных строк поименно 291 из 338 —\nсистемных полностью 21, системных частично 129, пунктов полностью\n31, пунктов частично 110, поименный остаток по виду блокера 0',
    'недоказанных строк поименно 290 из 338 —\nсистемных полностью 21, системных частично 129, пунктов полностью\n30, пунктов частично 110, поименный остаток по виду блокера 0',
  );
  assert.equal(evidenceGate234(closedTitles, closedDoc).total, 290);
});
