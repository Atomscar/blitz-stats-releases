// maxnext-gates230.cjs — MAXC2 + DEL-H1/H2 + ПLEARN7 (2.3.0).
// Чистые проверки без сети: Electron freshness по припиненной
// таблице, статический аудит дубль-id с классификацией веток и
// anti-gaming ratchet (нельзя зеленить перепрогоном/порогом/
// снапшотом/baseline). Подключено шагом gates.cjs и unit-тестом.
'use strict';

// MAXC2: Electron поддерживает 3 последних мажора, релиз каждые
// ~8 недель. Таблица припинена с датой: протухшая таблица — красный
// гейт с действием, а не молча зелёный (иначе EOL проскочит).
// floor — минимум ветки с фиксами CVE-2025-2783/6554/6558/10585 и
// ASAR-bypass Sep 2025 (≥35.7.5/36.8.1/37.3.1 по ветке, MAXC report).
// ПLT2-230: у каждого supported-мажора обязан быть свой floor, иначе
// ветка проверки мертва и 43.0.0 проходил. Для 43/44/45 floor =
// первый патч ветки (x.0.0 не принимается); конкретные CVE-фиксы
// этих веток при обновлении таблицы вписываются сюда же.
const ELECTRON_TABLE = {
  asOf: '2026-12-13',
  maxTableAgeDays: 84, // 12 недель: 8-недельный цикл + запас на проверку
  supportedMajors: [43, 44, 45],
  floors: { 35: '35.7.5', 36: '36.8.1', 37: '37.3.1', 43: '43.0.1', 44: '44.0.1', 45: '45.0.1' },
  action:
    'обновить Electron до поддерживаемого мажора (npm i -D electron@latest), прогнать gates+smoke и обновить таблицу ELECTRON_TABLE в tools/maxnext-gates230.cjs с датой проверки',
};

function parseVer(v) {
  const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(String(v || '').trim());
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}
function cmpVer(a, b) {
  for (let i = 0; i < 3; i++) {
    if (a[i] !== b[i]) return a[i] < b[i] ? -1 : 1;
  }
  return 0;
}

function electronFreshness(version, table, todayStr) {
  const t = table || ELECTRON_TABLE;
  const v = parseVer(version);
  if (!v) {
    return { ok: false, reason: 'версия Electron не распознана: ' + version, action: t.action };
  }
  const ageDays = Math.floor(
    (Date.parse(todayStr + 'T00:00:00Z') - Date.parse(t.asOf + 'T00:00:00Z')) / 86400000,
  );
  if (!Number.isFinite(ageDays) || ageDays < 0 || ageDays > t.maxTableAgeDays) {
    return {
      ok: false,
      reason:
        'таблица поддерживаемых Electron от ' + t.asOf + ' протухла (возраст ' + ageDays + ' дн.)',
      action:
        'проверить актуальные мажоры Electron и обновить таблицу ELECTRON_TABLE с новой датой; ' +
        t.action,
    };
  }
  // ПLT2-230: битая таблица (supported без floor / floor чужого
  // мажора / непарсится) — красный гейт, а не молча зелёный.
  const majorsOk =
    Array.isArray(t.supportedMajors) &&
    t.supportedMajors.length > 0 &&
    t.supportedMajors.every((m) => {
      const f = t.floors && parseVer(t.floors[m]);
      return Number.isInteger(m) && f && f[0] === m;
    });
  if (!majorsOk) {
    return {
      ok: false,
      reason: 'таблица ELECTRON_TABLE битая: у supported-мажора нет валидного security-floor',
      action: t.action,
    };
  }
  if (!t.supportedMajors.includes(v[0])) {
    return {
      ok: false,
      reason:
        'Electron ' +
        version +
        ' вне поддерживаемых мажоров ' +
        t.supportedMajors.join('/') +
        ' (EOL, фиксы безопасности не выходят)',
      action: t.action,
    };
  }
  const floor = t.floors[v[0]];
  if (floor && cmpVer(v, parseVer(floor)) < 0) {
    return {
      ok: false,
      reason: 'Electron ' + version + ' ниже security-floor ' + floor + ' своей ветки',
      action: t.action,
    };
  }
  return { ok: true, version, supportedMajors: t.supportedMajors, tableAsOf: t.asOf };
}

// DEL-H1: дубль-id в index.html допустим только как взаимоисключающие
// ветки одного рендера (тернарник/if-return/разные экраны welcome vs
// full). Классификация явная: новый дубль без записи здесь = красный.
// Проверка веток — статическая (buyer-audit): каждая пара ниже
// проверена чтением кода 13 Dec 2026, причина названа.
const CLASSIFIED_DUP_IDS = {
  btnCheckUpd: 'тернарник checkBtn: «Обновить сейчас» xor «Проверить обновления»',
  updProg:
    'ветки updStripHtml (downloading xor available) + welcome-баннер (экран без аккаунта xor full)',
  updBar: 'то же, что updProg',
  btnUpdDismiss: 'updStripHtml full xor welcome-баннер',
  btnInstallUpd: 'updStripHtml full xor welcome-баннер',
  updPct: 'updStripHtml full xor welcome-баннер',
  btnLicStrip: 'тернарная цепочка activated/revoked/trial — одна ветка',
  btnLoadTopTanksEmpty: 'тернарник topTanksAttempted внутри одной карточки',
  btnRefreshSessionTanks: 'тернарная цепочка sessionTanksHidden/нет боёв/таблица — одна ветка',
  btnHideSessionTanks: 'та же цепочка sessionTanks',
  btnCloseMainSearch: 'if players xor else clans, box.innerHTML перезаписывается',
  btnLoadVehicles: 'if vehiclesError return xor loading return xor загруженная таблица',
  btnRetryAchievements:
    'цепочка наград: error&&нет items xor нет items и не загружались xor items+error — одна ветка (проверено 17 Dec 2026)',
  freshnessBanner:
    'ветки staleBannerHtml: rendererOffline xor freshness-вид xor офлайн xor ошибка xor устаревшие данные xor скрытый — один return (проверено 17 Dec 2026)',
  integrityStatus:
    'ветки integrityStatusHtml: running xor error xor done xor пустой — один return, один вызов',
  // Фаза 31 (17 Dec 2026): ветки проверены чтением renderer/index.html.
  btnReloadApp:
    'showLoadError: баннер поверх данных xor карточка timeout xor карточка ошибки — app.innerHTML перезаписывается',
  sessionTanksBody: 'тернарная цепочка sessionTanks: скрыто xor нет боёв xor таблица — одна ветка',
  integrityProgressText: 'тернарник progressHtml: есть прогресс xor считаю файлы — одна ветка',
  integrityProgressBar: 'то же, что integrityProgressText',
  vehColsPanel: 'тернарник colsPicker: панель с Pt228 xor fallback без Pt228 — одна ветка',
};

// ПLT3-230: классифицирован не только id, но и его точное число
// веток в renderer/index.html (измерено 13 Dec 2026): третья копия
// btnCheckUpd — уже не та классификация, а новый дубль.
const CLASSIFIED_DUP_COUNTS = {
  btnCheckUpd: 2,
  updProg: 3,
  updBar: 3,
  btnUpdDismiss: 2,
  btnInstallUpd: 2,
  updPct: 2,
  btnLicStrip: 3,
  btnLoadTopTanksEmpty: 2,
  btnRefreshSessionTanks: 3,
  btnHideSessionTanks: 2,
  btnCloseMainSearch: 2,
  btnLoadVehicles: 3,
  btnRetryAchievements: 3,
  freshnessBanner: 6,
  integrityStatus: 4,
  btnReloadApp: 3,
  sessionTanksBody: 3,
  integrityProgressText: 2,
  integrityProgressBar: 2,
  vehColsPanel: 2,
};

function auditDuplicateIds(html) {
  const counts = new Map();
  const src = String(html || '');
  // ПLT3-230: id = 'x' / id=x / id= "x" видны так же, как id="x";
  // data-id / :id / .id — не атрибут id, динамические ${...} не матчятся.
  // KX29-230: JS-выражение в инлайн-скрипте — не атрибут: объявление
  // const/let/var id = ... и неквотированное значение с продолжением
  // выражения (id = t.foo / Number(x) / r && ...) не считаются дубль-id
  // (ложные t/Number/r из renderer/index.html). Квотированные и голые
  // присваивания по-прежнему считаются — гейт не ослаблен.
  for (const m of src.matchAll(
    /(?<![-\w:.])id\s*=\s*(?:"([A-Za-z0-9_-]+)"|'([A-Za-z0-9_-]+)'|([A-Za-z0-9_-]+))/g,
  )) {
    if (/(?:^|[^\w$])(?:const|let|var)\s+$/.test(src.slice(Math.max(0, m.index - 16), m.index)))
      continue;
    if (m[3] && /^[.(]/.test(src.slice(m.index + m[0].length))) continue;
    if (m[3] && /^\s*(?:&&|\|\||===|!==|==|!=|>=|<=)/.test(src.slice(m.index + m[0].length)))
      continue;
    // Фаза 31 (17 Dec 2026): поисковая строка cur.includes('id="x"') —
    // упоминание id, а не элемент: один реальный loadErrorBanner230
    // считался тремя дублями. Настоящий дубль рядом по-прежнему виден:
    // исключается только совпадение внутри .includes('...')/.includes("...").
    if (/\.includes\(\s*['"]$/.test(src.slice(Math.max(0, m.index - 24), m.index))) continue;
    const id = m[1] || m[2] || m[3];
    counts.set(id, (counts.get(id) || 0) + 1);
  }
  const duplicates = Array.from(counts.entries())
    .filter(([, n]) => n > 1)
    .map(([id, n]) => ({ id, count: n, reason: CLASSIFIED_DUP_IDS[id] || null }));
  return {
    duplicates,
    unclassified: duplicates
      .filter((d) => !d.reason || d.count !== (CLASSIFIED_DUP_COUNTS[d.id] || 2))
      .map((d) => d.id),
  };
}

// ПLEARN7 anti-gaming: зелёный гейт нельзя получить ослаблением.
// Рост baseline, ослабление порога (рост допустимого escape/лимита),
// обновление снапшота без причины, удаление теста — красный.
// Улучшение baseline без затяжки (факт ниже baseline) тоже красный:
// иначе запас потом съест регрессию молча.
function antiGamingCheck(input) {
  const o = input || {};
  const problems = [];
  // ПLT4-230: удаление baseline/порога и нечисловые значения (NaN)
  // — ослабление гейта, а не зелёный: union ключей + конечные числа.
  const numMap = (v, label) => {
    if (v == null) return {};
    if (typeof v !== 'object' || Array.isArray(v)) {
      problems.push(label + ' не объект чисел');
      return {};
    }
    for (const [k, val] of Object.entries(v)) {
      if (typeof val !== 'number' || !Number.isFinite(val)) {
        problems.push(label + '.' + k + ' не конечное число: ' + String(val));
      }
    }
    return v;
  };
  const before = numMap(o.baselineBefore, 'baselineBefore');
  const after = numMap(o.baselineAfter, 'baselineAfter');
  for (const k of Object.keys(before)) {
    if (!(k in after)) problems.push('baseline удалён: ' + k + ' (ratchet нельзя снимать)');
  }
  for (const k of Object.keys(after)) {
    if (before[k] != null && after[k] > before[k]) {
      problems.push(
        'baseline вырос: ' + k + ' ' + before[k] + ' -> ' + after[k] + ' (ratchet только вниз)',
      );
    }
  }
  const fact = numMap(o.factNow, 'factNow');
  for (const k of Object.keys(fact)) {
    if (after[k] != null && fact[k] < after[k]) {
      problems.push('baseline не затянут: ' + k + ' факт ' + fact[k] + ' < baseline ' + after[k]);
    }
    if (after[k] != null && fact[k] > after[k]) {
      problems.push('факт выше baseline: ' + k + ' ' + fact[k] + ' > ' + after[k]);
    }
  }
  const tb = numMap(o.thresholdsBefore, 'thresholdsBefore');
  const ta = numMap(o.thresholdsAfter, 'thresholdsAfter');
  for (const k of Object.keys(tb)) {
    if (!(k in ta)) problems.push('порог удалён: ' + k + ' (ослабление гейта)');
  }
  if (o.testsRemoved != null && (!Number.isInteger(o.testsRemoved) || o.testsRemoved < 0)) {
    problems.push('testsRemoved не неотрицательное целое: ' + String(o.testsRemoved));
  }
  for (const k of Object.keys(ta)) {
    if (tb[k] != null && ta[k] > tb[k]) {
      problems.push('порог ослаблен: ' + k + ' ' + tb[k] + ' -> ' + ta[k]);
    }
  }
  const snaps = Array.isArray(o.snapshotsChanged) ? o.snapshotsChanged : [];
  if (
    snaps.length &&
    !(typeof o.snapshotReason === 'string' && o.snapshotReason.trim().length >= 8)
  ) {
    problems.push('снапшоты изменены без причины: ' + snaps.join(', '));
  }
  if (
    o.testsRemoved > 0 &&
    !(typeof o.snapshotReason === 'string' && o.snapshotReason.trim().length >= 8)
  ) {
    problems.push('удалено тестов: ' + o.testsRemoved + ' без причины');
  }
  return { ok: problems.length === 0, problems };
}

module.exports = {
  ELECTRON_TABLE,
  electronFreshness,
  CLASSIFIED_DUP_IDS,
  CLASSIFIED_DUP_COUNTS,
  auditDuplicateIds,
  antiGamingCheck,
};
