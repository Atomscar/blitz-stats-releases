// Blitz Stats — OCR в utilityProcess (2.2.8, п.67).
// Отдельный процесс Electron: падение tesseract не роняет main.
// Протокол: {id,type:'recognize',imagePath,geometry,langPath} ->
// {id,ok,result:{names}} | {id,ok:false,error}. Порядок имён —
// 7 своих, потом 7 чужих (контракт resolveNicknames в ocr-scout.js).

let workerPromise = null;
function getWorker(langPath) {
  if (!workerPromise) {
    workerPromise = (async () => {
      const Tesseract = require('tesseract.js');
      return Tesseract.createWorker(['rus', 'eng'], undefined, {
        langPath: langPath || __dirname,
        cacheMethod: 'none',
        gzip: false,
        errorHandler: () => {},
      });
    })().catch((e) => {
      workerPromise = null;
      throw e;
    });
  }
  return workerPromise;
}

async function recognize(msg) {
  const OcrScout = require('./ocr-scout.js');
  const worker = await getWorker(msg.langPath);
  try {
    if (worker.setParameters) await worker.setParameters(OcrScout.OCR_PARAMS);
  } catch (_e) {
    /* параметры — best effort, как в main */
  }
  const leftNames = [];
  const rightNames = [];
  for (const row of msg.geometry || []) {
    for (const side of ['left', 'right']) {
      const cell = row[side];
      const r = await worker.recognize(msg.imagePath, {
        rectangle: { left: cell.x, top: cell.y, width: cell.w, height: cell.h },
      });
      const line =
        String(r?.data?.text || '')
          .split('\n')
          .map((s) => s.trim())
          .filter(Boolean)[0] || '';
      (side === 'left' ? leftNames : rightNames).push(line);
    }
  }
  return { names: OcrScout.orderRosterNames(leftNames, rightNames) };
}

// 2.2.8 (п.152): полный текст экрана результатов (rus+eng, без белого
// списка ников — нужны кириллические подписи «Урон/Опыт/Кредиты»).
async function recognizeText(msg) {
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
  return { text: String(r?.data?.text || '').slice(0, 20000) };
}

if (process.parentPort) {
  process.parentPort.on('message', async (event) => {
    const msg = event?.data;
    if (msg?.type !== 'recognize' && msg?.type !== 'recognize-text') return;
    try {
      const result =
        msg.type === 'recognize-text' ? await recognizeText(msg) : await recognize(msg);
      process.parentPort.postMessage({ id: msg.id, ok: true, result: result });
    } catch (e) {
      process.parentPort.postMessage({
        id: msg.id,
        ok: false,
        error: String(e?.message || e),
      });
    }
  });
}
module.exports = { recognize: recognize, recognizeText: recognizeText };
