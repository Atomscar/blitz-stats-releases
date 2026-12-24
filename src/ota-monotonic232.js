'use strict';
// ota-monotonic232.js — монотонность подписанной остановки канала
// (ремонт P2 контроля качества 22 Dec 2026 02:49 CET: подписанная
// остановка развёртывания не имела памяти — согласованно устаревшая
// подписанная пара из кэша хоста с разрешённым развёртыванием
// проходила подпись и сверку и раздавала остановленную версию
// клиенту, уже видевшему остановку; releaseDate не читался вовсе).
//
// Правило: клиент запоминает последнюю принятую подписанную пару
// «версия + releaseDate + stagingPercentage» отдельно на каждый
// канальный файл (latest.yml, beta.yml, ...). Новая подписанная
// пара принимается, только если она не старше запомненной:
//  - версия новее — принимается всегда (остановка 2.3.1 не
//    блокирует исправленную 2.3.2);
//  - версия старше запомненной — отказ: устаревшая пара из кэша;
//  - та же версия и releaseDate новее — принимается (повторная
//    публикация после остановки снова разрешает скачивание);
//  - та же версия и releaseDate старше — отказ;
//  - та же версия без более нового releaseDate: процент может
//    только снижаться или оставаться (остановка принимается,
//    снятие остановки или рост процента той же датой — отказ:
//    легитимное снятие публикуется новой датой).
// Отказ честно называется устаревшим каналом, а не «последней
// версией»: скачивание не начинается, запомненная пара не трогается.
//
// Границы даты (P3 контроля качества 24 Dec 2026 05:34 CET):
// дата выпуска дальше допуска в сутки от текущего момента — та же
// граница, что у инструмента подписи и верификатора перед
// публикацией, — считается неназванной и не запоминается: иначе
// одна пара с датой на год вперёд (перекос часов подписывающей
// машины, ручная подпись в обход инструмента) блокировала бы
// даже остановку той же версии настоящей датой. Граница применяется
// на всех входах: входящая пара, прямое решение и уже запомненная
// пара из store (отравленная будущая дата прежней версии клиента
// лечится при чтении, версия и процент сохраняются). Запомненная
// дата не затирается бездатной парой той же версии: память о дате
// не теряется одним бездатным чтением.

const { compareVersions } = require('./ota-decisions230.js');
// Одна грамматика YAML с основным разбором канала (ota-max230.js):
// версия и дата пары читаются тем же channelTopScalar232, что
// stagingPercentage, а не узким regex (P3 QC 22 Dec 2026 17:05 CET).
const { channelTopScalar232, decodeChannelStringScalar232 } = require('./ota-max230.js');

// Допуск будущей даты — сутки, как у sign-latest-yml и
// verify-release-channel (расхождение часов сборщика и клиента).
const CHANNEL_FUTURE_DATE_TOLERANCE_MS = 24 * 60 * 60 * 1000;

function boundedChannelDateMs(ms, nowMs) {
  if (typeof ms !== 'number' || !Number.isFinite(ms)) return null;
  const now = typeof nowMs === 'number' && Number.isFinite(nowMs) ? nowMs : Date.now();
  return ms > now + CHANNEL_FUTURE_DATE_TOLERANCE_MS ? null : ms;
}

// Строгий разбор даты канала/flags/остановки (P3 контроля качества
// 22 Dec 2026 15:17 CET): Date.parse молча сдвигает несуществующие
// даты вперёд (30 февраля — в 2 марта, 31 апреля — в 1 мая, час
// 24:00 — в полночь следующего дня), и сдвинутая дата снимала
// остановку той же версии как «дата выпуска новее». Компоненты
// сверяются поименно обратным ходом: год, месяц, день, час, минута,
// секунда и смещение; любое расхождение — null, а не выдуманный
// момент (решение без даты консервативно: судит процент).
function strictChannelDateMs(raw) {
  if (typeof raw !== 'string') return null;
  const m =
    /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(\.\d{1,3})?(Z|[+-]\d{2}:?\d{2})$/.exec(raw);
  if (!m) return null;
  const [year, month, day, hour, minute, second] = m.slice(1, 7).map(Number);
  const fracMs = m[7] ? Number(m[7].slice(1).padEnd(3, '0')) : 0;
  let offsetMs = 0;
  if (m[8] !== 'Z') {
    const digits = m[8].slice(1).replace(':', '');
    const offHour = Number(digits.slice(0, 2));
    const offMinute = Number(digits.slice(2, 4));
    if (offHour > 23 || offMinute > 59) return null;
    offsetMs = (m[8][0] === '-' ? -1 : 1) * (offHour * 60 + offMinute) * 60000;
  }
  const probe = new Date(0);
  probe.setUTCFullYear(year, month - 1, day);
  probe.setUTCHours(hour, minute, second, fracMs);
  if (
    probe.getUTCFullYear() !== year ||
    probe.getUTCMonth() !== month - 1 ||
    probe.getUTCDate() !== day ||
    probe.getUTCHours() !== hour ||
    probe.getUTCMinutes() !== minute ||
    probe.getUTCSeconds() !== second
  ) {
    return null;
  }
  return probe.getTime() - offsetMs;
}

// Пара из ПОДПИСАННОГО текста yml (вызывать только после сошедшейся
// подписи) и уже разобранного staging (stagingFromYmlText).
// version/releaseDate читаются той же грамматикой YAML, что
// stagingPercentage основного разбора (channelTopScalar232):
// комментарий после значения, якорь/alias, !!str, кавычки и
// escape-ключ, explicit-ключ, flow, merge и block scalar — валидные
// формы ручной подписанной правки канала, а не «некорректная версия»
// (P3 контроля качества 22 Dec 2026 17:05 CET). Дубль ключа, битый
// документ, чужой тег и битая дата — null, а не выдуманное значение
// (решение ниже без даты консервативно).
function signedChannelPair(ymlText, staging, nowMs) {
  const text = typeof ymlText === 'string' ? ymlText : '';
  const scalar = (key) => {
    const r = channelTopScalar232(text, key);
    return r.kind === 'value' ? decodeChannelStringScalar232(r.value) : null;
  };
  const version = scalar('version');
  const rawDate = scalar('releaseDate');
  // Несуществующая дата — null, а не сдвинутый вперёд момент;
  // дата дальше допуска в сутки — неназванная (P3 QC 05:34 CET).
  const releaseDateMs = boundedChannelDateMs(strictChannelDateMs(rawDate), nowMs);
  const pct =
    staging && staging.kind === 'valid' && Number.isInteger(staging.pct)
      ? staging.pct
      : staging && staging.kind === 'absent'
        ? 100
        : null;
  return { version, releaseDateMs, pct };
}

// Запомненная пара из store: мусор не доверяется и не роняет решение.
// Будущая дата дальше допуска в сутки, запомненная прежним клиентом,
// при чтении считается неназванной — иначе отравленная пара навсегда
// блокировала бы остановку той же версии (P3 QC 05:34 CET).
function sanitizeSeenChannelPair(raw, nowMs) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const version = typeof raw.version === 'string' ? raw.version.trim() : '';
  if (!version || Number.isNaN(compareVersions(version, version))) return null;
  const pct = Number.isInteger(raw.pct) && raw.pct >= 0 && raw.pct <= 100 ? raw.pct : null;
  if (pct === null) return null;
  const releaseDateMs = boundedChannelDateMs(raw.releaseDateMs, nowMs);
  return { version, releaseDateMs, pct };
}

function staleChannelMessage(seen, pair) {
  return (
    'Канал обновлений отдал устаревшую подписанную копию (версия ' +
    (pair.version || 'не названа') +
    '), а этот компьютер уже видел более новую остановку или публикацию версии ' +
    seen.version +
    ' — скачивание остановлено для безопасности. Обновление появится, когда канал опубликует версию новее уже увиденной; повторная проверка позже покажет её сама.' // П23BP234 (QC 12:49): обещание честно — откат канала на предыдущую версию клиентом не принимается
  );
}

// Решение: { ok, remember, reason, message }.
// remember — пара, которую вызывающий обязан сохранить в store
// (null при отказе: запомненное не откатывается устаревшей парой).
function decideChannelMonotonic(seenRaw, pair, nowMs) {
  const seen = sanitizeSeenChannelPair(seenRaw, nowMs);
  if (!pair || typeof pair !== 'object' || !pair.version || pair.pct === null) {
    return {
      ok: false,
      remember: null,
      reason: 'channel-pair-invalid',
      message:
        'Подписанный канал обновлений не называет версию или процент развёртывания — скачивание остановлено для безопасности. Обратитесь к разработчику.',
    };
  }
  const clean = {
    version: String(pair.version).trim(),
    // Та же граница будущей даты и при прямом вызове решения,
    // минуя signedChannelPair (полный проход класса).
    releaseDateMs: boundedChannelDateMs(pair.releaseDateMs, nowMs),
    pct: pair.pct,
  };
  if (Number.isNaN(compareVersions(clean.version, clean.version))) {
    return {
      ok: false,
      remember: null,
      reason: 'channel-pair-invalid',
      message:
        'Подписанный канал обновлений называет некорректную версию — скачивание остановлено для безопасности. Обратитесь к разработчику.',
    };
  }
  if (!seen) return { ok: true, remember: clean, reason: 'first-seen', message: '' };
  const byVersion = compareVersions(clean.version, seen.version);
  if (byVersion > 0) return { ok: true, remember: clean, reason: 'newer-version', message: '' };
  if (byVersion < 0) {
    return {
      ok: false,
      remember: null,
      reason: 'stale-version',
      message: staleChannelMessage(seen, clean),
    };
  }
  // Та же версия.
  if (clean.releaseDateMs !== null && seen.releaseDateMs !== null) {
    if (clean.releaseDateMs > seen.releaseDateMs) {
      return { ok: true, remember: clean, reason: 'newer-release-date', message: '' };
    }
    if (clean.releaseDateMs < seen.releaseDateMs) {
      return {
        ok: false,
        remember: null,
        reason: 'stale-release-date',
        message: staleChannelMessage(seen, clean),
      };
    }
  }
  // Дата не новее (равна или не названа): процент только вниз или тот же.
  if (clean.pct <= seen.pct) {
    // Бездатная пара той же версии не затирает запомненную дату:
    // иначе старая датированная пара того же процента снова
    // принималась бы после одного бездатного чтения (P3 QC 05:34).
    const remember =
      clean.releaseDateMs === null && seen.releaseDateMs !== null
        ? { ...clean, releaseDateMs: seen.releaseDateMs }
        : clean;
    return { ok: true, remember, reason: 'same-or-lower-pct', message: '' };
  }
  return {
    ok: false,
    remember: null,
    reason: 'stale-pct',
    message: staleChannelMessage(seen, clean),
  };
}

module.exports = Object.freeze({
  CHANNEL_FUTURE_DATE_TOLERANCE_MS,
  boundedChannelDateMs,
  strictChannelDateMs,
  signedChannelPair,
  sanitizeSeenChannelPair,
  decideChannelMonotonic,
});
