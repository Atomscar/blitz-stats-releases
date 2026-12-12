// i18n-линт + псевдо-локализация (п.82): ключи словарей П1 и оценка
// переполнения виджета 340px псевдо-локалью.
'use strict';
const A4 = require('../section-a4.js');
const SectionA = require('../section-a.js');
const lint = A4.i18nLint(SectionA.I18N, 'ru');
console.log('i18n-lint:', lint.ok ? 'OK' : lint.problems.join('; '));
const labels = Object.values(SectionA.I18N.ru);
const rows = A4.pseudoOverflow(labels, 340, 7);
for (const r of rows) console.log((r.overflow ? 'OVERFLOW ' : 'ok ') + r.estPx + 'px ' + r.pseudo);
process.exit(lint.ok ? 0 : 1);
