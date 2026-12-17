// Blitz Stats 2.3.0 — вход воркера tesseract.js с алиасом ядра.
//
// Почему этот файл существует (найдено proof-прогоном 13 Dec 2026):
// tesseract.js v7 worker-script вызывает adapter.getCore(lstmOnly,
// corePath, res), а node-вариант getCore ждёт OEM-число и проверяет
// [OEM.DEFAULT, OEM.LSTM_ONLY].includes(oem). Boolean true в список
// не входит, поэтому в Node/Electron всегда грузится legacy-ядро
// tesseract-core(-simd|-relaxedsimd), которое из поставки исключено
// (build.files) — OCR падал с «Cannot find module
// tesseract.js-core/tesseract-core-relaxedsimd» и экран результатов
// не распознавался вообще. Здесь legacy-имена ядер честно
// перенаправляются на поставляемые LSTM-варианты того же SIMD-класса;
// OEM при создании воркера задаётся LSTM_ONLY (1) в ocr-utility.js.
//
// Запуск — только как worker_threads Worker: tesseract.js spawnWorker
// делает new Worker(workerPath), ocr-utility.js передаёт этот файл
// как workerPath. В воркере parentPort есть всегда, и worker-script
// tesseract сразу зовёт parentPort.on('message'). Require из
// главного потока (minify-stage тест грузит все модули, диагностика)
// воркером не является: без guard он падал на null.on внутри
// tesseract и заодно патчил Module._resolveFilename на весь процесс.
// Поэтому алиас и загрузка worker-script — только при parentPort,
// как replay-worker230.js экспортирует обработчики без воркера.

const { parentPort } = require('node:worker_threads');

if (parentPort) {
  const Module = require('node:module');

  const LEGACY_CORE_RE =
    /^(?:.*[\\/])?tesseract\.js-core[\\/](tesseract-core(?:-simd|-relaxedsimd)?)(?:\.js)?$/i; // JR09
  const origResolve = Module._resolveFilename;
  Module._resolveFilename = function resolveWithLstmAlias(request, ...rest) {
    const m = typeof request === 'string' ? LEGACY_CORE_RE.exec(request) : null;
    const mapped = m ? 'tesseract.js-core/' + m[1].toLowerCase() + '-lstm' : request;
    return origResolve.call(this, mapped, ...rest);
  };

  require('tesseract.js/src/worker-script/node/index.js');
}
