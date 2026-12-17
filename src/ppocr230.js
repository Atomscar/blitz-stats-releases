// ppocr230.js — ПО1/ПРОДУКТ A (2.3.0): PP-OCR (eslav) честно.
// Моделей в дереве нет и фейковый движок не изображается: probe()
// проверяет реальные файлы моделей (det/rec/dict) и возвращает
// состояние «не установлена» с причиной, пока владелец/ПК не положит
// проверенные по лицензии модели в assets/ppocr. Скорость — только
// измерение measureEngine() на реальном движке (медиана/p95 по
// прогонам), оценок «примерно» здесь нет. Когда движок появится, его
// поля сливаются с Tesseract консенсусом 2-из-3 (ocr-consensus230):
// спор движков = low confidence, не выдуманное среднее.
const fs = require('node:fs');
const path = require('node:path');
const Consensus = require('./ocr-consensus230.js');

const MODEL_FILES = ['det.onnx', 'rec.onnx', 'dict.txt'];
// CI06-230: минимальный правдоподобный размер: оборванная загрузка,
// заглушка в 1 байт и чужой файл не считаются установленной моделью.
// Реальные PP-OCR det/rec — мегабайты, словарь eslav — килобайты.
const MODEL_MIN_BYTES = { 'det.onnx': 100000, 'rec.onnx': 100000, 'dict.txt': 100 };
// П23BN-FS4: верхний кап и чтение только головы: файл-заглушка в сотни
// мегабайт не грузится в память целиком при probe (реальные модели —
// мегабайты, словарь — килобайты; кап с большим запасом).
const MODEL_MAX_BYTES = {
  'det.onnx': 256 * 1024 * 1024,
  'rec.onnx': 256 * 1024 * 1024,
  'dict.txt': 16 * 1024 * 1024,
};
const MODEL_HEAD_BYTES = 4096;
// П26DX-230 (TL07): словарь проверяется целиком (кап 16 МБ), ONNX —
// голова и хвост: битый хвост за головой 4096 не «установленная модель».
function readModelBytes(f, filePath, size, name) {
  if (typeof f.openSync !== 'function' || typeof f.readSync !== 'function') return null;
  const fd = f.openSync(filePath, 'r');
  try {
    if (name === 'dict.txt') {
      const buf = Buffer.alloc(Math.min(size, MODEL_MAX_BYTES[name]));
      const n = f.readSync(fd, buf, 0, buf.length, 0);
      return buf.subarray(0, Math.max(0, n));
    }
    const head = Buffer.alloc(MODEL_HEAD_BYTES);
    const hn = f.readSync(fd, head, 0, MODEL_HEAD_BYTES, 0);
    const tail = Buffer.alloc(MODEL_HEAD_BYTES);
    const tn = f.readSync(fd, tail, 0, MODEL_HEAD_BYTES, Math.max(0, size - MODEL_HEAD_BYTES));
    return { head: head.subarray(0, Math.max(0, hn)), tail: tail.subarray(0, Math.max(0, tn)) };
  } finally {
    if (typeof f.closeSync === 'function') f.closeSync(fd);
  }
}

// П25CE-OT02: минимальная сигнатура формата, а не «первые байты не
// нули»: ONNX — protobuf ModelProto (поле 1 ir_version varint 1..20,
// следом известное поле ModelProto), словарь — текстовые строки без
// управляющих байтов. Файлы из одной буквы размером с модель
// доступной PP-OCR не называются, самодиагностика не врёт зелёным.
function onnxHeadOk(bytes) {
  if (!bytes || bytes.length < 4 || bytes[0] !== 0x08) return false;
  let i = 1;
  let ir = 0;
  let shift = 0;
  while (i < bytes.length && i <= 5) {
    const b = bytes[i++];
    ir |= (b & 0x7f) << shift;
    shift += 7;
    if (!(b & 0x80)) break;
    if (i > 5) return false;
  }
  if (ir < 1 || ir > 20 || i >= bytes.length) return false;
  // Известные теги полей ModelProto: producer_name=2, producer_version=3,
  // domain=4, model_version=5, doc_string=6, graph=7, opset_import=8,
  // training_info=10, metadata_props=14, functions=25 (двухбайтный тег).
  const tag = bytes[i];
  if ([0x12, 0x1a, 0x22, 0x28, 0x32, 0x3a, 0x42, 0x52, 0x72].includes(tag)) return true;
  return tag === 0xca && bytes[i + 1] === 0x01;
}
function dictHeadOk(bytes) {
  if (!bytes || bytes.length < 8) return false;
  let lines = 0;
  let lineHasText = false;
  for (const b of bytes) {
    if (b === 0 || (b < 32 && b !== 9 && b !== 10 && b !== 13)) return false;
    if (b === 10) {
      if (lineHasText) lines++;
      lineHasText = false;
    } else if (b > 32) lineHasText = true;
  }
  if (lineHasText) lines++; // П28JP-KA07: последняя строка без \n — тоже строка словаря
  return lines >= 8;
}

let probeMemo230 =
  null; /* DH1026D16-ZAU03 кэш probe по сигнатуре файлов: словарь до 16 МБ не перечитывается на каждый broadcast */
function probe(modelsDir, fsImpl) {
  const f = fsImpl || fs;
  // CW-D34: probe() не бросает никогда — без __dirname (vm/бандл)
  // честно «модели не найдены», а не падение всего payload.
  const dir =
    typeof modelsDir === 'string' && modelsDir
      ? modelsDir
      : typeof __dirname === 'string' && __dirname
        ? path.join(__dirname, 'assets', 'ppocr')
        : 'assets/ppocr';
  const stats230 = MODEL_FILES.map((name) => {
    try {
      const st = f.statSync(path.join(dir, name));
      return st?.isFile() ? st : null;
    } catch (_e) {
      return null;
    }
  });
  const sig230 =
    dir +
    '|' +
    stats230.map((st) => (st ? st.size + ':' + (st.mtimeMs || 0) : 'missing')).join('|');
  if (!fsImpl && probeMemo230 && probeMemo230.sig230 === sig230) {
    const c = probeMemo230.result;
    return { ...c, present: [...c.present], missing: [...c.missing], invalid: [...c.invalid] };
  }
  const present = [];
  const missing = [];
  const invalid = [];
  for (let idx230 = 0; idx230 < MODEL_FILES.length; idx230++) {
    const name = MODEL_FILES[idx230];
    let ok = false;
    let exists = false;
    try {
      const filePath = path.join(dir, name);
      const st = stats230[idx230];
      if (!st) throw new Error('missing');
      exists = !!st && st.isFile();
      ok = exists && st.size >= MODEL_MIN_BYTES[name] && st.size <= MODEL_MAX_BYTES[name]; // П23BN-FS4
      // CI06-230: сигнатура по голове файла (П23BN-FS4: не весь файл):
      // ONNX — protobuf (не нули/текст), словарь — непустые строки.
      if (ok) {
        const bytes = readModelBytes(f, filePath, st.size, name);
        // П27FO-XG03: прочитать голову/хвост не удалось (fs без
        // openSync/readSync) — сигнатура не проверена, models-present
        // по одному размеру не заявляется: честно models-invalid.
        ok =
          bytes != null &&
          (name === 'dict.txt'
            ? dictHeadOk(bytes)
            : onnxHeadOk(bytes.head) && bytes.tail.some((b) => b !== 0));
      }
    } catch (e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
      ok = false;
    }
    if (ok) present.push(name);
    else if (exists) invalid.push(name);
    else missing.push(name);
  }
  const available = missing.length === 0 && invalid.length === 0;
  const result230 = {
    engine: 'pp-ocr-eslav',
    available,
    state: available ? 'models-present' : invalid.length ? 'models-invalid' : 'models-missing',
    present,
    missing,
    invalid,
    note: available
      ? 'Модели PP-OCR на месте; скорость и качество подтверждаются замером на этом ПК.'
      : invalid.length
        ? 'PP-OCR не установлена: файлы моделей повреждены или неполны (' +
          invalid.join(', ') +
          ') — работает Tesseract, цифры PP-OCR не выдумываются.'
        : 'PP-OCR не установлена: нет моделей ' +
          missing.join(', ') +
          ' в assets/ppocr — работает Tesseract, цифры PP-OCR не выдумываются.',
  };
  if (!fsImpl) probeMemo230 = { sig230, result: result230 };
  return { ...result230, present: [...present], missing: [...missing], invalid: [...invalid] };
}

// Измерение скорости реального движка: fn() — один прогон распознавания.
// Возврат null при <3 успешных прогонах (замер не состоялся, не оценка).
async function measureEngine(fn, opts) {
  const o = opts || {};
  const runs = Number.isInteger(o.runs) && o.runs >= 3 && o.runs <= 50 ? o.runs : 5;
  const now = typeof o.now === 'function' ? o.now : () => performance.now();
  const times = [];
  let failures = 0;
  const timeoutMs =
    Number.isFinite(o.timeoutMs) && o.timeoutMs > 0 ? Math.min(o.timeoutMs, 120000) : 30000;
  for (let i = 0; i < runs; i++) {
    const runPromise = Promise.resolve().then(() => fn(i));
    // П27FO-XG04: зомби-прогон после таймаута не становится
    // необработанным отказом и не гоняется параллельно со следующим.
    runPromise.catch((_e) => {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
    });
    try {
      const t0 = now();
      // П26DX-230 (TL08): зависший движок не вешает замер навсегда.
      let timer = null;
      try {
        await Promise.race([
          runPromise,
          new Promise((_resolve, reject) => {
            timer = setTimeout(() => reject(new Error('measureEngine timeout')), timeoutMs);
            if (timer && typeof timer.unref === 'function') timer.unref();
          }),
        ]);
      } finally {
        if (timer) clearTimeout(timer);
      }
      const dt = now() - t0;
      // П23BN-FS5: битые часы (NaN/обратный ход) — замер не состоялся,
      // а не ok:true с NaN/отрицательной медианой в диагностике.
      if (Number.isFinite(dt) && dt >= 0) times.push(dt);
      else failures++;
    } catch (e) {
      failures++;
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
      if (e && e.message === 'measureEngine timeout') {
        // П27FO-XG04: ждём реальное завершение прогона с капом в ещё
        // один timeoutMs; не завершился — замер останавливается,
        // оставшиеся прогоны честно failures, параллельных прогонов
        // одного движка нет.
        let settled = false;
        runPromise.then(
          () => {
            settled = true;
          },
          () => {
            settled = true;
          },
        );
        await Promise.race([
          runPromise.catch((_e) => {
            if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
          }),
          new Promise((resolve) => {
            const cap = setTimeout(resolve, timeoutMs);
            if (cap && typeof cap.unref === 'function') cap.unref();
          }),
        ]);
        if (!settled) {
          failures += runs - i - 1;
          break;
        }
      }
    }
  }
  if (times.length < 3) return { ok: false, runs, failures, medianMs: null, p95Ms: null };
  times.sort((a, b) => a - b);
  const median =
    times.length % 2
      ? times[Math.floor(times.length / 2)]
      : (times[times.length / 2 - 1] + times[times.length / 2]) / 2; // П26DX-230 TL08
  const p95 = times[Math.min(times.length - 1, Math.ceil(times.length * 0.95) - 1)];
  return {
    ok: true,
    runs,
    failures,
    medianMs: Math.round(median * 10) / 10,
    p95Ms: Math.round(p95 * 10) / 10,
    minMs: Math.round(times[0] * 10) / 10,
    maxMs: Math.round(times[times.length - 1] * 10) / 10,
  };
}

// Слияние полей движков (Tesseract + PP-OCR + Windows.Media.Ocr):
// только консенсус, спор не превращается в факт.
function mergeEngineFields(engineFields) {
  return Consensus.consensusNumbers(engineFields);
}

module.exports = { probe, measureEngine, mergeEngineFields, MODEL_FILES };
