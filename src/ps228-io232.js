// ps228-io232.js — 2.3.4, распил ps228.js под baseline после ремонтов
// пользовательских разделов 23 Dec 2026 10:04 и 10:51 CET: импорт снимков
// и статус истории дословно из ps228.js, API ps228 прежний (реэкспорт ===).
// biome-ignore-all format: компактный модуль, как ps228.js

const { KEEP_DAYS, validDate, shiftDate, dayDiff, fmtDate, mergeHistory,
  pruneList, serverSnapshotDate } = require('./ps228-core.js');

function mergeImported(existing, imported, accountId, region) {
  // DH2304-AO5: явный пустой импорт ({} / []) честно очищает снимки,
  // а не воскрешает локальные. Отсутствие коллекции сюда не попадает:
  // потребитель вызывает только при present в файле.
  if (
    imported != null &&
    ((Array.isArray(imported) && imported.length === 0) ||
      (typeof imported === 'object' && Object.keys(imported).length === 0))
  )
    return [];
  const toList = (v) =>
    Array.isArray(v)
      ? v
      : v && typeof v === 'object'
        ? Object.keys(v)
            .sort()
            .map((d) =>
              v[d] && typeof v[d] === 'object' ? Object.assign({}, v[d], { date: d }) : v[d],
            )
        : [];
  // ПDJ4-230: existing не-массив ('evil') не губит корректный импорт.
  // ES05: импорт без today не принимает будущее и режется до KEEP_DAYS.
  const cap = shiftDate(new Date().toISOString().slice(0, 10), 1);
  const merged = mergeHistory({
    local: toList(existing).concat(toList(imported)),
    accountId: accountId, region: region,
    today: cap,
  }).list;
  return pruneList(merged, cap, KEEP_DAYS);
}

function snapshotStatus(opts) {
  const o = opts || {};
  const merged = mergeHistory({ local: o.local, server: o.server, accountId: o.accountId, region: o.region, today: o.today, serverFutureGraceDays: 1 }); // П24BJ-ND07: завтрашний серверный снимок не warn и считается серверным
  const list = merged.list;
  const first = list.length ? list[0].date : null;
  const last = list.length ? list[list.length - 1].date : null;
  const ageDays = last && validDate(o.today) ? Math.max(0, dayDiff(last, o.today)) : null;
  const info = {
    total: list.length,
    localCount: merged.localCount,
    serverCount: merged.serverCount,
    dropped: merged.dropped, trimmed: merged.trimmed || 0, contradictory: merged.contradictory || 0, foreign: merged.foreign,
    future: merged.future || 0, futureDate: merged.futureDate || null,
    firstDate: first,
    lastDate: last,
    ageDays: ageDays,
    serverState: o.serverState || null,
    serverUpdatedAt: o.serverUpdatedAt || null,
  };
  const fmtCntZLV0144 = (n) => Number(n).toLocaleString('ru-RU'); // ПDH0144D17-ZLV03 счётчики/возраст снимков с группировкой
  const range = list.length
    ? 'снимков: ' +
      fmtCntZLV0144(list.length) +
      ' (' +
      fmtDate(first) +
      ' — ' +
      fmtDate(last) +
      ', локальных ' +
      fmtCntZLV0144(merged.localCount) +
      ', серверных ' +
      fmtCntZLV0144(merged.serverCount) +
      ')'
    : 'снимков пока нет';
  if (!list.length) {
    info.status = 'warn';
    // DH1414-IH02: снимок из будущего — называть дату, не врать о пустоте.
    info.detail = info.future
      ? 'Снимок датирован будущим (' + fmtDate(info.futureDate) + '): проверьте дату и часовой пояс. Периоды появятся, когда эта дата наступит, или после обновления статистики с верной датой.'
      : 'История периодов пуста: ' + range + '. Периоды появятся после первого обновления статистики; дальше снимок пишется каждый игровой день.';
    return info;
  }
  // П31E-FX06: единственный снимок не маскирует будущее/противоречия/
  // устаревание — проверки ниже раньше ветки «только началась».
  if (!validDate(o.today)) {
    // CM39
    info.status = 'warn';
    info.detail = 'Дата проверки снимков невалидна: ' + range + '.';
    return info;
  }
  // DH1414-IH02: будущий снимок рядом с валидной историей — warn с датой.
  if (info.future > 0) {
    info.status = 'warn';
    info.detail = 'Есть снимок из будущего (' + fmtDate(info.futureDate) + '), он не учитывается: ' + range + '. Проверьте дату и часовой пояс.';
    return info;
  }
  // JV04-230 + DH1114-FJ04: противоречивые — warn; обрезка по окну
  // хранения (trimmed) противоречием не называется и не warn.
  if ((merged.contradictory || 0) > 0) {
    info.status = 'warn';
    info.detail =
      'Часть снимков противоречива и отброшена (' +
      fmtCntZLV0144(merged.contradictory) +
      '): ' +
      range +
      '. Периоды считаются по оставшейся согласованной истории.';
    return info;
  }
  if (ageDays != null && ageDays > 2) {
    info.status = 'warn';
    info.detail =
      'Последний снимок устарел (' +
      fmtDate(last) +
      ', ' +
      fmtCntZLV0144(ageDays) +
      ' дн. назад): ' +
      range +
      '. Обновите статистику — снимок сегодняшнего дня запишется сам.';
    return info;
  }
  if (list.length < 2) {
    info.status = 'warn';
    info.detail =
      'История только началась: ' +
      range +
      '. Периоды честно подписаны датой базы и накопятся по дням.';
    return info;
  }
  // CE06-230: дата серверных данных видна; устаревшая — warn.
  const srvDate = serverSnapshotDate(o.serverUpdatedAt, o.today);
  const serverDate = srvDate.date;
  if (srvDate.future) { // DH1554-JR02
    info.status = 'warn';
    info.detail = `Дата серверных данных в будущем (данные на ${serverDate ? fmtDate(serverDate) : 'неизвестную дату'}): проверьте дату и часовой пояс. ${range}. Последний снимок ${fmtDate(last)}.`;
    return info;
  }
  if (srvDate.stale) {
    info.status = 'warn';
    info.detail = `Серверные снимки устарели (данные на ${serverDate ? fmtDate(serverDate) : 'неизвестную дату'}): ${range}. Последний снимок ${fmtDate(last)}.`;
    return info;
  }
  if (o.serverState === 'error') {
    info.status = 'ok';
    info.detail =
      'Серверные снимки сейчас недоступны, периоды считаются по локальным: ' +
      range +
      '. Последний снимок ' +
      fmtDate(last) +
      '.';
    return info;
  }
  info.status = 'ok';
  info.detail = `История на месте: ${range}. Последний снимок ${fmtDate(last)}${serverDate ? `. Серверные данные на ${fmtDate(serverDate)}.` : '.'}`;
  return info;
}

module.exports = { mergeImported: mergeImported, snapshotStatus: snapshotStatus };
