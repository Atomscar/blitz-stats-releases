// pr228.js — пакет ПР 2.2.8: дефекты со скриншотов реального ПК.
// Чистые ядра без Electron/сети: точный выбор аккаунта по нику,
// недавние аккаунты с ID, сброс залипшего состояния обновления,
// health-адрес приёмника, троттл/дедуп диагностики, честный
// recentPerf, классификация остатков прошлых версий в целостности.
// Обвязка — main.js/diagnostics.js/integrity.js; тесты —
// tools/pr228.test.cjs.

const { strictNum, strictCount, strictPct, normalizeId } = require('./strict-num230.js');

// ---------- 1. Ник и аккаунт: подчёркивания — часть ника ----------
// KoJlu6pu_B_qpoKyce (596244800) и KoJlu6pu_B_qpoKyce_ (596244581) —
// РАЗНЫЕ аккаунты. Поиск WG type=startswith возвращает обоих, и
// порядок выдачи не гарантирует точного совпадения первым.
function exactNickMatch(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const x = a.trim().toLowerCase();
  const y = b.trim().toLowerCase();
  return x.length > 0 && x === y;
}

// Точное совпадение (полный ник, включая завершающее _) — первым,
// остальные в исходном порядке. Каждый результат помечен exact.
function sortPlayersByExact(players, query) {
  const list = (Array.isArray(players) ? players : []).map((p) =>
    Object.assign({}, p && typeof p === 'object' ? p : {}, {
      account_id: p?.account_id,
      nickname: p?.nickname,
      exact: !!(p && exactNickMatch(p.nickname, query)),
    }),
  );
  return list
    .map((p, i) => [p, i])
    .sort((x, y) => y[0].exact - x[0].exact || x[1] - y[1])
    .map((x) => x[0]);
}

// Автовыбор разрешён ТОЛЬКО при точном совпадении ника. Один
// результат startswith-поиска без точного совпадения — не повод
// молча загружать чужой похожий аккаунт.
function pickExactPlayer(players, nick) {
  const found = (Array.isArray(players) ? players : []).filter(
    (p) => p && exactNickMatch(p.nickname, nick),
  );
  return found.length === 1 ? found[0] : null;
}

// Недавние: раньше хранились только ники-строки, и клик по чипу
// заново искал startswith — похожий аккаунт мог подмениться.
// Теперь запись несёт account_id+region, клик выбирает по ID.
// Старые строковые записи читаются как {nickname, account_id:null}.
const KNOWN_REGIONS = ['eu', 'na', 'asia'];
function normalizeRegion(v) {
  if (typeof v !== 'string') return null;
  const r = v.trim().toLowerCase();
  return KNOWN_REGIONS.includes(r) ? r : null;
}
function normalizeRecent(list) {
  const out = [];
  const seen = new Set();
  for (const item of Array.isArray(list) ? list : []) {
    let entry = null;
    if (typeof item === 'string' && item.trim()) {
      entry = { nickname: item.trim(), account_id: null, region: null };
    } else if (item && typeof item === 'object' && String(item.nickname || '').trim()) {
      entry = {
        nickname: String(item.nickname).trim(),
        account_id: normalizeId(item.account_id),
        region: normalizeRegion(item.region),
      };
    }
    if (!entry) continue;
    // Дедуп по ID, а без ID — по точному нику (подчёркивания важны:
    // ник без _ и с _ — разные записи, обе остаются).
    const key = entry.account_id
      ? 'id:' + entry.account_id
      : 'nick:' + entry.nickname.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(entry);
  }
  return out.slice(0, 5);
}

function recordRecent(list, acc) {
  if (!acc || !String(acc.nickname || '').trim()) return normalizeRecent(list);
  const entry = {
    nickname: String(acc.nickname).trim(),
    account_id: normalizeId(acc.account_id),
    region: normalizeRegion(acc.region),
  };
  const rest = normalizeRecent(list).filter((e) => {
    if (entry.account_id && e.account_id) return e.account_id !== entry.account_id;
    return e.nickname.toLowerCase() !== entry.nickname.toLowerCase();
  });
  return [entry].concat(rest).slice(0, 5);
}

// ---------- 2. Залипшее состояние обновления ----------
// updateStep персистится в store. После перезапуска процесса ни
// скачивание, ни установка физически не идут: сохранённый
// transient-шаг ('installing' и т.п.) — остаток прошлой сессии,
// а не текущее состояние. Баннер «Устанавливаю обновление…» при
// уже установленной версии — именно он.
const TRANSIENT_UPDATE_STEPS = ['checking', 'downloading', 'verifying', 'installing'];

function clearStaleUpdateState(store, currentVersion, compareVersions) {
  if (!store || typeof store !== 'object' || Array.isArray(store)) return false;
  let changed = false;
  const avail =
    store.updateAvailable && typeof store.updateAvailable.version === 'string'
      ? store.updateAvailable.version
      : null;
  let installed = false;
  if (avail && typeof currentVersion === 'string' && typeof compareVersions === 'function') {
    try {
      installed = compareVersions(avail, currentVersion) <= 0;
    } catch (_e) {
      installed = false; // битый компаратор/версия — состояние не трогаем
    }
  }
  const message =
    typeof store.lastUpdateCheckMessage === 'string' ? store.lastUpdateCheckMessage : '';
  if (installed) {
    store.updateAvailable = null;
    changed = true;
    if (message.indexOf('Найдена версия ' + avail + '!') === 0) {
      store.lastUpdateCheckMessage = '';
    }
  }
  if (TRANSIENT_UPDATE_STEPS.includes(store.updateStep)) {
    store.updateStep = 'idle';
    store.updateStepDetail = '';
    changed = true;
    if (/установщик запущен|устанавливаю|скачиваю обновление|проверяю обновление/i.test(message)) {
      store.lastUpdateCheckMessage = '';
    }
  }
  if (installed && store.updateInstallFailed) {
    store.updateInstallFailed = false;
    changed = true;
  }
  return changed;
}

// ---------- 7. Приёмник отчётов: health, а не /report ----------
// Приёмник принимает POST /report; GET /report честно отвечает 404
// (такого маршрута нет) — это НЕ доказывает ни здоровье, ни смерть
// приёмника. Здоровье доказывает GET /health (200 {ok:true}).
function receiverHealthUrl(reportUrl) {
  const url = String(reportUrl || '');
  if (!url) return '';
  return url.replace(/\/report\/?(?=[?#]|$)/i, '/health');
}

// Вердикт проверки приёмника по ответу GET /health.
// Зелёный — только доказанное здоровье: 200/204 и (если тело JSON)
// ok !== false. 405 — маршрут жив, но метод не тот: warn, не ok.
function receiverVerdict(status, text) {
  const code = strictNum(status);
  // ПДОВ230: зелёный — только доказанное здоровье: 204 (контракт
  // health без тела) или 200 с JSON {ok:true}. 200 с HTML-логином /
  // пустым телом здоровье не доказывает — warn.
  if (code === 204) {
    return {
      status: 'ok',
      detail: 'Приёмник отчётов отвечает (HTTP 204) — отчёты доходят.',
    };
  }
  if (code === 200) {
    let parsed = null;
    try {
      parsed = typeof text === 'string' && text ? JSON.parse(text.replace(/^\ufeff/, '')) : null;
    } catch (_e) {
      parsed = null;
    }
    if (parsed && parsed.ok === true) {
      return {
        status: 'ok',
        detail: 'Приёмник отчётов отвечает (HTTP 200, ok=true) — отчёты доходят.',
      };
    }
    if (parsed && parsed.ok === false) {
      return {
        status: 'fail',
        detail:
          'Приёмник отчётов ответил, что нездоров (HTTP 200, ok=false) — отчёты копятся на этом ПК.',
      };
    }
    return {
      status: 'warn',
      detail:
        'Приёмник ответил HTTP 200, но без подтверждения {ok:true} — здоровье не доказано, отчёты могут копиться на этом ПК.',
    };
  }
  if (code === 405) {
    return {
      status: 'warn',
      detail: 'Приёмник отвечает (HTTP 405 на проверку), но приём отчётов этим не доказан.',
    };
  }
  if (code != null && code > 0) {
    return {
      status: 'fail',
      detail:
        'Приёмник отчётов ответил HTTP ' +
        code +
        ' — отчёты могут не доходить, они копятся на этом ПК.',
    };
  }
  return {
    status: 'fail',
    detail: 'Нет интернета — приёмник отчётов недоступен, отчёты копятся на этом ПК.',
  };
}

// ---------- 8. Снимки: честная причина 404 ----------
function snapshotFailDetail(status, accountId) {
  if (status === 404) {
    return (
      'Серверных снимков для аккаунта ID ' +
      accountId +
      ' нет (HTTP 404): снимки на сервере ведутся не для всех аккаунтов. ' +
      'Проверьте, что выбран именно ваш аккаунт (ник и ID в шапке). Периоды считаются по локальным данным.'
    );
  }
  return null; // остальные причины формулирует вызывающий по fetchFailReason
}

// ---------- 11. recentPerf: цифра только с базой ----------
// entries: [{battles:1, wins, damage}] одиночные бои истории.
// Урон хоть одного боя неизвестен (null/нет поля) — средний урон
// честно null («—»), а не сумма с нулём вместо неизвестного.
// damage (сумма) возвращается всегда, когда известен: self-check
// пересчитывает avgDamage из damage/battles.
function recentPerfFromHistory(entries, want, career) {
  const n = [50, 100, 500, 1000].includes(want) ? want : 100;
  const singles = (Array.isArray(entries) ? entries : []).filter(
    (e) => e && typeof e === 'object' && e.battles === 1,
  );
  const last = singles.slice(-n);
  const battles = last.length;
  // Победа — только wins===1; -1/'yes'/2 победами не являются, а
  // винрейт при неизвестном исходе честно null.
  const winsKnown = last.every((e) => e.wins === 0 || e.wins === 1);
  const wins = last.reduce((sum, e) => sum + (e.wins === 1 ? 1 : 0), 0);
  const damageKnown = battles > 0 && last.every((e) => strictCount(e.damage) != null);
  const damage = damageKnown ? last.reduce((sum, e) => sum + e.damage, 0) : null;
  const winrate = battles && winsKnown ? +((100 * wins) / battles).toFixed(2) : null;
  const avgDamage = damageKnown ? Math.round(damage / battles) : null;
  const c = career && typeof career === 'object' ? career : null;
  const careerWr = c ? strictPct(c.winrate) : null;
  const careerAvgIn = c ? strictNum(c.avgDamage) : null;
  const careerAvg = careerAvgIn != null && careerAvgIn >= 0 ? careerAvgIn : null;
  return {
    n,
    available: singles.length,
    battles,
    wins,
    damage,
    winrate,
    avgDamage,
    winrateVsCareer: winrate != null && careerWr != null ? +(winrate - careerWr).toFixed(2) : null,
    avgDamageVsCareer: avgDamage != null && careerAvg != null ? avgDamage - careerAvg : null,
  };
}

// ---------- 15. Диагностика: интервал и дедуп истории ----------
// Автообновление статистики раз в 1 с дёргало диагностику каждые
// ~6 с (rerun через 5 с после refresh), хотя заявлено: запуск,
// раз в 5 минут, вручную. after-refresh/interval прогоны — не чаще
// интервала от последнего прогона; ручной/запуск/объяснение — всегда.
const DIAG_MIN_INTERVAL_MS = 5 * 60 * 1000;

function diagShouldRun(reason, lastRunAtMs, nowMs, minIntervalMs) {
  if (
    reason === 'manual' ||
    reason === 'launch' ||
    reason === 'explain' ||
    reason === 'self-check-test'
  )
    return true;
  // 'interval'/'after-refresh' соблюдают минимальный интервал.
  const last = strictNum(lastRunAtMs);
  if (last == null || last <= 0) return true;
  const now = strictNum(nowMs);
  if (now == null) return false;
  // ПО-230: lastRunAt в будущем (часы откатили назад) — не «свежий
  // прогон»: иначе диагностика блокируется на всё время отката.
  if (last > now) return true;
  const gapIn = strictNum(minIntervalMs);
  const gap = gapIn != null && gapIn > 0 ? gapIn : DIAG_MIN_INTERVAL_MS;
  return now - last >= gap;
}

// Одинаковый результат подряд не плодит записи: обновляется время
// и счётчик повторов головной записи.
function diagHistoryPush(history, entry, limit) {
  const list = (Array.isArray(history) ? history : []).filter((e) => e && typeof e === 'object');
  if (!entry || typeof entry !== 'object') return list;
  const sig = (e) =>
    JSON.stringify([
      typeof e.worst === 'string' ? e.worst : '?',
      (Array.isArray(e.failed) ? e.failed.filter((x) => typeof x === 'string') : []).slice().sort(),
    ]);
  const lim = strictCount(limit);
  const cap = lim != null && lim > 0 ? lim : 10;
  const head = list[0];
  if (head && sig(head) === sig(entry)) {
    list[0] = Object.assign({}, head, {
      ranAt: entry.ranAt,
      repeats: (strictCount(head.repeats) || 1) + 1,
    });
    return list.slice(0, cap);
  }
  list.unshift(Object.assign({ repeats: 1 }, entry));
  return list.slice(0, cap);
}

// ---------- 9. Целостность: остатки прошлых версий ----------
// Файлы, которых нет в текущем установщике, но которые могли
// остаться в каталоге от прошлых версий (установщик поверх не
// чистил каталог): старый неподписанный integrity.json (≤2.2.3),
// elevate.exe помощника обновлений, GPU-библиотеки прежнего
// Electron, native-биндинг @oxc-parser из прежней упаковки.
// Если файл есть в текущем манифесте — он не «лишний» и сюда не
// попадает. Установщик 2.2.8 удаляет их перед копированием.
const KNOWN_LEGACY_EXTRAS = [
  'resources/integrity.json',
  'resources/elevate.exe',
  'libEGL.dll',
  'libGLESv2.dll',
];

function isKnownLegacyExtra(rel) {
  // Windows-варианты того же пути: регистр, ./, двойные слэши.
  const p = String(rel || '')
    .replace(/\\/g, '/')
    .replace(/\/{2,}/g, '/')
    .replace(/^(\.\/)+/, '')
    .toLowerCase();
  if (KNOWN_LEGACY_EXTRAS.some((k) => k.toLowerCase() === p)) return true;
  return /(^|\/)node_modules\/@oxc-parser\//.test(p);
}

// ---------- 18. Отзыв ключа: revoked снимает PRO немедленно ----------
// Раньше валидный офлайн-токен (grace 14 дней) в licenseState
// проверялся ДО статуса revoked: ключ отозван на сервере, а PRO
// жил до конца grace. Жёсткий отказ онлайн-проверки обязан
// снимать PRO сразу; grace — только когда сети нет.
const LICENSE_HARD_REASONS = ['revoked', 'expired', 'frozen', 'bound_to_other_pc', 'unknown_key'];
const LICENSE_REVOKE_MESSAGE = 'Ключ отозван продавцом. PRO отключён. Обратитесь к продавцу.';

function applyLicenseValidation(license, outcome, nowMs) {
  const lic = Object.assign({}, license || {});
  const o = outcome || {};
  const atMs = strictNum(nowMs);
  const at = new Date(
    atMs != null && atMs > 0 && atMs <= 8640000000000000 ? atMs : Date.now(),
  ).toISOString();
  if (o.kind === 'revoked' || LICENSE_HARD_REASONS.includes(o.reason)) {
    lic.status = 'revoked';
    lic.revokedCheck = 'revoked';
    lic.revokedAt = at;
    lic.lastOnlineCheckAt = at;
    return {
      license: lic,
      pro: false,
      revoked: true,
      message: typeof o.message === 'string' && o.message ? o.message : LICENSE_REVOKE_MESSAGE,
    };
  }
  if (o.kind === 'ok') {
    lic.status = 'active';
    lic.revokedCheck = 'ok';
    lic.onlineChecked = true;
    lic.lastOnlineCheckAt = at;
    return { license: lic, pro: true, revoked: false, message: '' };
  }
  // ПДОВ230: уже отозванный ключ недоступная проверка не воскрешает —
  // revoked сохраняется, PRO остаётся выключен. Воскресить может
  // только явный ok выше (новый ключ/сервер подтвердил).
  if (isLicenseRevoked(license)) {
    lic.status = 'revoked';
    lic.revokedCheck = 'revoked';
    return { license: lic, pro: false, revoked: true, message: LICENSE_REVOKE_MESSAGE };
  }
  // Сети нет / сервер недоступен: PRO держит офлайн-grace токена,
  // статус не трогаем, честно помечаем проверку недоступной.
  lic.revokedCheck = 'unavailable';
  return { license: lic, pro: lic.status === 'active', revoked: false, message: '' };
}

function isLicenseRevoked(license) {
  return !!license && (license.status === 'revoked' || license.revokedCheck === 'revoked');
}

// Сводка двух онлайн-источников в один outcome для
// applyLicenseValidation: revoked.json канала + серверная
// валидация. Жёсткий отказ любого источника побеждает.
function licenseOutcomeFromChecks(revokedFlag, server) {
  if (revokedFlag === true) return { kind: 'revoked' };
  if (server && server.pro === true) return { kind: 'ok' };
  if (server && server.pro === false && LICENSE_HARD_REASONS.includes(server.reason)) {
    return {
      kind: 'hard',
      reason: server.reason,
      message:
        server.reason === 'bound_to_other_pc'
          ? 'Ключ привязан к другому ПК. PRO отключён. Обратитесь к продавцу.'
          : LICENSE_REVOKE_MESSAGE,
    };
  }
  if (revokedFlag === false && (!server || server.pro == null)) return { kind: 'ok' };
  return { kind: 'unreachable' };
}

// ---------- 19/20. Крестик и трей ----------
// 19: при «Выход» X позволял закрыть главное окно, но скрытый
// виджет держал процесс: window-all-closed не наступал, приложение
// жило в трее — выглядело как сворачивание. Решение — явный quit.
// 20: tray.setContextMenu на Windows перехватывает и левый клик
// (меню вместо toggle). Меню — только по right-click.
function closeAction(behavior, quitting) {
  if (quitting) return 'allow';
  if (behavior === 'tray') return 'hide';
  if (behavior === 'ask') return 'ask';
  return 'quit'; // 'exit' и любое неизвестное — выход, дефолт пользователя
}
// ПВ п.9: исход диалога «Спрашивать»: 0=в трей, 1=выйти, 2=отмена.
// Запоминание — только при явной галочке, для обоих выборов (раньше
// запоминался только трей, «Выйти+запомнить» молча терялся).
function closeDialogOutcome(response, checkboxChecked) {
  if (response === 0) return { action: 'tray', remember: checkboxChecked ? 'tray' : null };
  if (response === 1) return { action: 'quit', remember: checkboxChecked ? 'exit' : null };
  return { action: 'cancel', remember: null };
}
function trayClickAction(state) {
  const st = state || {};
  if (st.widgetMode || st.mainMinimized) return 'show-main';
  // Видимое, но неактивное окно (за игрой) клик по трею призывает,
  // а не прячет: прячем только активное окно (toggle).
  if (st.mainVisible && st.mainFocused === false) return 'show-main';
  return st.mainVisible ? 'hide-main' : 'show-main';
}

module.exports = {
  exactNickMatch,
  sortPlayersByExact,
  pickExactPlayer,
  normalizeRecent,
  recordRecent,
  TRANSIENT_UPDATE_STEPS,
  clearStaleUpdateState,
  receiverHealthUrl,
  receiverVerdict,
  snapshotFailDetail,
  recentPerfFromHistory,
  DIAG_MIN_INTERVAL_MS,
  diagShouldRun,
  diagHistoryPush,
  KNOWN_LEGACY_EXTRAS,
  isKnownLegacyExtra,
  LICENSE_HARD_REASONS,
  LICENSE_REVOKE_MESSAGE,
  applyLicenseValidation,
  isLicenseRevoked,
  licenseOutcomeFromChecks,
  closeAction,
  closeDialogOutcome,
  trayClickAction,
};
