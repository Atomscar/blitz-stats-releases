// OEM legacy включать нельзя. Протокол recognize/recognize-text, имена
const {
  validatedImagePath,
  sliceSafe,
  safeField,
  clampConfidence,
  validCell,
  parseTimeoutMs,
  createOcrQueue,
} = require('./ocr-utility-core.js');
const path = require('node:path');
const fs = require('node:fs');
const OCR_TIMEOUT_MS = 120000;
// JR07/JR01: секрет в тексте ошибки не уходит в лог/IPC-ответ.
function scrubOcrText(v) {
  return (
    String(v)
      .replace(
        /(?<![\p{L}\d_-])(?!(?:author(?:[_-]?name|s)?|token[_-]?count|hotkeys?|keyboard|keybinds?|monkey|hockey|donkey|turkey)["']?\s*(?:[:=]|\s))((?:ключ(?:\s+(?:активации|лицензии|доступа|wg|wargaming|api|ssh))?|лицензионный\s+ключ|секретный\s+ключ|код(?:\s+активации)?|токен|секрет|пароль|логин|никнейм|ник|[A-Za-z0-9_-]{0,64}(?:api[-_]?key|access[-_]?token|refresh[-_]?token|licen[cs]e(?:[-_]?key)?|activation(?:[-_]?key|[-_]?code)?|private[-_]?key|secret(?:[-_]?key)?|token|password|passwd|passphrase|credential|auth|cookie|session|bearer|jwt|key|code|login|username)[A-Za-z0-9_-]{0,64}))["']?\s*(?:(?:это|is)\s+|[:=]\s*|->\s*|=>\s*|\s+-\s+|\s+)["'(`[]?(?:(?:BS[-_ ])?[A-Za-z0-9]{4}(?:(?:\s+|[-_.]\s*)[A-Za-z0-9]{4}){3,}|(?:[A-Z0-9]{4,8}|(?=[a-z0-9]*\d)[a-z0-9]{4,8})(?:(?:\s+|[-_.]\s*)(?:[A-Z0-9]{4,8}|(?=[a-z0-9]*\d)[a-z0-9]{4,8})){2,})(?![A-Za-z0-9])/giu,
        '$1=[скрыто]',
      ) // DH0814D16-ZD01 групповой ключ после подписи целиком, хвост групп не остаётся
      .replace(
        /(?<![A-Za-z0-9])(?:BS[-_ ])?[A-Za-z0-9]{4}(?:(?:\s+|[-_.]\s*)[A-Za-z0-9]{4}){3,}(?![A-Za-z0-9])|(?<![A-Za-z0-9])BS[-_][A-Za-z0-9]{4}(?:[-_][A-Za-z0-9]{1,4})+(?![A-Za-z0-9])|(?<![A-Za-z0-9])(?:[0-9a-fA-F]{8}(?:\s+|[-_.]\s*)){3}[0-9a-fA-F]{8}(?![A-Za-z0-9])/g,
        '[скрыто: ключ]',
      ) // DH0814D16-ZD01 голый групповой ключ целиком, паритет поверхностей
      .replace(/\p{Cc}/gu, ' ')
      // LU08: Authorization целиком со схемой и значением (Token/Basic/любая).
      .replace(
        /\b(authorization["']?\s*[:=]\s*["']?)(?:[^\s"',;&}]+[ \t]+(?![\w-]+\s*[:=]))?[^\s"',;&}]+/gi,
        '$1[скрыто]',
      )
      // LU08: многословный пароль/secret/пароль — до конца строки.
      .replace(
        /(^|[\s"'(,;])(password|passwd|passphrase|secret|пароль)(["']?\s*(?:[:=]|\bis\b)\s*["']?)[^\n\r]*/gi,
        '$1$2$3[скрыто]',
      )
      // LU08: quoted-значения и camelCase-ключи (api_key: "…", sessionId=…),
      // otp/pin точной формой; author/token_count/hotkey не трогаем.
      .replace(
        /\b(?!(?:author(?:[_-]?name|s)?|token[_-]?count|hotkeys?|keyboard|keybinds?|monkey|hockey|donkey|turkey|compass)["']?\s*[:=])((?:(?:[A-Za-z][\w-]*?)?(?:token|secret|password|passwd|api[-_]?key|access[-_]?key|private[-_]?key|credential|auth|hwid|session|cookie|bearer|jwt)[\w-]*|otp|pin))(["']?\s*(?:[:=]|\bis\b)\s*["']?)[^\s"',;&}]+/gi,
        '$1$2[скрыто]',
      )
      .replace(
        /(\b(?!(?:author|token[_-]?count|hotkey)["']?\s*(?:[:=]|\bis\b))[a-z][\w-]*(?:token|secret|password|passwd|api[-_]?key|access[-_]?key|private[-_]?key|credential|auth|hwid|session|cookie|bearer|jwt)[\w-]*|\b(?:token|secret|password|passwd|pwd|hwid|session|cookie|bearer|jwt|key))(["']?\s*(?:[:=]|\bis\b)\s*["']?)[^\s"',;&}]+/gi,
        '$1$2[скрыто]',
      )
      .replace(/\b(bearer|basic)\s+\S+/gi, '$1 [скрыто]')
      .replace(/(\b[a-z][a-z0-9+.-]*:\/\/)[^\s/@]+(?::[^\s/@]*)?@/gi, '$1[скрыто]@')
      .replace(/(?:[A-Za-z]:)?[\\/][^\s'"]+/g, '<path>')
      .slice(0, 500)
  );
}
// SHOT230: tesseract.js v7 в Node грузит legacy-ядро, исключённое из
// Воркер стартует через наш вход с алиасом на LSTM-ядро, OEM явно
function ocrWorkerPath() {
  const local = path.join(__dirname, 'ocr-worker-entry.js');
  const unpacked = local.replace(/([\\/])app\.asar([\\/])/, '$1app.asar.unpacked$2');
  try {
    if (unpacked !== local && fs.existsSync(unpacked)) return unpacked;
  } catch (_e) {
    /* нет доступа — отдаём локальный путь, ошибка будет честной */
    if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
  }
  return local;
}
function createOcrWorker(langPath) {
  const Tesseract = require('tesseract.js');
  return Tesseract.createWorker(['rus', 'eng'], 1, {
    langPath: langPath,
    cacheMethod: 'none',
    gzip: false,
    workerPath: ocrWorkerPath(),
    errorHandler: (err) => {
      try {
        // IP12-230: пути вырезаются, длина капится (утечка/log injection).
        const rawMsg = String(err?.message || err || 'unknown');
        const scrubbed = scrubOcrText(rawMsg); // IP12-230 + JR07
        console.error('[ocr-utility] tesseract: ' + scrubbed);
      } catch (_e) {
        /* stderr недоступен */ if (globalThis.__blitzNoteSwallowed)
          globalThis.__blitzNoteSwallowed(_e);
      }
    },
  });
}
// IP05-230: кэш максимум 2 воркеров по langPath (LRU), третий вытесняет
// самый старый с terminate; очередь сериализует работу (IP02).
const workerCache = new Map(); // langPath -> Promise<worker>
function normalizeLangPath(langPath) {
  // IP06-230: мусорный langPath заменяется каталогом приложения.
  return typeof langPath === 'string' &&
    langPath.length > 0 &&
    langPath.length <= 4096 &&
    !/\p{Cc}/u.test(langPath)
    ? langPath
    : __dirname;
}
function terminateQuietly(promise) {
  return Promise.resolve(promise)
    .then((w) => (w?.terminate ? w.terminate() : null))
    .catch((_e) => {
      /* воркер уже мёртв */ if (globalThis.__blitzNoteSwallowed)
        globalThis.__blitzNoteSwallowed(_e);
    });
}
// IP03/IL19-230: мёртвый/зависший воркер не кэшируется; expected —
// промис именно этого воркера: зомби после таймаута не сносит новый
// воркер, созданный следующим запросом. Терминация капится 1 с:
// зависший terminate/createWorker не держит очередь вечно.
function invalidateWorker(langPath, expected) {
  const key = normalizeLangPath(langPath);
  const cached = workerCache.get(key);
  if (!cached || (expected && cached !== expected)) return Promise.resolve(false);
  workerCache.delete(key);
  let timer = null;
  const cap = new Promise((resolve) => {
    timer = setTimeout(() => resolve(false), 1000);
  });
  return Promise.race([terminateQuietly(cached).then(() => true), cap]).finally(() =>
    clearTimeout(timer),
  );
}
function getWorker(langPath) {
  const wanted = normalizeLangPath(langPath);
  const hit = workerCache.get(wanted);
  if (hit) {
    workerCache.delete(wanted);
    workerCache.set(wanted, hit); // LRU: свежий в конец
    return hit;
  }
  const created = (async () => createOcrWorker(wanted))().catch((e) => {
    if (workerCache.get(wanted) === created) workerCache.delete(wanted);
    throw e;
  });
  workerCache.set(wanted, created);
  const trimWorkerCacheZHQ = () => {
    while (workerCache.size > 2) {
      const oldestKey = [...workerCache.keys()].find((k) => {
        const p = workerCache.get(k);
        return p && p.__done230;
      });
      if (oldestKey === undefined) break;
      const oldest = workerCache.get(oldestKey);
      workerCache.delete(oldestKey);
      terminateQuietly(oldest);
    }
  }; // ПDH1939D16-ZHQ07 pending-воркер OCR не вытесняется: повторный запрос того же langPath не плодит второй воркер, кап срезается по завершении создания
  trimWorkerCacheZHQ();
  created.then(
    () => {
      created.__done230 = true;
      trimWorkerCacheZHQ();
    },
    () => {
      created.__done230 = true;
      trimWorkerCacheZHQ();
    },
  );
  return created;
}
// IP06-230: imagePath валидируется до воркера; относительный — от
// SPEED230: подпись последних применённых параметров на воркер:
let lastParamsWorker = null;
let lastParamsKey = null;
async function applyParams(worker, params, scope) {
  // JR36: кэш параметров — по воркеру И langPath, чужой прогрев не засчитывается.
  const key = String(scope || '') + '|' + JSON.stringify(params);
  if (worker === lastParamsWorker && key === lastParamsKey) return true;
  try {
    // П28KV28-KX03: нет setParameters — параметры не применялись,
    // честный false (paramsOk:false у вызывающих), не false-green true.
    if (!worker || typeof worker.setParameters !== 'function') return false;
    await worker.setParameters(params);
  } catch (_e) {
    if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
    return false;
  }
  lastParamsWorker = worker;
  lastParamsKey = key;
  return true;
}
const TEXT_PARAMS = {
  tessedit_pageseg_mode: '6',
  tessedit_char_whitelist: '',
  preserve_interword_spaces: '1',
};
// SPEED230: прогрев при включении тумблера (холодный rus+eng —
async function warmupWorker(langPath) {
  const worker = await getWorker(langPath);
  const paramsOk = await applyParams(worker, TEXT_PARAMS, langPath);
  return { warmed: paramsOk, paramsOk: paramsOk }; // JR36: params упали — не прогрет
}
async function recognize(msg, langPath) {
  const OcrScout = require('./ocr-scout.js');
  const imagePath = validatedImagePath(msg);
  if (!imagePath) throw new Error('ocr: нет imagePath'); // KJ-230 null от getter'а
  const worker = await getWorker(langPath);
  const workerPromise = workerCache.get(normalizeLangPath(langPath));
  // ПBQ3-230: сбой параметров сигналится вызывающему, не молчаливый ok.
  const paramsOk = await applyParams(worker, OcrScout.OCR_PARAMS, langPath);
  const leftNames = [];
  const rightNames = [];
  const leftConfidences = [];
  const rightConfidences = [];
  let failedCells = 0;
  let invalidCells = 0;
  let attemptedCells = 0;
  const geometryRaw = safeField(msg, 'geometry');
  const geometryOk = Array.isArray(geometryRaw);
  // EM06-230: лишние строки геометрии не срезаются молча.
  let geometryLen = 0;
  if (geometryOk) {
    try {
      geometryLen = geometryRaw.length;
    } catch (_e) {
      geometryLen = 0;
    }
  }
  const geometryTruncated = geometryOk && geometryLen > 7;
  // GH12: бросающий getter строки геометрии — пустая строка (2
  const geometry = [];
  if (geometryOk) {
    for (let i = 0; i < Math.min(7, geometryLen); i++) {
      let row = null;
      try {
        row = geometryRaw[i];
      } catch (_e) {
        row = null;
      }
      geometry.push(row);
    }
  }
  for (const row of geometry) {
    for (const side of ['left', 'right']) {
      // EM07-230: getter ячейки — одна пустая ячейка, не весь recognize.
      let rect = null;
      try {
        rect = validCell(row?.[side]);
      } catch (_e) {
        rect = null;
      }
      if (!rect) {
        invalidCells++;
        (side === 'left' ? leftNames : rightNames).push('');
        (side === 'left' ? leftConfidences : rightConfidences).push(null);
        continue;
      }
      attemptedCells++;
      try {
        const r = await worker.recognize(imagePath, { rectangle: rect }, { text: true });
        // EM05-230: имя ячейки капится (ник <=24, запас на клан-тег).
        // GH11: кап surrogate-safe, как в recognizeText.
        // IP08-230: клан-тег отдельной первой строкой не хоронит ник
        // IL17-230: bounded line scan — huge cell text is never
        // split/mapped whole; at most 32 lines / 256 chars each.
        // LU07-230: снимок data/text/confidence ДО push: flip-getter
        // data не бросает после push и не сдвигает ростер вторым ''.
        const cellData = safeField(r, 'data');
        const cellTextRaw = safeField(cellData, 'text');
        const cellText = typeof cellTextRaw === 'string' ? cellTextRaw : '';
        const cellConfidence = clampConfidence(safeField(cellData, 'confidence'));
        let firstLine = '';
        let plausibleLine = '';
        let scanPos = 0;
        for (let scanned = 0; scanned < 32 && scanPos <= cellText.length; scanned++) {
          const nl = cellText.indexOf('\n', scanPos);
          const end = nl === -1 ? cellText.length : nl;
          const candidate = cellText.slice(scanPos, Math.min(end, scanPos + 256)).trim();
          if (candidate) {
            if (!firstLine) firstLine = candidate;
            if (OcrScout.isPlausibleNickname(OcrScout.cleanNickname(candidate))) {
              plausibleLine = candidate;
              break;
            }
          }
          if (nl === -1) break;
          scanPos = nl + 1;
        }
        const line = sliceSafe(plausibleLine || firstLine, 128);
        (side === 'left' ? leftNames : rightNames).push(line);
        (side === 'left' ? leftConfidences : rightConfidences).push(cellConfidence);
      } catch (_e) {
        failedCells++;
        (side === 'left' ? leftNames : rightNames).push('');
        (side === 'left' ? leftConfidences : rightConfidences).push(null);
      }
    }
  }
  // HP16-230: orderRosterNames нормализует не-строки в '' — числовые
  const pad7 = (a) => {
    const out = a.slice(0, 7);
    while (out.length < 7) out.push(null);
    return out;
  };
  const result = {
    names: OcrScout.orderRosterNames(leftNames, rightNames),
    confidences: pad7(leftConfidences).concat(pad7(rightConfidences)),
  };
  // ПBQ3-230: полная неудача/мусорная геометрия отличимы от пустого
  // FR06-230: предупреждения не перезаписывают друг друга молча: все
  // собираются в warnings, а warning — самое значимое (params-failed
  // не тонет под geometry-invalid).
  const warnings = [];
  if (!paramsOk) {
    result.paramsOk = false;
    warnings.push('ocr-params-failed');
  }
  // DM03-230: массив из null/битых ячеек отличим от пустого состава
  // так же, как не-массив: invalidCells считаются в failedCells.
  if (!geometryOk || invalidCells > 0 || geometry.length < 7) warnings.push('ocr-geometry-invalid');
  // GH14: truncated не тонет под invalid — оба предупреждения видны.
  if (geometryTruncated) warnings.push('ocr-geometry-truncated'); // EM06-230
  // EM08-230: отсутствующие строки — тоже failedCells (3/7 -> 8 ячеек).
  const missingCells = geometryOk ? Math.max(0, 7 - geometry.length) * 2 : 14;
  if (failedCells > 0 || invalidCells > 0 || missingCells > 0) {
    result.failedCells = failedCells + invalidCells + missingCells;
    if (attemptedCells > 0 && failedCells >= attemptedCells)
      warnings.unshift('ocr-all-cells-failed');
  }
  if (warnings.length) {
    result.warnings = warnings;
    result.warning = warnings[0];
  }
  // IP03-230: все ячейки упали — воркер мёртв, не кэшируем его.
  if (attemptedCells > 0 && failedCells >= attemptedCells)
    invalidateWorker(langPath, workerPromise);
  return result;
}
// 2.2.8 (п.152): полный текст экрана результатов (rus+eng, без белого
// списка ников — нужны кириллические подписи «Урон/Опыт/Кредиты»).
async function recognizeText(msg, langPath) {
  const imagePath = validatedImagePath(msg);
  if (!imagePath) throw new Error('ocr: нет imagePath'); // KJ-230 null от getter'а
  const worker = await getWorker(langPath);
  const workerPromise = workerCache.get(normalizeLangPath(langPath));
  // ПCV7-230: сбой setParameters сигналится paramsOk/warning, как в
  // recognize: старый whitelist не остаётся молча.
  const paramsOk = await applyParams(worker, TEXT_PARAMS, langPath);
  let r;
  try {
    /* DH0846D16-ZN02: tesseract.js 7 слова отдаёт только в
       data.blocks[].paragraphs[].lines[].words[] при blocks:true;
       без него гейт уверенности слов-цифр мёртв на производителе. */
    r = await worker.recognize(imagePath, {}, { text: true, blocks: true }); // SPEED230: текст+blocks, без hocr/tsv/pdf
  } catch (e) {
    invalidateWorker(langPath, workerPromise); // IP03-230: мёртвый не кэшируем
    throw e;
  }
  const data = safeField(r, 'data');
  const fullRaw = safeField(data, 'text');
  const full = typeof fullRaw === 'string' ? fullRaw : '';
  // Обрезка честно помечается, а не молча теряет хвост экрана.
  // ПBQ4-230: рез не делит суррогатную пару (одинокий суррогат в IPC).
  const cut = sliceSafe(full, 20000);
  // FR04/FR05-230: words[].text режется surrogate-safe, как главный
  // текст, а обрезка списка слов/длины слова помечается truncated.
  // GH13: бросающий getter words[i]/words[i].text — пустое слово,
  // не throw всего recognizeText.
  /* DH0846D16-ZN02: плоский сбор слов из blocks (форма tesseract.js 7),
     legacy data.words — только запасной путь; скан ограничен капом ниже. */
  const rawWords = (() => {
    const flat = [];
    const blocks = safeField(data, 'blocks');
    if (Array.isArray(blocks)) {
      for (const block of blocks.slice(0, 200)) {
        const paragraphs = safeField(block, 'paragraphs');
        if (!Array.isArray(paragraphs)) continue;
        for (const paragraph of paragraphs.slice(0, 200)) {
          const lines = safeField(paragraph, 'lines');
          if (!Array.isArray(lines)) continue;
          for (const line of lines.slice(0, 500)) {
            const lineWords = safeField(line, 'words');
            if (!Array.isArray(lineWords)) continue;
            for (const word of lineWords.slice(0, 1000)) {
              flat.push(word);
              if (flat.length >= 20000) return flat;
            }
          }
        }
      }
    }
    if (flat.length) return flat;
    const legacy = safeField(data, 'words');
    return Array.isArray(legacy) ? legacy : [];
  })();
  let rawWordsLen = 0;
  try {
    rawWordsLen = rawWords.length;
  } catch (_e) {
    rawWordsLen = 0;
  }
  const words = [];
  let wordsTruncated = false;
  // П28OD28-OD03: после 500 слов слова-цифры не теряются (гейт
  // digitWordConfidence), обычные слова капится как раньше.
  // П29QY29-QY10: скан words ограничен 10000 — битый вывод движка
  // не вешает utility чтением сотен тысяч слов ради малого результата.
  if (rawWordsLen > 10000) wordsTruncated = true;
  for (let i = 0; i < Math.min(rawWordsLen, 10000); i++) {
    let w = null;
    try {
      w = rawWords[i];
    } catch (_e) {
      w = null;
    }
    const wText = safeField(w, 'text');
    if (typeof wText === 'string' && wText.length > 80) wordsTruncated = true;
    const digitLike =
      typeof wText === 'string' &&
      /^[\dOoIil\u041e\u043e\u0406\u0456][\dOoIil\u041e\u043e\u0406\u0456 \u00a0.,]*$/.test(
        wText.trim(),
      );
    if ((i >= 500 && !digitLike) || words.length >= 20000) {
      wordsTruncated = true;
      continue;
    }
    words.push({
      // DM04-230: объект в words[].text — не "[object Object]".
      text: typeof wText === 'string' ? sliceSafe(wText, 80) : '',
      confidence: clampConfidence(safeField(w, 'confidence')),
    });
  }
  const result = {
    text: cut,
    truncated: full.length > 20000 || wordsTruncated,
    confidence: clampConfidence(safeField(data, 'confidence')),
    words: words,
  };
  if (!paramsOk) {
    result.paramsOk = false;
    result.warning = 'ocr-params-failed';
  }
  return result;
}
// IL18/IL19-230: bounded последовательная очередь из core;
// exec-таймаут терминирует воркер до запуска следующего запроса.
const ocrQueue = createOcrQueue(32, OCR_TIMEOUT_MS);
const enqueue = ocrQueue.enqueue;
const cancelQueued = ocrQueue.cancel;
// IP09-230: дубль id в полёте коалесцирует; сырой enqueue — обе (CV21).
// LU06-230: ключ коалесценции — id+тип+отпечаток payload: один id у
// recognize и recognizeText (или другая картинка/геометрия) не отдаёт
// чужой результат. Нечитаемый/огромный payload не коалесцируется.
const inflightById = new Map();
const keysById = new Map(); // id -> Set<составной ключ> для cancel(id)
let uniqueKeySeq = 0;
function payloadFingerprint(msg, type) {
  try {
    const fp = JSON.stringify([
      type,
      safeField(msg, 'imagePath') ?? null,
      safeField(msg, 'langPath') ?? null,
      safeField(msg, 'geometry') ?? null,
      safeField(msg, 'timeoutMs') ?? null,
      safeField(msg, 'executionTimeoutMs') ?? null,
    ]);
    return typeof fp === 'string' && fp.length <= 16384 ? fp : null;
  } catch (_e) {
    return null;
  }
}
function recognizeQueued(msg, type) {
  let idKey = null;
  try {
    const id = safeField(msg, 'id');
    idKey = id != null && String(id) !== '' ? String(id) : null;
  } catch (_e) {
    idKey = null;
  }
  let key = null;
  if (idKey) {
    const fp = payloadFingerprint(msg, type);
    key = idKey + '\u0000' + (fp != null ? fp : 'unique:' + ++uniqueKeySeq);
  }
  if (key && inflightById.has(key)) return inflightById.get(key);
  const langPath = safeField(msg, 'langPath');
  const promise = enqueue(
    () =>
      type === 'warmup'
        ? warmupWorker(langPath)
        : type === 'recognize-text'
          ? recognizeText(msg, langPath)
          : recognize(msg, langPath),
    {
      key: key,
      queueTimeoutMs: OCR_TIMEOUT_MS,
      execTimeoutMs: execTimeoutMs(msg),
      // IL19-230: зависший воркер терминируется и пересоздаётся до
      // следующего запроса; очередь ждёт терминацию (кап 1 с).
      onExecTimeout: () => invalidateWorker(langPath),
    },
  );
  if (key) {
    inflightById.set(key, promise);
    if (!keysById.has(idKey)) keysById.set(idKey, new Set());
    keysById.get(idKey).add(key);
    const cleanup = () => {
      if (inflightById.get(key) === promise) inflightById.delete(key);
      const set = keysById.get(idKey);
      if (set) {
        set.delete(key);
        if (!set.size) keysById.delete(idKey);
      }
    };
    promise.then(cleanup, cleanup);
  }
  return promise;
}
// LU06-230: cancel по исходному id снимает все его составные ключи;
// прямой ключ сырого enqueue тоже работает как раньше.
function cancelById(id) {
  let any = cancelQueued(id);
  let idKey = null;
  try {
    idKey = id != null && String(id) !== '' ? String(id) : null;
  } catch (_e) {
    idKey = null;
  }
  const set = idKey ? keysById.get(idKey) : null;
  if (set) for (const k of [...set]) if (cancelQueued(k)) any = true;
  return any;
}
// IP04-230: освобождение воркеров после завершения очереди (зомби
// после exec-таймаута уже терминирован и слот не держит).
async function disposeWorker() {
  await ocrQueue.whenIdle();
  const cached = [...workerCache.values()];
  workerCache.clear();
  await Promise.all(
    cached.map((promise) =>
      Promise.resolve(promise)
        .then((w) => (w?.terminate ? w.terminate() : null))
        .catch((_e) => {
          /* воркер уже мёртв */ if (globalThis.__blitzNoteSwallowed)
            globalThis.__blitzNoteSwallowed(_e);
        }),
    ),
  );
}
if (process.parentPort) {
  // JR01: reply определён; ошибка скрабится, закрытый порт не роняет воркер.
  const reply = (m) => {
    try {
      const out = m?.error ? { ...m, error: scrubOcrText(m.error) } : m;
      process.parentPort.postMessage(out);
    } catch (_e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
    }
  };
  process.parentPort.on('message', (event) => {
    const msg = event?.data;
    if (msg && msg.type === 'cancel' && msg.id != null) {
      const cancelled = cancelById(msg.id);
      reply({ id: msg.id, ok: true, result: { cancelled: cancelled } });
      return;
    }
    if (
      !msg ||
      (msg.type !== 'recognize' && msg.type !== 'recognize-text' && msg.type !== 'warmup') ||
      msg.id == null
    ) {
      // Неизвестный тип/нет id — честный error-reply, а не тишина
      // (вызывающий не висит до таймаута).
      reply({
        id: msg && msg.id != null ? msg.id : null,
        ok: false,
        error: 'ocr: неизвестный тип сообщения',
      });
      return;
    }
    // IL19-230: таймаут от dequeue; воркер терминируется до следующего.
    recognizeQueued(msg, msg.type)
      .then((result) => {
        reply({ id: msg.id, ok: true, result: result });
      })
      .catch((e) => {
        reply({ id: msg.id, ok: false, error: String(e?.message || e) });
      });
  });
}
// Экспорты идут через ту же очередь, что parentPort.
// HP19/IP11-230: бюджет — msg.timeoutMs (явный 0 — не ждать) или дефолт.
function execTimeoutMs(msg) {
  const raw = safeField(msg, 'timeoutMs') ?? safeField(msg, 'executionTimeoutMs');
  return parseTimeoutMs(raw, OCR_TIMEOUT_MS, OCR_TIMEOUT_MS);
}
module.exports = {
  recognize: (msg) => recognizeQueued(msg, 'recognize'),
  recognizeText: (msg) => recognizeQueued(msg, 'recognize-text'),
  warmup: (msg) => recognizeQueued(msg || {}, 'warmup'),
  enqueue: enqueue,
  cancel: cancelById,
  coalesce: enqueue,
  ocrWorkerPath: ocrWorkerPath,
  disposeWorker: disposeWorker,
  // ПО1-230: консенсус 2-из-3 и pixel-diff ROI для движков OCR.
  consensus: require('./ocr-consensus230.js'),
  ppOcr: require('./ppocr230.js'), // ПО1: проба моделей/замер/консенсус
};
