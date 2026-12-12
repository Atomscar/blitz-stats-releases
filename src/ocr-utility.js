// Blitz Stats — OCR в utilityProcess (2.2.8, п.67).
// Отдельный процесс Electron: падение tesseract не роняет main.
// ВАЖНО (2.3.0): в поставку едут только LSTM-варианты tesseract-core
// (build.files исключения) — OEM legacy здесь включать нельзя.
// Протокол: {id,type:'recognize',imagePath,geometry,langPath} ->
// {id,ok,result:{names}} | {id,ok:false,error}. Порядок имён —
// 7 своих, потом 7 чужих (контракт resolveNicknames в ocr-scout.js).
// ПОКР230: сообщения обрабатываются строго последовательно (очередь),
// иначе два recognize гоняют setParameters одного воркера; у каждого
// запроса таймаут; geometry капится 7 строками, ячейки валидируются;
// langPath не «первый навсегда» — при смене воркер пересоздаётся.

const { strictNum } = require('./strict-num230.js');

const OCR_TIMEOUT_MS = 120000;
let workerPromise = null;
let workerLangPath = null;

function getWorker(langPath) {
  const wanted = typeof langPath === 'string' && langPath ? langPath : __dirname;
  if (workerPromise && workerLangPath !== wanted) {
    const old = workerPromise;
    workerPromise = null;
    workerLangPath = null;
    old
      .then((w) => (w && w.terminate ? w.terminate() : null))
      .catch(() => {
        /* старый воркер уже мёртв */
      });
  }
  if (!workerPromise) {
    workerLangPath = wanted;
    workerPromise = (async () => {
      const Tesseract = require('tesseract.js');
      return Tesseract.createWorker(['rus', 'eng'], undefined, {
        langPath: wanted,
        cacheMethod: 'none',
        gzip: false,
        errorHandler: (err) => {
          // Ошибки tesseract — в stderr воркера (main пишет их в
          // диагностику), а не в тишину.
          try {
            console.error('[ocr-utility] tesseract: ' + ((err && err.message) || err));
          } catch (_e) {
            /* stderr недоступен */
          }
        },
      });
    })().catch((e) => {
      workerPromise = null;
      workerLangPath = null;
      throw e;
    });
  }
  return workerPromise;
}

const MAX_CELL_COORD = 16384;
function validCell(cell) {
  if (!cell || typeof cell !== 'object') return null;
  const x = strictNum(cell.x);
  const y = strictNum(cell.y);
  const w = strictNum(cell.w);
  const h = strictNum(cell.h);
  if (x == null || y == null || w == null || h == null) return null;
  if (x < 0 || y < 0 || w <= 0 || h <= 0) return null;
  if (x > MAX_CELL_COORD || y > MAX_CELL_COORD || w > MAX_CELL_COORD || h > MAX_CELL_COORD)
    return null;
  const width = Math.round(w);
  const height = Math.round(h);
  // Ячейка, округлившаяся в ноль (w=0.4), tesseract не нужна.
  if (width < 1 || height < 1) return null;
  return {
    left: Math.round(x),
    top: Math.round(y),
    width: width,
    height: height,
  };
}

async function recognize(msg) {
  const OcrScout = require('./ocr-scout.js');
  if (!msg || typeof msg.imagePath !== 'string' || !msg.imagePath) {
    throw new Error('ocr: нет imagePath');
  }
  const worker = await getWorker(msg.langPath);
  try {
    if (worker.setParameters) await worker.setParameters(OcrScout.OCR_PARAMS);
  } catch (_e) {
    /* параметры — best effort, как в main */
  }
  const leftNames = [];
  const rightNames = [];
  const geometry = Array.isArray(msg.geometry) ? msg.geometry.slice(0, 7) : [];
  for (const row of geometry) {
    for (const side of ['left', 'right']) {
      const rect = validCell(row && row[side]);
      if (!rect) {
        (side === 'left' ? leftNames : rightNames).push('');
        continue;
      }
      // Ошибка одной ячейки не хоронит остальные 13 имён.
      try {
        const r = await worker.recognize(msg.imagePath, { rectangle: rect });
        const line =
          String(r?.data?.text || '')
            .split('\n')
            .map((s) => s.trim())
            .filter(Boolean)[0] || '';
        (side === 'left' ? leftNames : rightNames).push(line);
      } catch (_e) {
        (side === 'left' ? leftNames : rightNames).push('');
      }
    }
  }
  return { names: OcrScout.orderRosterNames(leftNames, rightNames) };
}

// 2.2.8 (п.152): полный текст экрана результатов (rus+eng, без белого
// списка ников — нужны кириллические подписи «Урон/Опыт/Кредиты»).
async function recognizeText(msg) {
  if (!msg || typeof msg.imagePath !== 'string' || !msg.imagePath) {
    throw new Error('ocr: нет imagePath');
  }
  const worker = await getWorker(msg.langPath);
  try {
    if (worker.setParameters)
      await worker.setParameters({
        tessedit_pageseg_mode: '6',
        tessedit_char_whitelist: '',
        preserve_interword_spaces: '1',
      });
  } catch (e) {
    /* параметры — best effort; текст всё равно читаем */
    void e;
  }
  const r = await worker.recognize(msg.imagePath);
  const full = String(r?.data?.text || '');
  // Обрезка честно помечается, а не молча теряет хвост экрана.
  return { text: full.slice(0, 20000), truncated: full.length > 20000 };
}

// Последовательная очередь: следующее сообщение стартует только после
// завершения предыдущего (setParameters/recognize одного воркера не
// гоняются). Таймаут отвечает вызывающему, но очередь ждёт реальное
// завершение работы воркера.
let queue = Promise.resolve();
function enqueue(task) {
  const run = queue.then(task, task);
  queue = run.then(
    () => {},
    () => {},
  );
  return run;
}
function withTimeout(promise, ms) {
  let timer = null;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error('ocr timeout')), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

if (process.parentPort) {
  process.parentPort.on('message', (event) => {
    const msg = event?.data;
    if (!msg || (msg.type !== 'recognize' && msg.type !== 'recognize-text') || msg.id == null) {
      // Неизвестный тип/нет id — честный error-reply, а не тишина
      // (вызывающий не висит до таймаута).
      try {
        process.parentPort.postMessage({
          id: msg && msg.id != null ? msg.id : null,
          ok: false,
          error: 'ocr: неизвестный тип сообщения',
        });
      } catch (_e) {
        /* родитель уже закрыл порт */
      }
      return;
    }
    const work = enqueue(() =>
      msg.type === 'recognize-text' ? recognizeText(msg) : recognize(msg),
    );
    withTimeout(work, OCR_TIMEOUT_MS)
      .then((result) => {
        process.parentPort.postMessage({ id: msg.id, ok: true, result: result });
      })
      .catch((e) => {
        process.parentPort.postMessage({
          id: msg.id,
          ok: false,
          error: String(e?.message || e),
        });
      });
  });
}
// Экспорты тоже идут через очередь: прямой вызов не гоняет
// setParameters/recognize одного воркера с сообщениями parentPort.
module.exports = {
  recognize: (msg) => enqueue(() => recognize(msg)),
  recognizeText: (msg) => enqueue(() => recognizeText(msg)),
  enqueue: enqueue,
};
