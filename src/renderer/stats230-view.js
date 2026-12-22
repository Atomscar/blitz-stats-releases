// stats230-view.js — ПРОДУКТ A (2.3.0): карточка новых stats-полей
// (эпохи урона, индекс последнего боя, карты/режимы, распределение
// урона, аномалии MAD+EWMA, турниры) из v230.stats230. Раньше payload
// считался в каждый broadcast и нигде не показывался. Чистая функция
// HTML: невозможное — «—», имена экранируются, список прокручивается
// с max-height, цветов не вводит (пороговая логика цифр не трогается).
((root, factory) => {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Stats230View = factory();
})(typeof self !== 'undefined' ? self : this, () => {
  const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
  const fin = (v) => typeof v === 'number' && Number.isFinite(v);
  const esc = (v) =>
    String(v == null ? '' : v)
      .replace(
        /(?:[\u00ad\u061c\u061d\u115f\u1160\u180e\u200b\u200e\u200f\u2028\u2029\u202a-\u202e\u2060-\u2064\u2066-\u206f\u2800\u3164\ufeff\uffa0\ufff9-\ufffb]|\u034f|\u17b4|\u17b5|[\u180b-\u180d]|[\ufe00-\ufe0f]|\u{e0001}|[\u{e0020}-\u{e007f}]|[\u{e0100}-\u{e01ef}])/gu /* DH1529D16-ZER01 невидимки как cleanNicknameDisplay */,
        '',
      ) // П25CM-PR08 bidi-управляющие чужих имён
      .replace(/[\p{Cc}\u007f-\u009f]/gu, (c) => (c === '\t' || c === '\n' || c === '\r' ? c : '')) // ПDH2354D15-RZ02
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;')
      .replace(/`/g, '&#96;'); // П28JF класс: backtick тоже
  // П23AB-BR05: локаль UI из <html lang>; в Node — прежний ru-RU.
  const uiLoc = () => {
    const l = String(
      (typeof document !== 'undefined' &&
        document.documentElement &&
        document.documentElement.lang) ||
        'ru',
    )
      .trim()
      .toLowerCase()
      .split(/[-_]/)[0]; // ZDF01 канон BCP47
    return l.indexOf('en') === 0
      ? 'en-US'
      : l.indexOf('uk') === 0 || l.indexOf('ua') === 0
        ? 'uk-UA'
        : 'ru-RU';
  };
  const decSep = () => (uiLoc() === 'en-US' ? '.' : ',');
  // П28LR28-LR05: одна точность с десятыми; малое ненулевое — честное
  // «<0,1», а не ложные точные «0,1»/«0».
  const num = (v) => {
    if (!fin(v)) return '—';
    if (v > 0 && Math.round(v * 10) === 0) return '<0' + decSep() + '1';
    if (v < 0 && Math.round(v * 10) === 0) return '>-0' + decSep() + '1';
    return (Math.round(v * 10) / 10).toFixed(1).replace('.', decSep());
  };
  // П23R-AZ06: невозможное — «—»: отрицательные счётчики, процент вне
  // 0..100 и округление через границу (99,96 не «100%»); группировка тысяч.
  // П29QJ29-QJ04: среднее/медиана/σ — не счётчики: 0,4 не ложный «0».
  // ПDH0114D16-SU01: счётчик только целый — дробные бои не округляются
  // в «1 боя»; склонение берётся от показанного целого.
  const cnt = (v) => (Number.isSafeInteger(v) && v >= 0 ? v.toLocaleString(uiLoc()) : '—');
  const avg = (v) =>
    fin(v) && v >= 0 && Math.round(v) <= Number.MAX_SAFE_INTEGER
      ? v > 0 && Math.round(v) === 0
        ? '<1'
        : Math.round(v).toLocaleString(uiLoc())
      : '—';
  // П29QJ29-QJ04: индекс и его части — шкала 0..100, вне шкалы «—» без экспоненты.
  const scale100 = (v) =>
    fin(v) && v >= 0 && v <= 100 ? num(v < 100 && Math.round(v * 10) >= 1000 ? 99.9 : v) : '—'; // ПDH2139D16-ZJB01 индекс/части ниже 100 не печатаются максимумом 100,0, как процент файла
  const pct = (v) => {
    if (!fin(v) || v < 0 || v > 100) return '—';
    if (v > 0 && Math.round(v * 10) === 0) return '<0' + decSep() + '1%';
    let t = Math.round(v * 10) / 10;
    if (v < 100 && t >= 100) t = 99.9;
    return t.toFixed(1).replace('.', decSep()) + '%';
  };
  const pluralBattles = (n) => {
    if (!fin(n)) return 'боёв';
    if (!Number.isInteger(n)) return 'боя'; // П25CY-RA04
    const a = Math.abs(n) % 100;
    const b = a % 10;
    if (a > 10 && a < 20) return 'боёв';
    if (b > 1 && b < 5) return 'боя';
    if (b === 1) return 'бой';
    return 'боёв';
  };
  // П28OH28: дательный падеж после «по» (по 1 бою / по 2 боям / по 21 бою).
  const dativeBattles = (n) => (pluralBattles(n) === 'бой' ? 'бою' : 'боям');
  const pluralRu = (n, one, few, many) => {
    const a = Math.abs(n) % 100;
    const b = a % 10;
    if (a > 10 && a < 20) return many;
    if (b > 1 && b < 5) return few;
    if (b === 1) return one;
    return many;
  };

  function groupRows(groups, label) {
    const all = (Array.isArray(groups) ? groups : []).filter(isObj);
    const list = all.slice(0, 30);
    if (!list.length) return '';
    const rows = list
      .map(
        (g) =>
          '<div class="hint">' +
          esc(g.name || '—') +
          ': <b>' +
          cnt(g.battles) +
          '</b> ' +
          (Number.isSafeInteger(g.battles) && g.battles >= 0 ? pluralBattles(g.battles) : 'боёв') +
          ' · винрейт ' +
          // ПDH0304D16-UC05: при нуле/дроби боёв винрейта и среднего нет — «—».
          (Number.isSafeInteger(g.battles) && g.battles > 0 ? pct(g.winrate) : '—') +
          // DH1719-LQ03: покрытие рядом с цифрами, не 100% по части молча.
          (Number.isSafeInteger(g.knownOutcomes) &&
          g.knownOutcomes >= 0 &&
          Number.isSafeInteger(g.battles) &&
          g.knownOutcomes <
            g.battles /* DH1924D16-ZHK03 дробный счётчик покрытия — фраза целиком опускается, не прочерк внутри */
            ? ' (исход известен по ' + cnt(g.knownOutcomes) + ' из ' + cnt(g.battles) + ')'
            : '') +
          ' · ср. урон ' +
          (Number.isSafeInteger(g.battles) && g.battles > 0 ? avg(g.avgDamage) : '—') + // ПDH0114D16-SU01 + ПDH0304D16-UC05
          (Number.isSafeInteger(g.damageKnown) &&
          g.damageKnown >= 0 &&
          Number.isSafeInteger(g.battles) &&
          g.damageKnown < g.battles /* DH1924D16-ZHK03 */
            ? ' (известен по ' + cnt(g.damageKnown) + ' из ' + cnt(g.battles) + ')'
            : '') +
          '</div>',
      )
      .join('');
    // QC 22 Dec 2026 13:44: кап показа 30 не молчит — подпись называет
    // показано из всего, иначе сумма боёв списка меньше итога сессии
    // без объяснения.
    const hidden = all.length - list.length;
    const capNote =
      hidden > 0
        ? ' (показано ' +
          cnt(list.length) +
          ' из ' +
          cnt(all.length) +
          ' ' +
          pluralRu(all.length, 'группы', 'групп', 'групп') +
          ', остальные ' +
          cnt(hidden) +
          ' ' +
          pluralRu(hidden, 'группа', 'группы', 'групп') +
          ' не показаны)'
        : '';
    return (
      '<div style="margin-top:8px"><b>' +
      esc(label) +
      '</b>' +
      esc(capNote) +
      '<div tabindex="0" role="region" aria-label="' +
      esc(label) +
      '" style="max-height:calc(160px / var(--ui-zoom,1));overflow-y:auto;overscroll-behavior:contain">' +
      rows +
      '</div></div>'
    );
  }

  function stats230Html(stats) {
    const s = isObj(stats) ? stats : null;
    if (!s) return '';
    const eras = isObj(s.damageEras) ? s.damageEras : null;
    const idx = isObj(s.lastBattleIndex) ? s.lastBattleIndex : null;
    const mm = isObj(s.mapsModes) ? s.mapsModes : null;
    const desc = isObj(s.damageDescribe) ? s.damageDescribe : null;
    const tour = isObj(s.tournaments) ? s.tournaments : null;
    const anomalies = Array.isArray(s.damageAnomalies) ? s.damageAnomalies : [];
    const hasData =
      (desc && desc.n > 0) ||
      idx?.ok ||
      (tour && tour.tournaments > 0) ||
      (mm && (mm.maps?.groups?.length || mm.modes?.groups?.length));
    if (!hasData)
      return (
        '<div class="card" style="margin-top:14px"><h2 class="lab">📐 Статистика сессии подробно</h2>' +
        '<div class="hint" style="margin-top:6px">Пока нет боёв сессии с известным уроном: эпохи, индекс боя и карты появятся после боёв, сейчас честно «—».</div></div>'
      );
    let h =
      '<div class="card" style="margin-top:14px"><h2 class="lab">📐 Статистика сессии подробно</h2>';
    if (desc && desc.n > 0)
      h +=
        '<div class="hint" style="margin-top:6px">' +
        (Number.isSafeInteger(desc.n) /* DH1924D16-ZHK03 дробное n — без «по — боям» */
          ? 'Урон по ' + cnt(desc.n) + ' ' + dativeBattles(desc.n) + ': среднее <b>'
          : 'Урон: среднее <b>') +
        avg(desc.mean) +
        '</b> · медиана ' +
        avg(desc.median) +
        ' · квартили ' +
        avg(desc.q1) +
        '–' +
        avg(desc.q3) +
        ' · разброс (σ) ' +
        avg(desc.stdev) +
        ' · мин ' +
        avg(desc.min) +
        ' · макс ' +
        avg(desc.max) +
        // П28KO28-KT04: отброшенные невозможные значения названы в показе.
        (Number.isSafeInteger(desc.dropped) && desc.dropped > 0 /* DH1924D16-ZHK03 */
          ? ' · отброшено невозможных значений: ' + cnt(desc.dropped)
          : '') +
        '</div>';
    if (idx)
      h += idx.ok
        ? '<div class="hint">Индекс последнего боя: <b>' +
          scale100(idx.index) +
          ' / 100</b> (урон ' +
          scale100(idx.parts?.damage) +
          ', фраги ' +
          scale100(idx.parts?.frags) +
          ', исход ' +
          scale100(idx.parts?.outcome) +
          ', выживание ' +
          scale100(idx.parts?.survived) +
          ')</div>'
        : '<div class="hint">Индекс последнего боя: — (' +
          esc(idx.note || 'нет данных') +
          ')</div>';
    if (eras?.ok && Array.isArray(eras.eras) && eras.eras.length > 1)
      h +=
        '<div class="hint">Эпохи среднего урона: ' +
        eras.eras
          .filter(
            (e) =>
              isObj(e) &&
              Number.isSafeInteger(e.from) &&
              e.from >= 0 &&
              Number.isSafeInteger(e.to) &&
              e.to > e.from,
          ) /* DH1924D16-ZHK03 дробные границы эпохи — строка эпохи опускается */
          .map((e) => 'бои ' + cnt(e.from + 1) + '–' + cnt(e.to) + ' · ср. ' + avg(e.mean))
          .join(' → ') +
        (eras.truncated &&
        Number.isSafeInteger(eras.n) &&
        Number.isSafeInteger(eras.total) /* DH1924D16-ZHK03 */
          ? ' (посчитаны последние ' +
            cnt(eras.n) +
            ' из ' +
            cnt(eras.total) +
            ', координаты исходные)'
          : '') +
        '</div>'; // П25DG-RO03
    else if (eras)
      h +=
        '<div class="hint">Эпохи среднего урона: — (' + esc(eras.note || 'нет сдвигов') + ')</div>';
    const anomalyIdx = anomalies.filter(
      (i) => Number.isSafeInteger(i) && i >= 0,
    ); /* DH1924D16-ZHK03 дробный индекс аномалии — не «№ —» */
    if (anomalyIdx.length)
      h +=
        '<div class="hint">Аномальные бои по урону (MAD+EWMA): № ' +
        anomalyIdx.map((i) => cnt(i + 1)).join(', ') +
        ' в сессии — проверьте, не сбой ли записи.</div>';
    if (mm) {
      h += groupRows(mm.maps?.groups, 'Карты сессии');
      h += groupRows(mm.modes?.groups, 'Режимы сессии');
      // QC 22 Dec 2026 13:44: флаг усечения входа и итог записей
      // производителя читаются и называются, как эпохи урона выше:
      // при входе больше 10000 строк разбивка посчитана по части.
      const truncTotal = [mm.total, mm.maps?.total, mm.modes?.total]
        .filter((v) => Number.isSafeInteger(v) && v >= 0)
        .reduce((a, b) => Math.max(a, b), 0);
      const inputTruncated =
        mm.truncated === true ||
        mm.maps?.truncated === true ||
        mm.modes?.truncated === true ||
        truncTotal > 10000;
      if (inputTruncated)
        h +=
          '<div class="hint">Разбивка карт и режимов посчитана по ' +
          cnt(10000) +
          ' записям' +
          (truncTotal > 10000 ? ' из ' + cnt(truncTotal) : '') +
          ' — вход усечён, остальные записи в разбивку не вошли.</div>';
      // CA07-230: записи без карты/режима считаем один раз (unknownUnion
      // из stats230); для старого payload без поля — max, а не сумма:
      // один бой без обоих не должен считаться дважды.
      const unknown = fin(mm.unknownUnion)
        ? mm.unknownUnion
        : Math.max(
            mm.maps && fin(mm.maps.unknown) ? mm.maps.unknown : 0,
            mm.modes && fin(mm.modes.unknown) ? mm.modes.unknown : 0,
          );
      if (Number.isSafeInteger(unknown) && unknown > 0)
        /* DH1924D16-ZHK03 дробный unknownUnion — фраза опускается */
        h +=
          '<div class="hint">Без карты/режима в записи: ' +
          cnt(unknown) +
          ' — в разбивку не входят.</div>';
    }
    if (tour)
      h +=
        '<div class="hint" style="margin-top:8px">Турниры (данные API): команд <b>' +
        cnt(tour.tournaments) +
        '</b> · боёв ' +
        cnt(tour.battles) +
        ' · винрейт ' +
        (Number.isSafeInteger(tour.battles) && tour.battles > 0 ? pct(tour.winrate) : '—') + // ПDH0304D16-UC05
        // DH1719-LQ04: знаменатель винрейта турниров назван.
        (Number.isSafeInteger(tour.knownBattles) &&
        tour.knownBattles >= 0 &&
        Number.isSafeInteger(tour.battles) &&
        tour.knownBattles < tour.battles /* DH1924D16-ZHK03 */
          ? ' (победы известны по ' +
            cnt(tour.knownBattles) +
            ' ' +
            dativeBattles(tour.knownBattles) +
            ' из ' +
            cnt(tour.battles) +
            ')' // П28OH28
          : '') +
        ' · лучшее место ' +
        cnt(tour.bestPlace) +
        ' · подиумов ' +
        cnt(tour.podiums) +
        // QC 22 Dec 2026 21:51: полнота производителя читается показом —
        // обрезка входа и исключённые спорящие команды названы числом,
        // частичные счётчики не печатаются как полный итог.
        (tour.truncated === true && Number.isSafeInteger(tour.total) && tour.total > 500
          ? ' · вход обрезан: посчитано по ' +
            cnt(Number.isSafeInteger(tour.countedRows) ? tour.countedRows : 500) +
            ' строкам из ' +
            cnt(tour.total) +
            ', остальные ' +
            cnt(tour.total - (Number.isSafeInteger(tour.countedRows) ? tour.countedRows : 500)) +
            ' строк в сводку не вошли'
          : '') +
        (Number.isSafeInteger(tour.excludedConflicts) && tour.excludedConflicts > 0
          ? ' · исключено спорящих команд: ' + cnt(tour.excludedConflicts)
          : '') +
        '</div>';
    h += '</div>';
    return h;
  }
  return Object.freeze({ stats230Html });
});
