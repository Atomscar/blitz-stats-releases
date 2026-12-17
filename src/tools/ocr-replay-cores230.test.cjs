// ocr-replay-cores230.test.cjs — headroom-распил 13 Dec 2026:
// ocr-utility.js 600->546 (ocr-utility-core.js: валидация пути/
// ячейки, sliceSafe/safeField/clampConfidence), replay-source230.js
// 599->438 (replay-source-core230.js: хелперы/скраб, кандидаты и
// детект папки реплеев), ocr-scout.js 595->439 (ocr-scout-core.js:
// safeGet, OCR_PARAMS, ROI/letterbox/геометрия ростера). Блоки
// перенесены дословно, семантика IL не менялась; API родителей и
// порядок ключей прежние, реэкспорт — те же ссылки (===).
// Запуск: node --test tools/ocr-replay-cores230.test.cjs
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const Util = require('../ocr-utility.js');
const UtilCore = require('../ocr-utility-core.js');
const Scout = require('../ocr-scout.js');
const ScoutCore = require('../ocr-scout-core.js');
const RS = require('../replay-source230.js');
const RSCore = require('../replay-source-core230.js');

test('API родителей прежний: ключи и порядок', () => {
  assert.deepEqual(Object.keys(Util), [
    'recognize',
    'recognizeText',
    'warmup',
    'enqueue',
    'cancel',
    'coalesce',
    'ocrWorkerPath',
    'disposeWorker',
    'consensus', // ПО1-230: консенсус 2-из-3 + pixel-diff ROI
    'ppOcr', // ПО1-230 волна: проба моделей/замер/консенсус (ppocr230.js)
  ]);
  assert.deepEqual(Object.keys(Scout), [
    'rosterGeometry',
    'rosterGeometryRelative',
    'validateRelativeRoi',
    'contentRect',
    'validateFrameAspect',
    'roiToPixels',
    'orderRosterNames',
    'parseRosterLines',
    'OCR_PARAMS',
    'cleanNickname',
    'isPlausibleNickname',
    'resolveNicknames',
    'teamStrength',
    'scanBattleScreenshot',
  ]);
  assert.deepEqual(Object.keys(RS), [
    'candidateReplayDirs',
    'detectReplayDir',
    'collectReplayPaths',
    'collectReplayPathsAsync', // П23S-BD04
    'normalizeWinReplayPath', // П23S-BD06
    'replayPathHasAds', // П23S-BD06
    'MAX_DROP_DEPTH', // П23S-BD08
    'contentHash',
    'battleKeys',
    'archiveRecord',
    'mergeArchive',
    'archiveByDay',
    'recordQuarantine',
    'classifyParseError',
    'metaStub',
    'parseBatch',
    'MAX_DROP_FILES',
    'scrubSecretText',
    'safeReplayBaseName', // фаза31: используется replay-worker/import/stream
    'canonTankId', // фаза31: используется main/period-tanks/widget-sync
  ]);
});

test('реэкспорт из ядер — те же ссылки (===)', () => {
  for (const k of [
    'rosterGeometryRelative',
    'validateRelativeRoi',
    'contentRect',
    'validateFrameAspect',
    'roiToPixels',
    'OCR_PARAMS',
  ]) {
    assert.equal(Scout[k], ScoutCore[k], k);
  }
  for (const k of ['candidateReplayDirs', 'detectReplayDir', 'scrubSecretText']) {
    assert.equal(RS[k], RSCore[k], k);
  }
  assert.equal(Object.isFrozen(Scout.OCR_PARAMS), true);
});

test('ядра: известные значения OCR-валидации и ROI', () => {
  // Ф31: вне 0..100 — битое значение null, не кламп в максимум (DM04-230).
  assert.equal(UtilCore.clampConfidence(9999), null);
  assert.equal(UtilCore.clampConfidence(-500), null);
  assert.equal(UtilCore.clampConfidence(100), 100);
  assert.equal(UtilCore.clampConfidence(0), 0);
  assert.equal(UtilCore.clampConfidence(Number.NaN), null);
  assert.deepEqual(UtilCore.validCell({ x: 10, y: 20, w: 300, h: 40 }), {
    left: 10,
    top: 20,
    width: 300,
    height: 40,
  });
  assert.equal(UtilCore.validCell({ x: 0, y: 0, w: 16384, h: 16384 }), null);
  assert.throws(() => UtilCore.validatedImagePath({}), /нет imagePath/);
  assert.deepEqual(Scout.roiToPixels({ x: 0.02, y: 0.18, w: 0.44, h: 0.09 }, 1920, 1080), {
    x: 38,
    y: 194,
    w: 845,
    h: 97,
  });
  assert.equal(Scout.rosterGeometry(1920, 1080, false).length, 7);
});

test('ядро реплеев: детект папок и dedupe прежние', () => {
  const env = { USERPROFILE: 'C:\\Users\\Player' };
  const dirs = RS.candidateReplayDirs({ env });
  assert.equal(dirs[0], 'C:\\Users\\Player\\Documents\\World of Tanks Blitz\\replays');
  const fakeFs = {
    readdirSync: () => [{ name: 'a.wotbreplay', isFile: () => true }],
  };
  const found = RS.detectReplayDir({ candidates: ['C:\\replays'], fs: fakeFs });
  assert.equal(found.dir, 'C:\\replays');
  assert.equal(found.replayCount, 1);
  const rec = { arenaId: 12345, hash: 'a'.repeat(64), ts: 1733000000000, tankId: 7 };
  const merged = RS.mergeArchive([], [{ entry: rec }, { entry: { ...rec } }]);
  assert.equal(merged.added, 1);
  assert.equal(merged.skipped, 1);
  assert.equal(merged.archive.length, 1);
});

test('регистрация: ядро перед родителем в build.files/asar/startup', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  const files = pkg.build.files;
  const ordering = fs.readFileSync(path.join(ROOT, 'asar-ordering.txt'), 'utf8').split(/\r?\n/);
  const startup = fs.readFileSync(path.join(ROOT, 'startup230.js'), 'utf8');
  const pairs = [
    ['ocr-utility-core.js', 'ocr-utility.js'],
    ['replay-source-core230.js', 'replay-source230.js'],
    ['ocr-scout-core.js', 'ocr-scout.js'],
  ];
  for (const [core, parent] of pairs) {
    assert.ok(files.indexOf(core) >= 0 && files.indexOf(core) < files.indexOf(parent), core);
    assert.ok(
      ordering.indexOf(core) >= 0 && ordering.indexOf(core) < ordering.indexOf(parent),
      core,
    );
    assert.ok(startup.indexOf("'" + core + "'") < startup.indexOf("'" + parent + "'"), core);
  }
  // replay-воркер вне asar требует родителя, родитель — ядро:
  // ядро обязано быть в asarUnpack перед родителем.
  const unpack = pkg.build.asarUnpack;
  assert.ok(
    unpack.indexOf('replay-source-core230.js') >= 0 &&
      unpack.indexOf('replay-source-core230.js') < unpack.indexOf('replay-source230.js'),
  );
});

test('владелец 13 Dec 15:32: скаут убран, авто-OCR сам, кольца не пустые', () => {
  const html = fs.readFileSync(path.join(ROOT, 'renderer/index.html'), 'utf8');
  const main = fs.readFileSync(path.join(ROOT, 'main.js'), 'utf8');
  // Нет ручного выбора файла как пути и обещания статистики соперников.
  assert.ok(!html.includes('btnScoutBattle') && !html.includes('scoutPickImage'));
  assert.ok(!html.includes('статистику 14 игроков') && !html.includes('экран загрузки боя 7'));
  assert.ok(!main.includes('fetchScoutStats') && !main.includes('exactNicknameLookup'));
  // Ф31: scout IPC без потребителя убран целиком (П26EE-UH03), канала в main нет.
  assert.ok(!main.includes('scout-pick-image'));
  assert.match(main, /reason: 'fair-play-disabled'/);
  // Легальный авто-путь: приложение само снимает экран результатов.
  assert.ok(html.includes('Авто-OCR результатов боя'));
  assert.ok(html.includes('файл выбирать не нужно'));
  assert.ok(html.includes('статистики соперников по экрану загрузки и живых подсказок в бою нет'));
  // Ф31: переключатель сохраняет оптимистично (saveSettingsOptimistic), проводка жива.
  assert.match(html, /bao\.onclick[\s\S]{0,300}saveSettingsOptimistic\(\{ocrResultPopup:/);
  // Кольца сессии при 2 боях: 0/2 — точка, 1/2 — полудуга, 2/2 — полная,
  // нет данных — кольца нет (не пустой трек).
  const src = html.slice(
    html.indexOf('function pctRingHtml('),
    html.indexOf('function winrateRingHtml'),
  );
  // Тест: извлечение функции из index.html через vm, без new Function.
  // Ф31: pctRingHtml теперь зовёт ringAnimCls — harness даёт её заглушку.
  const pctRingHtml = vm.compileFunction(
    'let pctRingSeq = 0; const ringAnimCls = () => "";' + src + '; return pctRingHtml;',
    ['escHtml', 'pct'],
  )(
    (x) => String(x),
    (v) => v + '%',
  );
  assert.equal(pctRingHtml(null, '#5aa2ff', 'Винрейт сессии', 52), '');
  assert.equal(pctRingHtml(undefined, '#5aa2ff', 'Винрейт сессии', 52), '');
  // Ф31: ровно 0 — без точки-маркера (П26EB-230), трек кольца на месте.
  const zero = pctRingHtml(0, '#e5484d', 'Винрейт сессии', 52);
  assert.ok(zero.includes('pct-ring-track') && !zero.includes('cy="6"'));
  const half = pctRingHtml(50, '#2fbf71', 'Винрейт сессии', 52);
  assert.match(half, /pct-ring-val/);
  assert.ok(!half.includes('cy="6"'));
  assert.match(pctRingHtml(100, '#2fbf71', 'Винрейт сессии', 52), /stroke-dashoffset="0\.00"/); // Ф31: off.toFixed(2)
});
