// Blitz Stats 2.3.0, пакет «Скорость реплеев 33,5с → бюджет 12с».
//
// Воркер импорта реплеев (worker_threads): тяжёлый JS-парсинг
// (protobuf, досье знаков, поток боя) уходит с главного потока
// Electron в пул настоящих потоков — на слабом ПК 1 воркер и
// отзывчивое окно, на Ryzen владельца до 8 воркеров параллельно.
//
// Два режима, качество не теряется:
//  - 'fast': meta.json + battle_results.dat (знаки классности из
//    досье уже здесь), data.wotreplay НЕ распаковывается. Импорт
//    корпуса укладывается в бюджет; поток боя — лениво ниже.
//  - 'stream': только data.wotreplay + parseStream по игрокам уже
//    импортированной записи; результат байт-в-байт как stream из
//    полного parseReplay (те же капы/предупреждения, proof
//    test-replay-speed-12s-230 сверяет весь корпус с golden).
// Уже импортированный файл (SHA-256 в knownHashes) не парсится
// вовсе: повторный импорт папки стоит только хэш.
//
// Файл лежит в asarUnpack (worker_threads из asar не стартует, как
// ocr-worker-entry.js) вместе с replay-parser.js,
// replay-pickle230.js, replay-source230.js и
// renderer/replay-analytics229.js — воркер require-ит их рядом.
// При require из главного процесса (fallback без воркеров)
// parentPort нет: модуль просто экспортирует обработчики.

const Parser = require('./replay-parser.js');
const Source = require('./replay-source230.js');
const Analytics = require('./renderer/replay-analytics229.js');

const STREAM_CAP_BYTES = 32 * 1024 * 1024;
const STREAM_JSON_CAP = 65536;

// Поток боя одной записи: та же семантика, что ветка streamParser в
// Parser.parseReplay (кап JSON, предупреждения, клон через JSON),
// но без повторного разбора battle_results.dat.
// JB17e-230 + волна 103: оценка длины JSON с ранним выходом за кап
// БЕЗ построения всей строки. Оценка обязана быть НЕ ВЫШЕ реальной
// длины: прежние 24 символа на каждое число завышали размер потока
// с тысячами мелких чисел (реальный JSON 28713 при оценке >65536)
// и валидный бой получал stream-too-large (99/100 в корпусе).
// Числа/булевы считаются по фактической записи, строки — длина+2
// (экранирование только добавит: недооценка безопасна, финальный
// кап после stringify ниже остаётся точным). Цикл — cap+1;
// разделяемая (не циклическая) ссылка считается как в JSON —
// повторно, поэтому seen только для предков, не для всех узлов.
function jsonSizeCapped(value, cap) {
  let size = 0;
  const ancestors = new Set();
  const stack = [{ v: value, exit: false }];
  while (stack.length) {
    const frame = stack.pop();
    const v = frame.v;
    if (frame.exit) {
      ancestors.delete(v);
      continue;
    }
    if (typeof v === 'string') size += v.length + 2;
    else if (typeof v === 'number')
      size += Number.isFinite(v)
        ? String(v).length
        : 4; /* DH2310D16-ZKG10 NaN/Infinity сериализуются в null */
    else if (typeof v === 'bigint') size += String(v).length; /* DH2310D16-ZKG10 */
    else if (typeof v === 'boolean') size += v ? 4 : 5;
    else if (v && typeof v === 'object') {
      if (ancestors.has(v)) return cap + 1;
      ancestors.add(v);
      stack.push({ v, exit: true });
      if (Array.isArray(v)) {
        size += 2 + Math.max(0, v.length - 1);
        // П25CT-QJ06: кап проверяется сразу после размера контейнера,
        // до чтения элементов: одни запятые огромного массива уже за
        // капом — геттеры элементов не читаются вовсе.
        if (size > cap) return size;
        for (let i = v.length - 1; i >= 0; i--) stack.push({ v: v[i], exit: false });
      } else {
        const keys = Object.keys(v);
        size += 2 + Math.max(0, keys.length - 1);
        if (size > cap) return size; // П25CT-QJ06
        for (const k of keys) {
          size += k.length + 3;
          if (size > cap) return size; // П25CT-QJ06 до чтения значения
          stack.push({ v: v[k], exit: false });
        }
      }
    } else if (v === null) size += 4;
    // undefined/функция/символ: в объекте опускаются, в массиве null;
    // 0 — недооценка, точный кап ниже после stringify.
    if (size > cap) return size;
  }
  return size;
}

async function streamOf(buffer, players, ownerName) {
  const warnings = [];
  let stream = null;
  try {
    const files = await Parser.readZip(buffer, {
      only: ['data.wotreplay'],
      caps: { 'data.wotreplay': STREAM_CAP_BYTES },
    });
    if (Array.isArray(files.droppedForeign) && files.droppedForeign.includes('data.wotreplay'))
      warnings.push('stream-outside-anchor-folder'); /* DH0949D16-ZAI04 */
    if (!files.has('data.wotreplay')) {
      // JB15-230: нет потока — warning, не false-green ok:true/[].
      warnings.push('stream-missing-data');
    } else {
      // П28MU28-MU09: состав боя капится 64 (кап парсера) и ники 64
      // символами до копирования/кодирования; владелец — так же.
      const capNick = (v) => (typeof v === 'string' && v && v.length <= 64 ? v : null);
      const copies = (Array.isArray(players) ? players.slice(0, 64) : []).map((p) => ({
        nickname: capNick(p && (p.nickname || p.name)),
        team: p && (p.team === 1 || p.team === 2) ? p.team : null,
      }));
      const result = Analytics.parseStream(files.get('data.wotreplay'), copies, capNick(ownerName));
      // JB17e-230: оценка размера с ранним выходом ДО полного
      // stringify результата (аллокация не предшествует капу).
      if (result != null && jsonSizeCapped(result, STREAM_JSON_CAP) > STREAM_JSON_CAP) {
        warnings.push('stream-too-large');
        return { stream, warnings };
      }
      const json = result == null ? '' : JSON.stringify(result);
      if (result === undefined || json === undefined) {
        warnings.push('stream-parse-empty');
      } else if (json && json.length > STREAM_JSON_CAP) {
        warnings.push('stream-too-large');
      } else {
        stream = json ? JSON.parse(json) : result;
      }
    }
  } catch (e) {
    stream = null;
    warnings.push(e && /cap/.test(e.message) ? 'stream-too-large' : 'stream-parse-failed');
  }
  return { stream, warnings };
}

// Быстрый импорт одного файла. Возвращает ту же форму результата,
// что прежний parse в main.importReplays, плюс skippedKnown.
async function handleFast(buffer, name, knownHashes) {
  const safeName = Source.safeReplayBaseName(name); // П28MU28-MU04
  // JB14-230: битый buffer — форма результата ok:false, не reject
  // (contentHash вне try ронял весь batch в fallback).
  let hash;
  try {
    hash = Source.contentHash(buffer);
  } catch (e) {
    return {
      ok: false,
      name: safeName,
      hash: null,
      stub: null,
      error: Source.scrubSecretText(String(e?.message)).slice(0, 500),
    };
  }
  // JR33: knownHashes не Set — нормализуется, не throw вне формы результата.
  const canonKnown = new Set();
  const addKnown = (v) => {
    if (typeof v === 'string' && /^[0-9a-fA-F]{64}$/.test(v)) canonKnown.add(v.toLowerCase());
  }; /* DH2306D16-ZKD04 */
  if (Array.isArray(knownHashes) || knownHashes instanceof Set) {
    try {
      for (const v of knownHashes) addKnown(v);
    } catch (_e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
    }
  } /* DH2306D16-ZKD04 */
  let isKnown = canonKnown.has(hash);
  if (
    !isKnown &&
    knownHashes &&
    typeof knownHashes.has === 'function' &&
    !(knownHashes instanceof Set)
  ) {
    try {
      isKnown = knownHashes.has(hash) === true || knownHashes.has(hash.toUpperCase()) === true;
    } catch (_e) {
      isKnown = false;
    } /* DH2306D16-ZKD04 чужой Set-like любого регистра */
  }
  if (isKnown) {
    return { ok: true, name: safeName, hash, entry: null, skippedKnown: true };
  }
  try {
    const entry = await Parser.parseReplay(buffer, name);
    return { ok: true, name: safeName, hash, entry, streamPending: true };
  } catch (e) {
    let stub = null;
    try {
      stub = await Source.metaStub(buffer, name, Parser);
    } catch (_e2) {
      stub = null; // JB14-230: stub не роняет форму результата
    }
    return {
      ok: false,
      name: safeName,
      hash,
      stub,
      error: Source.scrubSecretText(String(e?.message)).slice(0, 500), // JR34
    };
  }
}

async function handleStream(buffer, players, ownerName) {
  const r = await streamOf(buffer, players, ownerName);
  // JB15-230: ошибка/отсутствие потока — ok:false, не false-green.
  return {
    ok: r.warnings.length === 0 && r.stream != null,
    stream: r.stream,
    warnings: r.warnings,
  };
}

let knownHashes = new Set();
try {
  const { parentPort } = require('node:worker_threads');
  if (parentPort) {
    parentPort.on('message', async (msg) => {
      if (!msg || typeof msg !== 'object') return;
      if (msg.type === 'init') {
        knownHashes = new Set(
          (Array.isArray(msg.knownHashes) ? msg.knownHashes : [])
            .filter((v) => typeof v === 'string' && /^[0-9a-fA-F]{64}$/.test(v))
            .map((v) => v.toLowerCase()),
        ); /* DH2306D16-ZKD04 */
        return;
      }
      try {
        // JB17d-230: Buffer.from внутри try — всегда reply, не hang.
        const buffer = Buffer.from(msg.buffer);
        if (msg.mode === 'stream') {
          const r = await handleStream(buffer, msg.players, msg.ownerName);
          parentPort.postMessage(Object.assign({ id: msg.id }, r));
        } else {
          const r = await handleFast(buffer, msg.name, knownHashes);
          // Буфер возвращается главному процессу transfer-ом: он
          // нужен ленивому stream-fill, копия 1 МБ на файл не платится.
          const back =
            buffer.byteOffset === 0 && buffer.byteLength === buffer.buffer.byteLength
              ? buffer.buffer
              : buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength);
          parentPort.postMessage(Object.assign({ id: msg.id, buffer: back }, r), [back]);
        }
      } catch (e) {
        parentPort.postMessage({
          id: msg.id,
          ok: false,
          name: Source.safeReplayBaseName(msg.name),
          hash: null,
          stub: null,
          error: Source.scrubSecretText(String(e?.message)).slice(0, 500),
        });
      }
    });
  }
} catch (e) {
  // Нет worker_threads — главный процесс уйдёт в fallback-парсинг;
  // ошибка не глотается молча, а видна в логе воркера/приложения.
  console.error('[replay-worker] worker_threads недоступен: ' + e?.message);
}

// JB19-230: экспорты заморожены, как ipc-модули.
module.exports = Object.freeze({ handleFast, handleStream, streamOf, jsonSizeCapped });
