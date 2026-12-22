// i18n-линт + псевдо-локализация (п.82): ключи словарей П1 и оценка
// переполнения виджета 340px псевдо-локалью.
// П21DROP (контроль качества 21 Dec 2026 21:59 CET): линтер также
// сканирует жёсткие покупательские строки сценария перетаскивания файлов
// в разметке главного окна и плашки всплывающей карточки: кириллический
// литерал вне fallback-аргумента tr/trDrop и вне комментариев — красный.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const A4 = require('../section-a4.js');
const SectionA = require('../section-a.js');

function dropBlockProblems(html, label) {
  const problems = [];
  let s = String(html)
    .split('\n')
    .filter((line) => !line.includes('П21DROP'))
    .join('\n');
  s = s.replace(/\/\*[\s\S]*?\*\//g, '');
  // Строчные комментарии вне строковых литералов.
  s = s
    .split('\n')
    .map((line) => {
      let quote = null;
      for (let i = 0; i < line.length; i++) {
        const c = line[i];
        if (quote) {
          if (c === '\\') i++;
          else if (c === quote) quote = null;
        } else if (c === "'" || c === '"' || c === '`') quote = c;
        else if (c === '/' && line[i + 1] === '/') return line.slice(0, i);
      }
      return line;
    })
    .join('\n');
  s = s.replace(/\btr(?:Drop|Web)?\(\s*'[^']+'\s*,\s*'(?:[^'\\]|\\.)*'/g, "tr('key',''");
  const re =
    /'(?:[^'\\]|\\.)*[\u0400-\u04FF](?:[^'\\]|\\.)*'|`(?:[^`\\]|\\.)*[\u0400-\u04FF](?:[^`\\]|\\.)*`/g;
  for (const m of s.matchAll(re)) {
    problems.push(`${label}: жёсткая кириллическая строка вне словаря: ${m[0].slice(0, 80)}`);
  }
  return problems;
}

function scanDropBlocks(srcDir) {
  const problems = [];
  // 21 Dec 2026: блок вынесен из inline в renderer/drop-import230.js
  // (ratchet inlineBytes); скан следует за кодом, не за разметкой.
  const dropModule = fs.readFileSync(path.join(srcDir, 'renderer/drop-import230.js'), 'utf8');
  const start = dropModule.indexOf('ПРЕП230: drag-and-drop');
  if (start < 0) problems.push('блок перетаскивания главного окна не найден поименно');
  else problems.push(...dropBlockProblems(dropModule.slice(start), 'главное окно drop'));
  const index = fs.readFileSync(path.join(srcDir, 'renderer/index.html'), 'utf8');
  if (!index.includes('<script src="drop-import230.js"></script>'))
    problems.push('renderer/index.html не грузит drop-import230.js поименно');
  const toast = fs.readFileSync(path.join(srcDir, 'renderer/toast.html'), 'utf8');
  const tStart = toast.indexOf("window.addEventListener('drop'");
  if (tStart < 0) problems.push('плашка drop всплывающей карточки не найдена поименно');
  else {
    const tEnd = toast.indexOf('\n', tStart);
    problems.push(
      ...dropBlockProblems(toast.slice(tStart, tEnd < 0 ? undefined : tEnd), 'тост drop'),
    );
  }
  for (const lang of ['ru', 'en', 'uk']) {
    for (const key of Object.keys(SectionA.I18N.ru)) {
      if (key.startsWith('drop.') && !Object.hasOwn(SectionA.I18N[lang], key)) {
        problems.push(`ключ ${key} отсутствует в словаре ${lang}`);
      }
    }
  }
  return problems;
}

if (require.main === module) {
  const lint = A4.i18nLint(SectionA.I18N, 'ru');
  const dropProblems = scanDropBlocks(path.join(__dirname, '..'));
  const problems = [...(lint.ok ? [] : lint.problems), ...dropProblems];
  console.log('i18n-lint:', problems.length ? problems.join('; ') : 'OK');
  const labels = Object.values(SectionA.I18N.ru);
  const rows = A4.pseudoOverflow(labels, 340, 7);
  for (const r of rows)
    console.log((r.overflow ? 'OVERFLOW ' : 'ok ') + r.estPx + 'px ' + r.pseudo);
  process.exit(problems.length ? 1 : 0);
}

module.exports = { dropBlockProblems, scanDropBlocks };
