'use strict';
/* П23PW232: видимое ожидание распаковки переносной копии (P3
 * контроля качества 09:14 CET 23 Dec 2026). Ожидание мьютекса
 * распаковки длилось до 600 секунд в полностью тихом режиме, а
 * готовое сообщение MsgPortableExtractBusy на трёх языках нигде
 * не показывалось: покупатель на медленном диске, кликнувший
 * второй раз, до десяти минут не видел ничего. Ремонт: после
 * 10 секунд ожидания сообщение показывается поименно и повторяется
 * каждые 120 секунд, текст честно называет автоматическое
 * продолжение без повторного запуска, ожидание после сообщения
 * продолжается, а не абортится. Полный проход тихих ожиданий:
 * остальные Sleep переносной копии поименно — ожидание живого
 * relaunch-экземпляра (окно приложения видно) и уборка до пяти
 * попыток по 500 мс; ожидание OTA в установщике ограничено
 * дедлайном 20 секунд и пишется в журнал попытки. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const SRC = path.join(__dirname, '..');
const ROOT = path.join(SRC, '..');

const SHOW = 'MessageBox MB_OK|MB_ICONINFORMATION "$(MsgPortableExtractBusy)"';
const THRESHOLDS = [10, 130, 250, 370, 490];

function checkPortableWait(portable, installer) {
  const problems = [];
  // Сообщение на трёх языках, текст не врёт про повторный запуск.
  const honest = {
    1033: 'continue automatically',
    1049: 'продолжится автоматически',
    1058: 'продовжиться автоматично',
  };
  for (const lang of [1033, 1049, 1058]) {
    const line = portable
      .split(/\r?\n/)
      .find((l) => l.startsWith(`LangString MsgPortableExtractBusy ${lang} `));
    if (!line) {
      problems.push(`MsgPortableExtractBusy нет на языке ${lang}`);
    } else if (!line.includes(honest[lang])) {
      problems.push(`MsgPortableExtractBusy ${lang} не называет автоматическое продолжение`);
    }
  }
  const busyLines = portable
    .split(/\r?\n/)
    .filter((l) => l.startsWith('LangString MsgPortableExtractBusy '))
    .join('\n');
  if (/and run it again|запустите ещё раз|запустіть ще раз/.test(busyLines)) {
    problems.push('текст ожидания по-прежнему велит запускать ещё раз');
  }
  // Показ внутри цикла ожидания мьютекса, не где-то ещё.
  const waitAt = portable.indexOf('extract_mutex_wait:');
  const doneAt = portable.indexOf('extract_mutex_done:');
  const loop = waitAt >= 0 && doneAt > waitAt ? portable.slice(waitAt, doneAt) : '';
  if (!loop) problems.push('цикл ожидания мьютекса распаковки не найден');
  if (!loop.includes(SHOW)) {
    problems.push('сообщение ожидания не показывается в цикле ожидания мьютекса');
  }
  for (const t of THRESHOLDS) {
    if (!loop.includes(`$ExtractMutexTryZHH == ${t}`)) {
      problems.push(`порога показа ожидания ${t} секунд нет`);
    }
  }
  if (!loop.includes('fv_portable_mutex_wait_visible')) {
    problems.push('показ ожидания не пишется в лог поименно');
  }
  // После сообщения ожидание продолжается, а не абортится, и
  // прежнее продолжение без замка после 600 секунд сохранено.
  const showAt = loop.indexOf(SHOW);
  const gotoAt = showAt >= 0 ? loop.indexOf('Goto extract_mutex_wait', showAt) : -1;
  const afterShow = showAt >= 0 && gotoAt > showAt ? loop.slice(showAt, gotoAt) : '';
  if (/Abort/.test(afterShow)) {
    problems.push('показ сообщения ожидания кончается Abort вместо продолжения');
  }
  if (!loop.includes('Sleep 1000') || !loop.includes('Goto extract_mutex_wait')) {
    problems.push('цикл ожидания после сообщения не продолжается');
  }
  if (!loop.includes('fv_portable_mutex_timeout')) {
    problems.push('продолжение без замка после 600 секунд потеряно');
  }
  // Полный проход тихих ожиданий переносной копии поименно.
  const sleeps = [...portable.matchAll(/^\s*Sleep (\d+)\s*$/gm)].map((m) => m[1]);
  if (JSON.stringify(sleeps) !== JSON.stringify(['1000', '2000', '500'])) {
    problems.push(`неучтённое тихое ожидание в portable.nsi: Sleep ${sleeps.join(', ')}`);
  }
  if (!portable.includes('$RelaunchWaitTry > 43200')) {
    problems.push('предел ожидания relaunch-экземпляра потерян');
  }
  if (!portable.includes('$ExtractTry < 5')) {
    problems.push('предел попыток уборки распаковки потерян');
  }
  // Ожидание OTA в установщике ограничено дедлайном поименно.
  if (!installer.includes('$6 < 20000')) {
    problems.push('дедлайн ожидания закрытия при OTA в установщике потерян');
  }
  return problems;
}

function readTrees() {
  return {
    portable: fs.readFileSync(path.join(ROOT, 'portable.nsi'), 'utf8'),
    installer: fs.readFileSync(path.join(ROOT, 'installer.nsi'), 'utf8'),
  };
}

test('П23PW232: ожидание распаковки переносной копии видно покупателю поименно', () => {
  const { portable, installer } = readTrees();
  assert.deepEqual(checkPortableWait(portable, installer), []);
});

test('П23PW232 seeded: снятие показа, порога и честного текста краснеет поименно', () => {
  const { portable, installer } = readTrees();
  const noShow = portable.replace(SHOW, '; seeded: показ снят');
  assert.ok(
    checkPortableWait(noShow, installer).some((p) => p.includes('не показывается')),
    'seeded снятие показа сообщения не покраснело',
  );
  const lateShow = portable.replace('$ExtractMutexTryZHH == 10', '$ExtractMutexTryZHH == 600');
  assert.ok(
    checkPortableWait(lateShow, installer).some((p) => p.includes('порога показа ожидания 10')),
    'seeded перенос первого показа на 600 секунд не покраснел',
  );
  const lyingText = portable.replace('продолжится автоматически', 'запустите ещё раз');
  assert.ok(
    checkPortableWait(lyingText, installer).some((p) => p.includes('велит запускать')),
    'seeded лживый текст про повторный запуск не покраснел',
  );
  const extraSleep = portable.replace('Sleep 500', 'Sleep 500\n    Sleep 30000');
  assert.ok(
    checkPortableWait(extraSleep, installer).some((p) => p.includes('неучтённое тихое ожидание')),
    'seeded новое тихое ожидание не покраснело',
  );
});
