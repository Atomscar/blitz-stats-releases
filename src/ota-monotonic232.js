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

const { compareVersions } = require('./ota-decisions230.js');

// Пара из ПОДПИСАННОГО текста yml (вызывать только после сошедшейся
// подписи) и уже разобранного staging (stagingFromYmlText).
// version/releaseDate — только top-level простые скаляры: генератор
// канала пишет именно так; дубль ключа или битая дата — null, а не
// выдуманное значение (решение ниже без даты консервативно).
function signedChannelPair(ymlText, staging) {
  const text = typeof ymlText === 'string' ? ymlText.replace(/^\uFEFF/, '') : '';
  const topScalar = (key) => {
    const re = new RegExp('^' + key + ':[ \\t]*(\\S[^\\r\\n]*?)?[ \\t]*$', 'gm');
    const found = [...text.matchAll(re)];
    if (found.length !== 1) return null;
    let v = (found[0][1] || '').trim();
    if (
      (v.startsWith("'") && v.endsWith("'") && v.length >= 2) ||
      (v.startsWith('"') && v.endsWith('"') && v.length >= 2)
    ) {
      v = v.slice(1, -1).trim();
    }
    return v || null;
  };
  const version = topScalar('version');
  const rawDate = topScalar('releaseDate');
  let releaseDateMs = null;
  if (
    rawDate &&
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?(Z|[+-]\d{2}:?\d{2})$/.test(rawDate)
  ) {
    const ms = Date.parse(rawDate);
    if (Number.isFinite(ms)) releaseDateMs = ms;
  }
  const pct =
    staging && staging.kind === 'valid' && Number.isInteger(staging.pct)
      ? staging.pct
      : staging && staging.kind === 'absent'
        ? 100
        : null;
  return { version, releaseDateMs, pct };
}

// Запомненная пара из store: мусор не доверяется и не роняет решение.
function sanitizeSeenChannelPair(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const version = typeof raw.version === 'string' ? raw.version.trim() : '';
  if (!version || Number.isNaN(compareVersions(version, version))) return null;
  const pct = Number.isInteger(raw.pct) && raw.pct >= 0 && raw.pct <= 100 ? raw.pct : null;
  if (pct === null) return null;
  const releaseDateMs =
    typeof raw.releaseDateMs === 'number' && Number.isFinite(raw.releaseDateMs)
      ? raw.releaseDateMs
      : null;
  return { version, releaseDateMs, pct };
}

function staleChannelMessage(seen, pair) {
  return (
    'Канал обновлений отдал устаревшую подписанную копию (версия ' +
    (pair.version || 'не названа') +
    '), а этот компьютер уже видел более новую остановку или публикацию версии ' +
    seen.version +
    ' — скачивание остановлено для безопасности. Повторите проверку позже: канал обновится, и обновление появится само.'
  );
}

// Решение: { ok, remember, reason, message }.
// remember — пара, которую вызывающий обязан сохранить в store
// (null при отказе: запомненное не откатывается устаревшей парой).
function decideChannelMonotonic(seenRaw, pair) {
  const seen = sanitizeSeenChannelPair(seenRaw);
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
    releaseDateMs:
      typeof pair.releaseDateMs === 'number' && Number.isFinite(pair.releaseDateMs)
        ? pair.releaseDateMs
        : null,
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
    return { ok: true, remember: clean, reason: 'same-or-lower-pct', message: '' };
  }
  return {
    ok: false,
    remember: null,
    reason: 'stale-pct',
    message: staleChannelMessage(seen, clean),
  };
}

module.exports = Object.freeze({
  signedChannelPair,
  sanitizeSeenChannelPair,
  decideChannelMonotonic,
});
