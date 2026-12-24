'use strict';
/* П23DI234 (QC 18:09): объявление бюджета sniff стояло внутри
 * комментария — переименованный пакет не распознавался, ошибка
 * молча глоталась; виртуальный пакет одновременно «импортирован» и
 * «пропущен без пути». Сторож: объявление отдельной строкой, в
 * комментарии объявлений нет, виртуальные пакеты исключены. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const SectionA = require('../section-a.js');

function check(text) {
  assert.ok(
    /^\s*var __sniffBudgetWD = 64 \* 1024 \* 1024;/m.test(text),
    'бюджет sniff не объявлен отдельной строкой',
  );
  for (const line of text.split('\n')) {
    const comment = line.indexOf('//');
    if (comment >= 0)
      assert.ok(
        !/\b(var|let|const)\s+__\w+\s*=/.test(line.slice(comment)),
        'объявление внутри комментария: ' + line.trim().slice(0, 80),
      );
  }
  assert.ok(
    text.includes('jsonFiles.indexOf(f) === -1'),
    'виртуальные пакеты не исключены из «пропущено без пути»',
  );
}

test('П23DI234: бюджет sniff объявлен, виртуальный пакет без противоречия', () => {
  const text = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'drop-import230.js'), 'utf8');
  check(text);
  assert.throws(() => check(text.replace('var __sniffBudgetWD', '// var __sniffBudgetWD')));
  assert.throws(() => check(text.replace('jsonFiles.indexOf(f) === -1', 'true')));
});

/* П24AV (QC 24 Dec 2026 09:24): частичный успех перетаскивания стёрт
 * общим отказом — сбой второй пачки реплеев прятал применённый пакет
 * и добавленные бои, сбой лицензии отменял реплеи набора и давал
 * фразу про реплеи. Пробы исполняют настоящий модуль. */
async function runDrop(files, overrides) {
  const code = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'drop-import230.js'), 'utf8');
  const handlers = {};
  const calls = { importStats: 0, importLicense: 0, replayBatches: [] };
  const blitz = {
    pathForFile: (f) => '/drop/' + f.name,
    importStats: async () => {
      calls.importStats++;
      return { ok: true };
    },
    importLicense: async () => {
      calls.importLicense++;
      return { ok: true, message: 'ok' };
    },
    importReplaysPaths: async (paths) => {
      calls.replayBatches.push(paths.length);
      return { added: 3, skipped: 0, quarantined: 0, failed: 0, ignored: 0, truncatedDirs: 0 };
    },
  };
  if (overrides) overrides(blitz, calls);
  const ctx = {
    console,
    setTimeout,
    clearTimeout,
    updateMsg: '',
    tr: (k, ru) => (SectionA.I18N.ru[k] != null ? SectionA.I18N.ru[k] : ru),
    load: () => {},
    noteSwallowedError: () => {},
    announceLive: () => {},
    readImportFileText: async () =>
      '{"exportedAt":"2026-12-01","account":{"nickname":"Nick","region":"eu"}}',
    askDestructive: async () => true,
    fmtDateOnly: () => '01.12.2026',
    document: {
      body: { classList: { add() {}, remove() {} }, appendChild() {} },
      querySelectorAll: () => [],
      getElementById: () => null,
      createElement: () => ({ style: {}, setAttribute() {} }),
    },
  };
  if (overrides?.load) ctx.load = overrides.load;
  ctx.window = {
    addEventListener: (type, fn) => {
      if (!handlers[type]) handlers[type] = [];
      handlers[type].push(fn);
    },
    blitz,
    confirm: () => true,
    P1Features: { parseJsonBom: (t) => JSON.parse(t.replace(/^\uFEFF/, '')) },
  };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(code, ctx);
  const dropHandlers = handlers.drop || [];
  await dropHandlers[dropHandlers.length - 1]({
    preventDefault() {},
    target: null,
    dataTransfer: { types: ['Files'], files },
  });
  return { msg: ctx.updateMsg, calls };
}

function replayFiles(n) {
  const files = [{ name: 'pack.json', size: 10 }];
  for (let i = 0; i < n; i++) files.push({ name: 'r' + i + '.wotbreplay', size: 10 });
  return files;
}

test('П24AV: сбой второй пачки не прячет пакет и добавленные бои, третья пачка идёт', async () => {
  // Точный сценарий QC: пакет + 201 реплей, первая пачка добавила 5.
  const qc = await runDrop(replayFiles(201), (blitz, calls) => {
    let n = 0;
    blitz.importReplaysPaths = async (paths) => {
      calls.replayBatches.push(paths.length);
      n++;
      if (n === 2) throw new Error('IPC timeout');
      return { added: 5, skipped: 1, quarantined: 0, failed: 0, ignored: 0, truncatedDirs: 0 };
    };
  });
  assert.equal(qc.calls.importStats, 1, 'пакет применён');
  assert.deepEqual(qc.calls.replayBatches, [200, 1]);
  assert.match(qc.msg, /pack\.json: импортирован/, 'применённый пакет назван поименно');
  assert.match(qc.msg, /добавлено 5/, 'сохранённые бои названы числом');
  assert.match(qc.msg, /Не обработано пачек реплеев: 1/, 'упавшая пачка названа');
  assert.match(qc.msg, /IPC timeout/, 'причина сбоя пачки названа');

  // Полный проход класса: упавшая средняя пачка не отменяет следующую.
  const mid = await runDrop(replayFiles(401), (blitz, calls) => {
    let n = 0;
    blitz.importReplaysPaths = async (paths) => {
      calls.replayBatches.push(paths.length);
      n++;
      if (n === 2) throw new Error('IPC timeout');
      return {
        added: n === 1 ? 5 : 2,
        skipped: 0,
        quarantined: 0,
        failed: 0,
        ignored: 0,
        truncatedDirs: 0,
      };
    };
  });
  assert.deepEqual(mid.calls.replayBatches, [200, 200, 1], 'третья пачка обработана');
  assert.match(mid.msg, /pack\.json: импортирован/);
  assert.match(mid.msg, /добавлено 7/, 'счётчики завершённых пачек суммированы');
  assert.match(mid.msg, /Не обработано пачек реплеев: 1/);
});

test('П24AV: сбой лицензии не отменяет реплеи и не прячет пакет', async () => {
  const out = await runDrop(
    [
      { name: 'pack.json', size: 10 },
      { name: 'lic.blitz-license', size: 10 },
      { name: 'r0.wotbreplay', size: 10 },
    ],
    (blitz, calls) => {
      blitz.importLicense = async () => {
        calls.importLicense++;
        throw new Error('license IPC down');
      };
    },
  );
  assert.equal(out.calls.importStats, 1, 'пакет применён');
  assert.equal(out.calls.importLicense, 1);
  assert.deepEqual(out.calls.replayBatches, [1], 'реплеи набора обработаны отдельно');
  assert.match(out.msg, /pack\.json: импортирован/, 'применённый пакет назван поименно');
  assert.match(out.msg, /Лицензия: импорт отклонён: license IPC down/, 'сбой лицензии назван');
  assert.match(out.msg, /добавлено 3/, 'добавленные реплеи названы числом');
  assert.doesNotMatch(out.msg, /перетащенных реплеев не удался/, 'фраза не винит реплеи');
});

test('П24AV: общий отказ после применённого дописывает пакет, лицензию и счётчики', async () => {
  let loads = 0;
  const overrides = (blitz, calls) => {
    blitz.importLicense = async () => {
      calls.importLicense++;
      return { ok: true, message: 'восстановлена из резервной копии.' };
    };
  };
  overrides.load = () => {
    loads++;
    if (loads === 1) throw new Error('render down');
  };
  const out = await runDrop(
    [
      { name: 'pack.json', size: 10 },
      { name: 'lic.blitz-license', size: 10 },
      { name: 'r0.wotbreplay', size: 10 },
    ],
    overrides,
  );
  assert.match(out.msg, /Импорт перетащенных файлов не удался: render down/);
  assert.match(out.msg, /pack\.json: импортирован/, 'пакет дописан в итог отказа');
  assert.match(out.msg, /Лицензия: восстановлена/, 'лицензия дописана в итог отказа');
  assert.match(out.msg, /добавлено 3/, 'счётчики пачек дописаны в итог отказа');
});
